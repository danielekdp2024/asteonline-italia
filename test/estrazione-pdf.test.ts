/**
 * Interruttore C, foto dai PDF di foto (Daniele, 29/12/2026): lotto certo, scelta di 12 foto diverse, nessuna
 * scrittura con l'interruttore spento, nessuna asta con foto online.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CHIAVE_ESTRAZIONE, DA_REGISTRARE_SQL, ASTE_C_SQL, ordineFotoEstratta, statoFotoEstratta, urlFotoEstratta } from "../src/foto/estrazione.js";
import { lottiNelTesto, lottoDelPdf, numeroLotto } from "../src/foto/lotto-pdf.js";
import { ambienteDa, scegliFoto, type Ambiente, type Candidata } from "../src/foto/scelta-pdf.js";

const nessunTesto = new Map<number, string>();

describe("di quale lotto è il PDF", () => {
  it("legge i lotti nei nomi e nelle didascalie", () => {
    expect(lottiNelTesto("documentazione fotografica Lotto 1).pdf")).toEqual([1]);
    expect(lottiNelTesto("FOTO LOTTI 1 e 2.pdf")).toEqual([1, 2]);
    expect(lottiNelTesto("12015980_lotto_5_immagine_pdf.pdf")).toEqual([5]);
    expect(lottiNelTesto("LOTTO N. 3 - foto")).toEqual([3]);
    expect(lottiNelTesto("FOTO IMMOBILI VIA CANALI.pdf")).toEqual([]);
    expect(lottiNelTesto("allotto")).toEqual([]);
    expect(lottiNelTesto("Documentazione fotografica Lotto Due.pdf")).toEqual([2]);
    expect(lottiNelTesto("LOTTO PRIMO")).toEqual([1]);
    expect(lottiNelTesto("lotto duecento")).toEqual([]);
    expect(numeroLotto("02")).toBe(2);
    expect(numeroLotto(null)).toBeNull();
  });

  it("4679174 e 4679220: lo stesso «FOTO IMMOBILI VIA CANALI.pdf» in 7 lotti, senza didascalie → incerto, da guardare", () => {
    for (const lotto of ["2", "5"]) {
      const r = lottoDelPdf({ nome: "FOTO IMMOBILI VIA CANALI.pdf", testi: nessunTesto, lottoAsta: lotto, lottiProcedura: 15, asteStessoFile: 7 });
      expect(r.esito).toBe("incerto");
      expect(r.motivo).toContain("7 aste");
    }
  });

  it("il nome del file dice il lotto dell'asta → certo, anche se il file è in altre aste", () => {
    expect(lottoDelPdf({ nome: "LOTTO 5 FOTO.pdf", testi: nessunTesto, lottoAsta: "5", lottiProcedura: 6, asteStessoFile: 3 }).esito).toBe("certo");
    // un altro lotto nel nome: incerto
    expect(lottoDelPdf({ nome: "LOTTO 4 FOTO.pdf", testi: nessunTesto, lottoAsta: "5", lottiProcedura: 6, asteStessoFile: 1 }).esito).toBe("incerto");
    // più lotti nel nome: incerto
    expect(lottoDelPdf({ nome: "foto lotti 1 e 2.pdf", testi: nessunTesto, lottoAsta: "1", lottiProcedura: 2, asteStessoFile: 1 }).esito).toBe("incerto");
  });

  it("«LOTTO UNICO»: le altre aste della procedura sono lo stesso immobile → certo", () => {
    expect(lottoDelPdf({ nome: "foto.pdf", testi: nessunTesto, lottoAsta: "LOTTO UNICO", lottiProcedura: 2, asteStessoFile: 2 }).esito).toBe("certo");
    // ma se il nome del file parla di lotti, no
    expect(lottoDelPdf({ nome: "foto lotto 2.pdf", testi: nessunTesto, lottoAsta: "LOTTO UNICO", lottiProcedura: 2, asteStessoFile: 1 }).esito).toBe("incerto");
  });

  it("procedura con un solo lotto e file solo in questa asta → certo", () => {
    expect(lottoDelPdf({ nome: "Foto.pdf", testi: nessunTesto, lottoAsta: "1", lottiProcedura: 1, asteStessoFile: 1 }).esito).toBe("certo");
    // stesso file in un'altra asta: non basta più
    expect(lottoDelPdf({ nome: "Foto.pdf", testi: nessunTesto, lottoAsta: "1", lottiProcedura: 1, asteStessoFile: 2 }).esito).toBe("incerto");
    // più lotti e nome senza lotto: incerto
    expect(lottoDelPdf({ nome: "Foto.pdf", testi: nessunTesto, lottoAsta: "1", lottiProcedura: 3, asteStessoFile: 1 }).esito).toBe("incerto");
  });

  it("didascalie: entrano solo le pagine della sezione del lotto dell'asta", () => {
    const testi = new Map([
      [1, "Documentazione fotografica"],
      [2, "LOTTO 1 - Abitazione, foto 1-4"],
      [3, ""],
      [4, "LOTTO 2 - Magazzino"],
      [5, "foto 7"],
      [6, "Lotto 1 - cantina"],
    ]);
    const r = lottoDelPdf({ nome: "FOTO IMMOBILI VIA CANALI.pdf", testi, lottoAsta: "1", lottiProcedura: 15, asteStessoFile: 7 });
    expect(r.esito).toBe("pagine");
    expect(r.pagine).toEqual([2, 3, 6]);
    const r2 = lottoDelPdf({ nome: "FOTO IMMOBILI VIA CANALI.pdf", testi, lottoAsta: "2", lottiProcedura: 15, asteStessoFile: 7 });
    expect(r2.pagine).toEqual([4, 5]);
    // un lotto che le didascalie non nominano: incerto
    expect(lottoDelPdf({ nome: "x.pdf", testi, lottoAsta: "5", lottiProcedura: 15, asteStessoFile: 7 }).esito).toBe("incerto");
  });
});

describe("scelta delle 12 foto da controllare", () => {
  it("ambienti dalle etichette di Apple Vision", () => {
    expect(ambienteDa([["structure", 0.97], ["window", 0.86], ["balcony", 0.83], ["apartment", 0.48]])).toBe("esterno");
    expect(ambienteDa([["document", 0.74], ["screenshot", 0.74], ["outdoor", 0.48]])).toBe("documento");
    expect(ambienteDa([["kitchen", 0.8]])).toBe("cucina");
    expect(ambienteDa([["structure", 0.9], ["bathroom", 0.6]])).toBe("bagno");
    expect(ambienteDa([["structure", 0.89], ["door", 0.53]])).toBe("altro");
    expect(ambienteDa(null)).toBe("altro");
  });

  const foto = (pagina: number, ambiente: Ambiente, n = 1): Candidata => ({ chiave: `p${pagina}-${n}`, pagina, ambiente });

  it("prima un esterno, poi ambienti diversi, non solo le prime pagine", () => {
    // 30 pagine: le prime 10 tutte di cucina, poi il resto
    const c: Candidata[] = [
      ...Array.from({ length: 10 }, (_, i) => foto(i + 1, "cucina")),
      foto(12, "bagno"), foto(14, "camera"), foto(16, "soggiorno"), foto(18, "bagno"), foto(20, "camera"),
      foto(22, "esterno"), foto(25, "scale"), foto(28, "box"), foto(30, "esterno"), foto(5, "documento", 2),
    ];
    const s = scegliFoto(c, 12);
    expect(s).toHaveLength(12);
    expect(s[0]).toBe("p22-1"); // la copertina è un esterno
    const amb = s.map((k) => c.find((x) => x.chiave === k)!.ambiente);
    // ci sono tutti gli ambienti e la cucina non riempie la galleria
    for (const a of ["esterno", "cucina", "bagno", "camera", "soggiorno", "scale", "box"]) expect(amb).toContain(a);
    expect(amb.filter((a) => a === "cucina").length).toBeLessThanOrEqual(4);
    // il documento entra solo se non resta altro
    expect(amb).not.toContain("documento");
    // niente ripetizioni
    expect(new Set(s).size).toBe(s.length);
  });

  it("tra le foto dello stesso ambiente prende pagine lontane", () => {
    const c = Array.from({ length: 20 }, (_, i) => foto(i + 1, "altro"));
    const s = scegliFoto(c, 4).map((k) => Number(/p(\d+)/.exec(k)![1]));
    expect(s[0]).toBe(1);
    expect(s).toContain(20);
    expect(Math.max(...s) - Math.min(...s)).toBe(19);
  });

  it("meno di 12 candidate: tutte, documenti per ultimi", () => {
    const s = scegliFoto([foto(1, "documento"), foto(2, "camera"), foto(3, "esterno")], 12);
    expect(s).toEqual(["p3-1", "p2-1", "p1-1"]);
  });
});

describe("registrazione delle foto estratte", () => {
  it("lotto certo → al controllo della fase A; incerto → da guardare, mai online da sole", () => {
    expect(statoFotoEstratta(true)).toBe("da_controllare");
    expect(statoFotoEstratta(false)).toBe("da_guardare");
    expect(urlFotoEstratta(12795861, 4, 2)).toBe("pdf:12795861#p4-2");
  });

  it("l'ordine in galleria non incontra quello delle foto PVP e di altri siti", () => {
    expect(ordineFotoEstratta(1)).toBe(-999);
    expect(ordineFotoEstratta(12)).toBe(-988);
    expect(ordineFotoEstratta(1)).toBeLessThan(ordineFotoEstratta(2));
    expect(() => ordineFotoEstratta(0)).toThrow();
  });

  it("le aste con foto online e quelle con foto PVP restano fuori (le foto presenti nel sito non si toccano)", () => {
    expect(ASTE_C_SQL).toContain("a.id_annuncio <> all($2::bigint[])");
    expect(ASTE_C_SQL).toContain("not exists (select 1 from immagini i where i.id_annuncio = a.id_annuncio and i.fonte = 'pvp')");
    expect(DA_REGISTRARE_SQL).toContain("a.id_annuncio <> all($1::bigint[])");
    // prima le case con la vendita entro la data, terreni per ultimi
    expect(ASTE_C_SQL).toMatch(/a\.categoria = 'residenziale' and \(a\.data_ora_vendita at time zone 'Europe\/Rome'\)::date <= \$3::date\) desc/);
  });

  it("il giro non fa nulla a interruttore spento, aspetta la coda di A e in prova non scrive", () => {
    const src = readFileSync("src/foto/estrazione-giro.ts", "utf8");
    expect(src).toContain("if (!interruttoreAcceso(c?.valore))");
    expect(src).toContain("la coda della fase A ha ancora");
    expect(src).toContain("if (!prova) await registra(");
    expect(src).toContain(`if (prova) await conn.q("set default_transaction_read_only = on")`);
    expect(src).toContain("hanno già foto online e non si toccano");
  });

  it("la migrazione 0036 nasce spenta e si torna indietro", () => {
    const m = readFileSync("supabase/migrations/0036_estrazione_pdf_foto.sql", "utf8");
    expect(m).toContain(`('${CHIAVE_ESTRAZIONE}', '"spenta"')`);
    expect(m).toContain("on conflict (chiave) do nothing");
    const giu = readFileSync("supabase/indietro/0036_estrazione_pdf_foto_indietro.sql", "utf8");
    expect(giu).toContain(`delete from pvp_config where chiave = '${CHIAVE_ESTRAZIONE}'`);
  });
});
