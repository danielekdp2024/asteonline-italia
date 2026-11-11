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
