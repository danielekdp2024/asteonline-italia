import { describe, expect, it } from "vitest";
import { eseguiRichiesta } from "../src/perizie/da-servizio.js";

const annuncio = { id: 1, lotto: null, prezzoBase: 100000, comune: "Roma", indirizzo: "via Roma 1", descrizione: null };
const finto = (async () => ({ scheda: null, stop: "end_turn", tokenIngresso: 10, tokenUscita: 5 })) as any;

describe("ponte per il servizio", () => {
  it("passa testo e dati dell'annuncio a leggiPerizia", async () => {
    let visto: any;
    const leggi = (async (_c: any, a: any, p: any) => { visto = { a, p }; return { scheda: null, stop: "end_turn", tokenIngresso: 1, tokenUscita: 1 }; }) as any;
    const r = await eseguiRichiesta({} as any, { annuncio, perizie: [{ nome: "p.pdf", tipo: "testo", testo: "abc" }] }, leggi);
    expect(r.ok).toBe(true);
    expect(visto.a.comune).toBe("Roma");
    expect(visto.p[0]).toMatchObject({ tipo: "testo", testo: "abc" });
  });
  it("rifiuta richieste senza perizie", async () => {
    const r = await eseguiRichiesta({} as any, { annuncio, perizie: [] }, finto);
    expect(r.ok).toBe(false);
  });
  it("restituisce l'errore, senza lanciare, se la lettura fallisce", async () => {
    const leggi = (async () => { throw new Error("rete"); }) as any;
    const r = await eseguiRichiesta({} as any, { annuncio, perizie: [{ nome: "p", tipo: "testo", testo: "x" }] }, leggi);
    expect(r.ok).toBe(false);
    expect(r.errore).toContain("rete");
  });
  it("PDF mancante: errore pulito", async () => {
    const r = await eseguiRichiesta({} as any, { annuncio, perizie: [{ nome: "p", tipo: "pdf", percorso: "/non/esiste.pdf" }] }, finto);
    expect(r.ok).toBe(false);
  });
});
