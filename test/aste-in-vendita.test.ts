/**
 * Aste non più in vendita (audit del 14/12/2026, riga 42 del foglio Lavori).
 * Sul sito comparivano come attive 132 aste sospese, 65 con l'inserzione eliminata dal PVP
 * (es. «PROCEDURA ESTINTA») e 1 rinviata senza possibilità di presentare offerte.
 * Qui si prova: il riconoscimento dello stato, la condizione usata dall'esportazione e il ricontrollo
 * quando l'elenco del PVP riporta già un esito.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { ASTA_IN_VENDITA } from "../src/db/repo.js";
import { eCambiata } from "../src/fasi/nuove.js";
import { annuncioChiuso, statoAsta } from "../src/normalizza/stato.js";
import { Dettaglio, valida } from "../src/pvp/schemi.js";
import { SUPABASE_FINTO } from "./supabase-finto.js";

// scheda vera di un'asta futura (vendita 18/02/2027, annuncio pubblicato, nessun evento)
const BASE = JSON.parse(readFileSync("test/fixtures/dettaglio-4657704.json", "utf8")).dettaglio;
const PRIMA = "2026-12-14T12:00:00"; // prima della vendita
const DOPO = "2027-03-01T12:00:00"; // dopo la vendita
let n = 0;
const ev = (data: string, codTipologia: string, tipologia: string, note: string | null = null) => ({
  idEventiSignificativi: ++n, data, codTipologia, tipologia, note,
});
const scheda = (x: object) => valida(Dettaglio, { ...BASE, ...x }, "test");

const SOSPE = (data: string) => ev(data, "SOSPE", "Sospensione");
const VECAN = (data: string) => ev(data, "VECAN", "Eliminazione Inserzione", "PROCEDURA ESTINTA");
const RSPPO = (data: string) => ev(data, "RSPPO", "Rinvio Senza Possibilità di Presentazione Offerte");
const AVRET = (data: string) => ev(data, "AVRET", "Avviso Di Rettifica", "la vendita non è sospesa né revocata");
const SORED = (data: string) => ev(data, "SORED", "Sostituzione O Revoca Delegato");

describe("stato dell'asta dalla scheda del PVP", () => {
  it("annuncio pubblicato senza eventi, vendita futura: in corso", () => {
    expect(statoAsta(scheda({}), PRIMA)).toBe("in_corso");
  });

  it("sospensione (caso reale: 132 aste sul sito il 14/12)", () => {
    expect(statoAsta(scheda({ flgStatoAnnuncio: "C", eventiSignificativiEstesi: [SOSPE("09/12/2026")] }), PRIMA)).toBe("sospesa");
  });
  it("sospensione seguita da un avviso di rettifica: resta sospesa", () => {
    const d = scheda({ flgStatoAnnuncio: "C", eventiSignificativiEstesi: [SOSPE("01/12/2026"), AVRET("05/12/2026")] });
    expect(statoAsta(d, PRIMA)).toBe("sospesa");
  });
  it("esito «SOSPE» nella scheda, senza eventi", () => {
    expect(statoAsta(scheda({ codEsito: "SOSPE" }), PRIMA)).toBe("sospesa");
  });

  it("inserzione eliminata, procedura estinta (caso reale: asta 4636202)", () => {
    const d = scheda({ flgStatoAnnuncio: "C", dataConclusione: "11/12/2026", eventiSignificativiEstesi: [AVRET("28/09/2026"), VECAN("11/12/2026")] });
    expect(statoAsta(d, PRIMA)).toBe("revocata");
  });
  it("rinviata e poi eliminata (caso reale: asta 4636554): conta l'evento più recente", () => {
    const d = scheda({ flgStatoAnnuncio: "C", eventiSignificativiEstesi: [RSPPO("07/12/2026"), AVRET("05/12/2026"), VECAN("09/12/2026")] });
    expect(statoAsta(d, PRIMA)).toBe("revocata");
  });
  it("evento con un codice mai visto ma dal testo chiaro («estinzione», «cancellazione»)", () => {
    expect(statoAsta(scheda({ eventiSignificativiEstesi: [ev("10/12/2026", "XXEST", "Estinzione Della Procedura")] }), PRIMA)).toBe("revocata");
    expect(statoAsta(scheda({ eventiSignificativiEstesi: [ev("10/12/2026", "XXCAN", "Cancellazione Vendita")] }), PRIMA)).toBe("revocata");
  });

  it("rinvio senza possibilità di presentare offerte (caso reale: asta 4646358, annuncio ancora «P»)", () => {
    expect(statoAsta(scheda({ flgStatoAnnuncio: "P", eventiSignificativiEstesi: [RSPPO("05/11/2026")] }), PRIMA)).toBe("rinviata");
  });
  it("rinvio CON possibilità di presentare offerte: la vendita resta aperta", () => {
    const d = scheda({ eventiSignificativiEstesi: [ev("05/11/2026", "XXRIN", "Rinvio Con Possibilità di Presentazione Offerte")] });
    expect(statoAsta(d, PRIMA)).toBe("in_corso");
  });
  it("sospensione poi revocata: la vendita riparte", () => {
    const d = scheda({ flgStatoAnnuncio: "P", eventiSignificativiEstesi: [SOSPE("01/12/2026"), ev("10/12/2026", "XXRSO", "Revoca Della Sospensione")] });
    expect(statoAsta(d, PRIMA)).toBe("in_corso");
  });

  it("annuncio chiuso («C») prima della vendita senza un motivo riconosciuto: non è in corso", () => {
    expect(statoAsta(scheda({ flgStatoAnnuncio: "C", dataConclusione: "11/12/2026" }), PRIMA)).toBe("revocata");
    expect(statoAsta(scheda({ flgStatoAnnuncio: "C", eventiSignificativiEstesi: [AVRET("01/12/2026")] }), PRIMA)).toBe("revocata");
  });
  it("annuncio chiuso dopo la vendita, senza esito: in attesa dell'esito (come prima)", () => {
    expect(statoAsta(scheda({ flgStatoAnnuncio: "C" }), DOPO)).toBe("in_attesa_esito");
  });

  it("falso allarme evitato: la revoca del DELEGATO non revoca la vendita", () => {
    expect(statoAsta(scheda({ eventiSignificativiEstesi: [SORED("01/12/2026")] }), PRIMA)).toBe("in_corso");
  });
  it("falso allarme evitato: le note di una rettifica non contano", () => {
    expect(statoAsta(scheda({ eventiSignificativiEstesi: [AVRET("01/12/2026")] }), PRIMA)).toBe("in_corso");
  });

  it("esiti ufficiali, come prima: deserta e aggiudicata", () => {
    expect(statoAsta(scheda({ codEsito: "ASDES", flgStatoAnnuncio: "C" }), DOPO)).toBe("deserta");
    expect(statoAsta(scheda({ codEsito: "AGGIU", flgStatoAnnuncio: "C" }), DOPO)).toBe("aggiudicata");
    expect(statoAsta(scheda({ descEsito: "deserta", descTipoEsito: "Non Aggiudicata" }), DOPO)).toBe("deserta");
  });

  it("annuncioChiuso: solo «C»", () => {
    expect(annuncioChiuso("C")).toBe(true);
    expect(annuncioChiuso(" c ")).toBe(true);
    expect(annuncioChiuso("P")).toBe(false);
    expect(annuncioChiuso(null)).toBe(false);
  });
});

describe("condizione dell'esportazione: sul sito solo le aste in vendita", () => {
  let db: PGlite;
  const q = async <T = any>(sql: string, params?: unknown[]) => (await db.query<T>(sql, params as any[])).rows as T[];

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(SUPABASE_FINTO);
    for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
      await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
    }
    const casi: [number, string, string | null][] = [
      [1, "in_corso", "P"], // regolare
      [2, "in_corso", null], // scheda vecchia senza l'indicazione: resta
      [3, "sospesa", "C"],
      [4, "in_corso", "C"], // inserzione eliminata, scheda non ancora riletta dopo la correzione
      [5, "rinviata", "P"],
      [6, "revocata", "C"],
      [7, "rimossa", "P"],
      [8, "sconosciuto", "P"],
      [9, "deserta", "C"],
      [10, "aggiudicata", "C"],
      [11, "in_attesa_esito", "P"],
    ];
    for (const [id, stato, flg] of casi) {
      await q(
        `insert into aste (id_annuncio, categoria, stato, stato_annuncio_pvp, dettaglio_completo, data_ora_vendita)
         values ($1, 'residenziale', $2, $3, true, (now() at time zone 'Europe/Rome') + interval '10 days')`,
        [id, stato, flg],
      );
    }
  }, 60000);

  it("restano solo le aste in corso con l'annuncio non chiuso", async () => {
    const r = await q<{ id_annuncio: string }>(`select a.id_annuncio from aste a where ${ASTA_IN_VENDITA} order by 1`);
    expect(r.map((x) => Number(x.id_annuncio))).toEqual([1, 2]);
  });
  it("l'esportazione usa proprio questa condizione", () => {
    const sorgente = readFileSync("src/sito/esporta.ts", "utf8");
    expect(sorgente).toContain("where ${ASTA_IN_VENDITA} and a.dettaglio_completo");
    expect(sorgente).not.toContain("a.stato <> 'rimossa'");
  });
});

describe("elenco del PVP con un esito: la scheda va riaperta", () => {
  const el = (x: object) => ({ id: 1, tipoLotto: "IMMOBILI", dataPubblicazione: "2026-11-01", prezzoBaseAsta: 145000, offertaMinima: 108750, dataOraVendita: "2026-12-22T14:00:00", ...x }) as any;
  const db = { prezzo_base: "145000.00", offerta_minima: "108750.00", vendita: "2026-12-22T14:00" };
  it("esito comparso nell'elenco e asta ancora in corso da noi: cambiata", () => {
    expect(eCambiata(el({ esito: "SOSPE" }), { ...db, stato: "in_corso" })).toBe(true);
  });
  it("esito già recepito: non la si riapre ogni notte", () => {
    expect(eCambiata(el({ esito: "SOSPE" }), { ...db, stato: "sospesa" })).toBe(false);
  });
  it("nessun esito nell'elenco: non cambiata", () => {
    expect(eCambiata(el({ esito: null }), { ...db, stato: "in_corso" })).toBe(false);
    expect(eCambiata(el({}), { ...db, stato: "in_corso" })).toBe(false);
  });
});
