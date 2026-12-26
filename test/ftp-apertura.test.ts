/**
 * Apertura del collegamento FTP verso Aruba (giro #171 del 25/12/2026: «Timeout (control socket)» alla prima apertura,
 * il giro è caduto senza riprovare). Ora l'apertura si ritenta con attesa crescente; mai se il server rifiuta le credenziali.
 */
import type { Writable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aperturaRiprovabile, ATTESA_APERTURA_MS, Pubblicazione, TENTATIVI_APERTURA, type Ftp } from "../src/sito/pubblica.js";

const CARTELLA = "/www.prova.it";
const connettiVero = Pubblicazione.connetti, pausaVera = Pubblicazione.pausa;
const tempoScaduto = () => new Error("Timeout (control socket)");
const conCodice = (code: number | string, testo: string) => Object.assign(new Error(testo), { code });

/** Un collegamento finto: sul server c'è solo il manifest. */
const collegamento = (): Ftp =>
  ({
    list: async () => [],
    cd: async () => {},
    ensureDir: async () => {},
    downloadTo: async (dest: Writable) => {
      dest.write(Buffer.from(JSON.stringify({ file: { "dati/indice.json": "abc" }, foto: [7], cartella: CARTELLA })));
    },
    uploadFrom: async () => {},
    remove: async () => {},
    close: () => {},
  }) as unknown as Ftp;

let pause: number[] = [];
let aperture = 0;
/** `guasti[i]` è l'errore del tentativo i+1; finiti i guasti il collegamento si apre. */
function serverCheRisponde(guasti: Error[]) {
  Pubblicazione.connetti = async () => {
    const e = guasti[aperture++];
    if (e) throw e;
    return collegamento();
  };
}

beforeEach(() => {
  pause = [];
  aperture = 0;
  Pubblicazione.pausa = async (ms: number) => {
    pause.push(ms);
  };
  process.env.FTP_CARTELLA = CARTELLA;
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  Pubblicazione.connetti = connettiVero;
  Pubblicazione.pausa = pausaVera;
  delete process.env.FTP_CARTELLA;
  vi.restoreAllMocks();
});

describe("apertura del collegamento FTP: più tentativi con attesa", () => {
  it("caso del 25/12: tempo scaduto alla prima apertura, alla seconda il giro prosegue e legge il manifest", async () => {
    serverCheRisponde([tempoScaduto()]);
    const pub = await Pubblicazione.apri();
    expect(pub.manifest.foto).toEqual([7]);
    expect(aperture).toBe(2);
    expect(pause).toEqual([ATTESA_APERTURA_MS]);
  });

  it("l'attesa raddoppia a ogni tentativo: 10, 20 e 40 secondi, poi si apre", async () => {
    serverCheRisponde([tempoScaduto(), conCodice("ECONNREFUSED", "connect ECONNREFUSED"), conCodice("ETIMEDOUT", "connect ETIMEDOUT")]);
    await expect(Pubblicazione.collega()).resolves.toBeDefined();
    expect(aperture).toBe(4);
    expect(pause).toEqual([10_000, 20_000, 40_000]);
  });

  it("se non si apre mai: quattro tentativi e poi l'errore vero, senza un'attesa dopo l'ultimo", async () => {
    serverCheRisponde([tempoScaduto(), tempoScaduto(), tempoScaduto(), tempoScaduto(), tempoScaduto()]);
    await expect(Pubblicazione.collega()).rejects.toThrow("Timeout (control socket)");
    expect(aperture).toBe(TENTATIVI_APERTURA);
    expect(pause).toHaveLength(TENTATIVI_APERTURA - 1);
  });

  it("nome del server non risolto: si riprova", async () => {
    serverCheRisponde([conCodice("ENOTFOUND", "getaddrinfo ENOTFOUND server"), conCodice("EAI_AGAIN", "getaddrinfo EAI_AGAIN server")]);
    await expect(Pubblicazione.collega()).resolves.toBeDefined();
    expect(aperture).toBe(3);
  });

  it("credenziali rifiutate (530): un solo tentativo, nessuna attesa", async () => {
    serverCheRisponde([conCodice(530, "530 Login authentication failed"), tempoScaduto()]);
    await expect(Pubblicazione.collega()).rejects.toThrow("530");
    expect(aperture).toBe(1);
    expect(pause).toEqual([]);
  });

  it("credenziali mancanti nell'ambiente: un solo tentativo, nessuna attesa", async () => {
    serverCheRisponde([new Error("Pubblicazione: mancano FTP_HOST, FTP_UTENTE o FTP_PASSWORD (vedi README).")]);
    await expect(Pubblicazione.collega()).rejects.toThrow("mancano");
    expect(aperture).toBe(1);
    expect(pause).toEqual([]);
  });

  it("quali errori di apertura si ritentano", () => {
    expect(aperturaRiprovabile(tempoScaduto())).toBe(true);
    expect(aperturaRiprovabile(conCodice("ECONNRESET", "read ECONNRESET"))).toBe(true);
    expect(aperturaRiprovabile(conCodice(421, "421 Too many connections"))).toBe(true);
    expect(aperturaRiprovabile(conCodice("EHOSTUNREACH", "connect EHOSTUNREACH"))).toBe(true);
    expect(aperturaRiprovabile(conCodice(530, "530 Login incorrect"))).toBe(false);
    expect(aperturaRiprovabile(conCodice(550, "550 Permission denied"))).toBe(false);
    expect(aperturaRiprovabile(new Error("self-signed certificate"))).toBe(false);
  });
});
