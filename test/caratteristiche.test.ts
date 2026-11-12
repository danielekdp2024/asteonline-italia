import { describe, expect, it } from "vitest";
import { caratteristicheDaTesto as c } from "../src/normalizza/caratteristiche.js";

describe("caratteristiche dal testo della scheda (casi reali)", () => {
  it("Colleferro: camera + due camere, bagno + bagno, mq 73", () => {
    const r = c("composto al piano terra da Sala pranzo, Cucina, camera ed un bagno con annessa corte, al piano primo due camere e bagno, la superficie risulta di mq. 73,00 la parte residenziale");
    expect(r).toMatchObject({ camere: 3, bagni: 2, mq: 73, piano: "terra" });
  });
  it("Fiumicino: n. 2 camere da letto, wc bagno", () => {
    const r = c("posta al piano terra, costituita da ingresso-disimpegno, soggiorno-pranzo, cucina, n. 2 camere da letto, wc bagno e ampio terrazzo");
    expect(r.camere).toBe(2);
    expect(r.piano).toBe("terra");
  });
  it("superficie commerciale preferita", () => {
    expect(c("Int. 4, piano 1, r.c. € 2.068,41, con superficie commerciale di circa 147 Mq").mq).toBe(147);
    expect(c("appartamento di complessivi mq. netti 118,47 oltre a mq. netti 22,91 degli annessi balconi").mq).toBe(118);
  });
  it("vani catastali", () => {
    expect(c("Cat. A/2, classe 3, consistenza 5,5 vani").vani).toBe(5.5);
  });
  it("niente dati: tutto null", () => {
    expect(c("Unità immobiliare residenziale distribuita su un unico livello")).toMatchObject({ vani: null, camere: null, bagni: null, mq: null });
  });
});

describe("pagine PDF leggibili", async () => {
  const { paginaLeggibile } = await import("../src/perizie/testo.js");
  it("testo vero sì, simboli no (caso reale: asta 4653091)", () => {
    expect(paginaLeggibile("Il bene oggetto di pignoramento è costituito da un appartamento sito in Roma, via Appia, piano secondo, composto da tre camere, cucina e bagno, superficie commerciale 85 mq. Lo stato di manutenzione è discreto e l'immobile risulta libero da persone e cose.")).toBe(true);
    expect(paginaLeggibile("ͳͳͳ Ǥ Ǥ ̵Ǥͷ͸ͺǤǤǤ Ǥ ǡ ̵ ʹͳͳ ǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤǤ")).toBe(false);
    expect(paginaLeggibile("Pagina 3")).toBe(false);
  });
});

describe("perizie troppo lunghe", () => {
  it("tiene le prime pagine e quelle che citano il lotto", async () => {
    const { scegliPagine } = await import("../src/perizie/testo.js");
    const pagine = Array.from({ length: 100 }, (_, i) => `pagina ${i}`);
    pagine[60] = "Descrizione del LOTTO N. 7: appartamento al piano primo";
    pagine[80] = "lotto 17: box";
    expect(scegliPagine(pagine, 100, "7", 200)).toHaveLength(100); // sotto il tetto: tutte
    const s = scegliPagine(pagine, 100, "007", 10);
    expect(s).toHaveLength(10);
    expect(s).toContain(0);
    expect(s).toContain(60);
    expect(s).toContain(61);
    expect(s).not.toContain(80); // "lotto 17" non è il lotto 7
    expect(scegliPagine([], 50, null, 5)).toEqual([0, 1, 2, 3, 4]); // scansione: le prime
  });

  it("riconosce il limite di spesa tra gli errori dell'API", async () => {
    const Anthropic = (await import("@anthropic-ai/sdk")).default;
    const { eLimiteSpesa } = await import("../src/fasi/caratteristiche.js");
    const err = (status: number, type: string, message: string) =>
      Anthropic.APIError.generate(status, { type: "error", error: { type, message } }, message, new Headers());
    expect(eLimiteSpesa(err(402, "billing_error", "Your credit balance is too low"))).toBe(true);
    expect(eLimiteSpesa(err(400, "invalid_request_error", "You have reached your specified workspace API usage limits"))).toBe(true);
    expect(eLimiteSpesa(err(429, "rate_limit_error", "Number of requests has exceeded your rate limit"))).toBe(false);
    expect(eLimiteSpesa(new Error("rete"))).toBe(false);
  });
});
