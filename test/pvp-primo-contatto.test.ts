import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErroreFatale, ErroreRichiestaFallita, motivoTecnico, primoContatto, richiesta } from "../src/pvp/client.js";

const risposta = (status: number) => new Response("x", { status });
/** Come Node quando la connessione non si apre: «fetch failed», con il perché in `cause`. */
const reteMuta = () => new TypeError("fetch failed", { cause: Object.assign(new Error("Connect Timeout Error"), { code: "UND_ERR_CONNECT_TIMEOUT" }) });

let base = Date.now();

describe("motivo tecnico di una richiesta non arrivata", () => {
  it("aggiunge codice e messaggio della causa", () => {
    expect(motivoTecnico(reteMuta())).toBe("fetch failed (UND_ERR_CONNECT_TIMEOUT: Connect Timeout Error)");
  });
  it("più indirizzi provati (AggregateError): elenca i codici", () => {
    const causa = Object.assign(new AggregateError([Object.assign(new Error("connect ETIMEDOUT 1.2.3.4:443"), { code: "ETIMEDOUT" })], ""), { code: "ETIMEDOUT" });
    expect(motivoTecnico(new TypeError("fetch failed", { cause: causa }))).toBe("fetch failed (ETIMEDOUT: connect ETIMEDOUT 1.2.3.4:443)");
  });
  it("senza causa resta il messaggio; un valore qualsiasi diventa testo", () => {
    expect(motivoTecnico(new Error("The operation was aborted due to timeout"))).toBe("The operation was aborted due to timeout");
    expect(motivoTecnico("boh")).toBe("boh");
  });
  it("una causa lunghissima viene accorciata", () => {
    const e = new TypeError("fetch failed", { cause: new Error("x".repeat(1000)) });
    expect(motivoTecnico(e).length).toBeLessThan(230);
  });
});

describe("primo contatto con il PVP", () => {
  let avvisi: string[];
  beforeEach(async () => {
    vi.useFakeTimers();
    base += 10_000_000; // il client ricorda l'ora dell'ultima richiesta: ogni test parte più avanti
    vi.setSystemTime(base);
    // il contatore del client è globale: un successo lo azzera prima di ogni test
    vi.stubGlobal("fetch", async () => risposta(200));
    const azzera = richiesta("https://x/azzera");
    await vi.advanceTimersByTimeAsync(10_000);
    await azzera;
    avvisi = [];
    vi.spyOn(console, "warn").mockImplementation((m: string) => void avvisi.push(m));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  /** Lancia il primo contatto e fa scorrere il tempo finto; dice esito e minuti passati. */
  const esegui = async (url: string, minuti?: number) => {
    const t0 = Date.now();
    let finito = 0;
    const p = primoContatto(() => richiesta(url), minuti).then(
      (r) => ((finito = Date.now()), r),
      (e) => ((finito = Date.now()), e as Error),
    );
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    const esito = await p;
    return { esito, minuti: (finito - t0) / 60_000 };
  };

  it("PVP muto all'inizio e poi raggiungibile: la raccolta parte lo stesso (19/12: bastava aspettare)", async () => {
    let n = 0;
    vi.stubGlobal("fetch", async () => {
      if (++n <= 7) throw reteMuta(); // due giri interi falliti (3 + 3) e il primo tentativo del terzo
      return risposta(200);
    });
    const r = await esegui("https://x/filtri");
    expect((r.esito as Response).ok).toBe(true);
    expect(n).toBe(8);
    expect(avvisi.filter((a) => a.includes("primo contatto")).length).toBe(2);
    expect(avvisi.join("\n")).toContain("UND_ERR_CONNECT_TIMEOUT");
    expect(r.minuti).toBeGreaterThan(2);
    expect(r.minuti).toBeLessThan(5);
  });

  it("PVP muto per tutto il tempo: si arrende entro i minuti dati, con il motivo tecnico nel messaggio", async () => {
    let n = 0;
    vi.stubGlobal("fetch", async () => {
      n++;
      throw reteMuta();
    });
    const r = await esegui("https://x/filtri", 12);
    expect(r.esito).toBeInstanceOf(ErroreRichiestaFallita);
    expect(r.esito).not.toBeInstanceOf(ErroreFatale); // l'esito della raccolta resta «errore», come prima
    const m = (r.esito as Error).message;
    expect(m).toMatch(/^Richiesta fallita al primo contatto con il PVP: ho insistito per 12 minuti/); // «Richiesta fallita»: la riga finisce nell'avviso
    expect(m).toContain("UND_ERR_CONNECT_TIMEOUT");
    expect(m).toContain("https://x/filtri");
    expect(r.minuti).toBeGreaterThan(9);
    expect(r.minuti).toBeLessThanOrEqual(12);
    expect(n).toBeGreaterThanOrEqual(15); // ben oltre i 3 tentativi di prima
    expect(n % 3).toBe(0);
  });

  it("un rifiuto (HTTP 403) non si insiste: errore subito", async () => {
    let n = 0;
    vi.stubGlobal("fetch", async () => (n++, risposta(403)));
    const r = await esegui("https://x/filtri");
    expect(r.esito).toBeInstanceOf(ErroreRichiestaFallita);
    expect((r.esito as Error).message).toContain("HTTP 403");
    expect(n).toBe(1);
    expect(r.minuti).toBeLessThan(1);
  });

  it("HTTP 500 e 429 invece si insistono", async () => {
    for (const stato of [500, 429]) {
      let n = 0;
      vi.stubGlobal("fetch", async () => (++n <= 3 ? risposta(stato) : risposta(200)));
      const r = await esegui(`https://x/filtri-${stato}`);
      expect((r.esito as Response).ok).toBe(true);
      expect(n).toBe(4);
    }
  });

  it("con 0 minuti si comporta come prima: tre tentativi e basta", async () => {
    let n = 0;
    vi.stubGlobal("fetch", async () => {
      n++;
      throw reteMuta();
    });
    const r = await esegui("https://x/filtri", 0);
    expect((r.esito as Error).message).toMatch(/^Richiesta fallita dopo 3 tentativi/);
    expect(n).toBe(3);
  });

  it("i giri del primo contatto non contano come «tre richieste diverse fallite»: dopo, un file rotto non ferma tutto", async () => {
    let n = 0;
    vi.stubGlobal("fetch", async (u: string) => {
      if (u.includes("rotto")) return risposta(500);
      if (++n <= 6) throw reteMuta();
      return risposta(200);
    });
    expect(((await esegui("https://x/filtri")).esito as Response).ok).toBe(true);
    const p = richiesta("https://x/rotto.pdf").then(
      (r) => r,
      (e) => e as Error,
    );
    await vi.advanceTimersByTimeAsync(120_000);
    const e = await p;
    expect(e).toBeInstanceOf(ErroreRichiestaFallita);
    expect(e).not.toBeInstanceOf(ErroreFatale);
  });

  it("un errore che non viene dal PVP (es. risposta non valida) sale subito", async () => {
    const r = await primoContatto(async () => {
      throw new Error("filtriRicercaVendite: manca la nazione ITA");
    }).catch((e) => e as Error);
    expect(r.message).toBe("filtriRicercaVendite: manca la nazione ITA");
  });
});
