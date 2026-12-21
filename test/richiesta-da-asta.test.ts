/**
 * Richiesta della Scheda Analisi dal numero dell'asta sul PVP (migrazione 0029, Daniele 21/12/2026).
 * Postgres reale (PGlite) con tutte le migrazioni; le chiamate arrivano come dal sito (ruolo anon).
 * Stesse regole di richiesta_crea: gratuite per email, poi pagamento; doppioni; limiti; solo aste ancora in vendita.
 */
import { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SUPABASE_FINTO, comeUtente } from "./supabase-finto.js";

let db: PGlite;
const q = async <T = any>(sql: string, params?: unknown[]) => (await db.query<T>(sql, params as any[])).rows as T[];
const ip = (n: number | string) => createHash("sha256").update(`ip-${n}`).digest("hex");
const ASTA = 4656821, ASTA_2 = 4655599, SOSPESA = 4600001, PASSATA = 4600002, TOLTA_DAL_PVP = 4600003;

async function dalSito<T = any>(sql: string, params: unknown[]): Promise<T> {
  await db.exec("begin;" + comeUtente("anon"));
  try {
    await db.query("select set_config('request.headers', '{}', true)");
    const r = (await db.query<{ r: T }>(sql, params as any[])).rows[0].r;
    await db.exec("commit;");
    return r;
  } catch (e) {
    await db.exec("rollback;");
    throw e;
  }
}
const chiedi = (asta: number | null, email = "a@esempio.it", impronta: string | null = ip(email), contatto = false) =>
  dalSito("select richiesta_crea_asta($1, $2, $3, $4) as r", [asta, email, contatto, impronta]);
const righe = () => q("select * from richieste_annuncio order by id");

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_FINTO);
  for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
  }
  const asta = (id: number, stato: string, flg: string | null, giorni: number) =>
    db.query(
      `insert into aste (id_annuncio, categoria, stato, stato_annuncio_pvp, dettaglio_completo, data_ora_vendita)
       values ($1, 'residenziale', $2, $3, true, (now() at time zone 'Europe/Rome') + make_interval(days => $4))`,
      [id, stato, flg, giorni],
    );
  await asta(ASTA, "in_corso", null, 30);
  await asta(ASTA_2, "in_corso", "P", 40);
  await asta(SOSPESA, "sospesa", null, 30);
  await asta(PASSATA, "in_corso", null, -1);
  await asta(TOLTA_DAL_PVP, "in_corso", "C", 30);
}, 60000);

beforeEach(async () => {
  await db.exec("delete from richieste_annuncio; delete from crediti; delete from pagamenti; delete from sito_segreti;");
});

describe("richiesta_crea_asta", () => {
  it("crea la richiesta in coda con il numero dell'asta e il link della pagina PVP, e usa una gratuita", async () => {
    const r = await chiedi(ASTA);
    expect(r).toMatchObject({ ok: true, posizione: 1, saldo: 1 });
    expect(r.codice).toHaveLength(32);
    const [riga] = await righe();
    expect([Number(riga.id_pvp), riga.stato, riga.email]).toEqual([ASTA, "in_coda", "a@esempio.it"]);
    expect(riga.link).toBe(`https://pvp.giustizia.it/pvp/it/detail_annuncio.page?idAnnuncio=${ASTA}`);
    expect(riga.consenso_il).not.toBeNull();
    expect(riga.contatto_consenso_il).toBeNull();
    expect(riga.credito_id).not.toBeNull();
  });
  it("il servizio la riceve dalla coda con id_pvp", async () => {
    await chiedi(ASTA);
    const [presa] = await q("select * from coda_prendi('mini')");
    expect([Number(presa.id_pvp), presa.stato]).toEqual([ASTA, "in_lettura"]);
  });
  it("le richieste da annuncio restano senza id_pvp", async () => {
    await dalSito("select richiesta_crea($1, $2, false, $3) as r", ["https://www.immobiliare.it/annunci/123456/", "a@esempio.it", ip(1)]);
    expect((await righe())[0].id_pvp).toBeNull();
  });
  it("le gratuite sono le stesse delle richieste da annuncio: alla terza serve il pagamento", async () => {
    await dalSito("select richiesta_crea($1, $2, false, $3) as r", ["https://www.immobiliare.it/annunci/123456/", "a@esempio.it", ip(1)]);
    expect((await chiedi(ASTA)).saldo).toBe(0);
    const terza = await chiedi(ASTA_2);
    expect(terza).toMatchObject({ ok: true, serve_pagamento: true });
    expect(terza.posizione).toBeUndefined();
    expect((await righe()).map((r) => r.stato)).toEqual(["in_coda", "in_coda", "attesa_pagamento"]);
  });
  it("dopo il pagamento la richiesta in attesa parte da sola", async () => {
    await q("insert into crediti (email, origine, schede, usate) values ('a@esempio.it', 'gratuite', 2, 2)");
    const r = await chiedi(ASTA);
    expect(r.serve_pagamento).toBe(true);
    await q("insert into crediti (email, origine, schede, usate, scade_il) values ('a@esempio.it', 'pacchetto', 3, 0, now() + interval '12 months')");
    await q("select richieste_sblocca('a@esempio.it')");
    const [riga] = await righe();
    expect([riga.stato, Number(riga.id_pvp)]).toEqual(["in_coda", ASTA]);
  });
  it("doppio invio: stessa email e stessa asta rispondono con la richiesta che c'è già, senza scalare un'altra scheda", async () => {
    const a = await chiedi(ASTA);
    const b = await chiedi(ASTA);
    expect(b).toMatchObject({ ok: true, codice: a.codice, doppione: true, saldo: 1 });
    expect((await righe()).length).toBe(1);
    // un'altra asta, o un'altra email, è una richiesta nuova
    expect((await chiedi(ASTA_2)).doppione).toBeUndefined();
    expect((await chiedi(ASTA, "b@esempio.it")).doppione).toBeUndefined();
    expect((await righe()).length).toBe(3);
  });
  it("doppio invio di una richiesta in attesa di pagamento: stesso codice, serve ancora il pagamento", async () => {
    await q("insert into crediti (email, origine, schede, usate) values ('a@esempio.it', 'gratuite', 2, 2)");
    const a = await chiedi(ASTA);
    expect(await chiedi(ASTA)).toEqual({ ok: true, codice: a.codice, serve_pagamento: true, doppione: true });
  });
  it("solo aste ancora in vendita: sospesa, passata, tolta dal PVP o inesistente non creano niente", async () => {
    for (const id of [SOSPESA, PASSATA, TOLTA_DAL_PVP, 4999999]) {
      expect(await chiedi(id)).toEqual({ ok: false, errore: "asta_non_disponibile" });
    }
    expect((await righe()).length).toBe(0);
    expect((await q("select count(*)::int n from crediti"))[0].n).toBe(0);
  });
  it("numero ed email non validi", async () => {
    for (const id of [null, 0, -5, 1000000000]) expect(await chiedi(id)).toEqual({ ok: false, errore: "asta_non_valida" });
    expect(await chiedi(ASTA, "non-una-email")).toEqual({ ok: false, errore: "email_non_valida" });
  });
  it("senza impronta IP dal sito la richiesta è rifiutata, come per richiesta_crea", async () => {
    expect(await chiedi(ASTA, "a@esempio.it", null)).toEqual({ ok: false, errore: "richiesta_non_valida" });
    expect(await chiedi(ASTA, "a@esempio.it", "ip1")).toEqual({ ok: false, errore: "richiesta_non_valida" });
  });
  it("limiti: 5 all'ora per IP, contando insieme richieste da annuncio e da asta", async () => {
    await q("insert into crediti (email, origine, schede, usate, scade_il) values ('a@esempio.it', 'pacchetto', 50, 0, now() + interval '12 months')");
    await dalSito("select richiesta_crea($1, $2, false, $3) as r", ["https://www.immobiliare.it/annunci/1/", "a@esempio.it", ip("x")]);
    await dalSito("select richiesta_crea($1, $2, false, $3) as r", ["https://www.immobiliare.it/annunci/2/", "a@esempio.it", ip("x")]);
    await dalSito("select richiesta_crea($1, $2, false, $3) as r", ["https://www.immobiliare.it/annunci/3/", "a@esempio.it", ip("x")]);
    expect((await chiedi(ASTA, "a@esempio.it", ip("x"))).ok).toBe(true);
    expect((await chiedi(ASTA_2, "a@esempio.it", ip("x"))).ok).toBe(true);
    expect(await chiedi(ASTA, "c@esempio.it", ip("x"))).toEqual({ ok: false, errore: "troppe_richieste" });
    expect((await chiedi(ASTA, "c@esempio.it", ip("y"))).ok).toBe(true);
  });
  it("il consenso alla consulenza si registra solo se dato", async () => {
    await chiedi(ASTA, "a@esempio.it", ip(1), true);
    expect((await righe())[0].contatto_consenso_il).not.toBeNull();
  });
  it("anon può chiamare la funzione ma non leggere né scrivere la tabella", async () => {
    await db.exec("begin;" + comeUtente("anon"));
    await expect(db.query("select * from richieste_annuncio")).rejects.toThrow();
    await db.exec("rollback;");
  });
});

/**
 * Stessa asta chiesta di nuovo dalla stessa email entro 30 giorni (Daniele, 21/12/2026): se la Scheda Analisi è già stata
 * consegnata si rimanda gratis, senza scalare crediti né gratuite; se la prima richiesta è ancora aperta non se ne crea
 * una seconda.
 */
describe("richiesta_crea_asta: stessa asta chiesta di nuovo dalla stessa email", () => {
  const consegna = (codice: string) => q("update richieste_annuncio set stato = 'pronta', finita_il = now() where codice = $1", [codice]);
  const crediti = () => q<{ origine: string; schede: number; usate: number }>("select origine, schede, usate from crediti order by id");

  it("Scheda già consegnata: la richiesta nuova la ripete, va in coda e non scala niente", async () => {
    const a = await chiedi(ASTA);
    await consegna(a.codice);
    const b = await chiedi(ASTA);
    expect(b).toMatchObject({ ok: true, ripetuta: true, posizione: 1, saldo: 1 });
    expect(b.codice).not.toBe(a.codice);
    expect(b.doppione).toBeUndefined();
    const [prima, dopo] = await righe();
    expect([dopo.stato, Number(dopo.id_pvp), Number(dopo.ripete), dopo.credito_id]).toEqual(["in_coda", ASTA, Number(prima.id), null]);
    expect(prima.ripete).toBeNull();
    expect(await crediti()).toEqual([{ origine: "gratuite", schede: 2, usate: 1 }]);
  });
  it("vale anche con le gratuite finite e senza schede acquistate: non chiede il pagamento", async () => {
    const a = await chiedi(ASTA);
    await consegna(a.codice);
    await consegna((await chiedi(ASTA_2)).codice);
    expect(await crediti()).toEqual([{ origine: "gratuite", schede: 2, usate: 2 }]);
    const b = await chiedi(ASTA);
    expect(b).toMatchObject({ ok: true, ripetuta: true, saldo: 0 });
    expect(b.serve_pagamento).toBeUndefined();
    expect(await crediti()).toEqual([{ origine: "gratuite", schede: 2, usate: 2 }]);
  });
  it("vale anche per una scheda pagata: il pacchetto non si tocca", async () => {
    await q("insert into crediti (email, origine, schede, usate) values ('a@esempio.it', 'gratuite', 2, 2)");
    await q("insert into crediti (email, origine, schede, usate, scade_il) values ('a@esempio.it', 'pacchetto', 3, 0, now() + interval '12 months')");
    const a = await chiedi(ASTA);
    await consegna(a.codice);
    expect((await chiedi(ASTA)).ripetuta).toBe(true);
    expect((await crediti()).map((c) => c.usate)).toEqual([2, 1]);
  });
  it("se la richiesta ripetuta si chiude in errore non c'è nessun credito da restituire", async () => {
    const a = await chiedi(ASTA);
    await consegna(a.codice);
    const b = await chiedi(ASTA);
    await q("update richieste_annuncio set stato = 'errore' where codice = $1", [b.codice]);
    expect(await crediti()).toEqual([{ origine: "gratuite", schede: 2, usate: 1 }]);
  });
  it("il servizio riceve dalla coda la richiesta con ripete", async () => {
    const a = await chiedi(ASTA);
    await consegna(a.codice);
    await chiedi(ASTA);
    const [presa] = await q("select * from coda_prendi('mini')");
    expect([Number(presa.id_pvp), Number(presa.ripete)]).toEqual([ASTA, Number((await righe())[0].id)]);
  });
  it("prima richiesta ancora in lavorazione: non se ne crea una seconda, anche dopo ore", async () => {
    const a = await chiedi(ASTA);
    await q("update richieste_annuncio set stato = 'in_ricerca_perizia', creata_il = now() - interval '5 hours' where codice = $1", [a.codice]);
    expect(await chiedi(ASTA)).toMatchObject({ ok: true, codice: a.codice, doppione: true });
    expect((await righe()).length).toBe(1);
  });
  it("prima richiesta in attesa del pagamento da giorni: resta quella, serve ancora il pagamento", async () => {
    await q("insert into crediti (email, origine, schede, usate) values ('a@esempio.it', 'gratuite', 2, 2)");
    const a = await chiedi(ASTA);
    await q("update richieste_annuncio set creata_il = now() - interval '10 days' where codice = $1", [a.codice]);
    expect(await chiedi(ASTA)).toEqual({ ok: true, codice: a.codice, serve_pagamento: true, doppione: true });
    expect((await righe()).length).toBe(1);
  });
  it("richiesta ripetuta ancora in lavorazione: una terza richiesta non ne crea un'altra", async () => {
    const a = await chiedi(ASTA);
    await consegna(a.codice);
    const b = await chiedi(ASTA);
    expect(await chiedi(ASTA)).toMatchObject({ ok: true, codice: b.codice, doppione: true });
    expect((await righe()).length).toBe(2);
  });
  it("dopo 30 giorni è una richiesta nuova: scala una scheda", async () => {
    const a = await chiedi(ASTA);
    await consegna(a.codice);
    await q("update richieste_annuncio set creata_il = now() - interval '31 days' where codice = $1", [a.codice]);
    const b = await chiedi(ASTA);
    expect(b.ripetuta).toBeUndefined();
    expect(b).toMatchObject({ ok: true, saldo: 0 });
    const [, dopo] = await righe();
    expect([dopo.ripete, dopo.credito_id === null]).toEqual([null, false]);
  });
  it("a 29 giorni vale ancora", async () => {
    const a = await chiedi(ASTA);
    await consegna(a.codice);
    await q("update richieste_annuncio set creata_il = now() - interval '29 days' where codice = $1", [a.codice]);
    expect((await chiedi(ASTA)).ripetuta).toBe(true);
  });
  it("prima richiesta chiusa senza Scheda (errore o non trovata): la nuova è una richiesta normale", async () => {
    for (const stato of ["errore", "non_trovata"]) {
      await db.exec("delete from richieste_annuncio; delete from crediti;");
      const a = await chiedi(ASTA);
      await q("update richieste_annuncio set stato = $2 where codice = $1", [a.codice, stato]);
      const b = await chiedi(ASTA);
      expect([b.ripetuta, b.doppione, b.saldo]).toEqual([undefined, undefined, 1]);
      expect(await crediti()).toEqual([{ origine: "gratuite", schede: 2, usate: 1 }]);
    }
  });
  it("un'altra email o un'altra asta non c'entrano: richiesta normale", async () => {
    const a = await chiedi(ASTA);
    await consegna(a.codice);
    expect((await chiedi(ASTA, "b@esempio.it")).ripetuta).toBeUndefined();
    expect((await chiedi(ASTA_2)).ripetuta).toBeUndefined();
    expect((await crediti()).map((c) => c.usate).sort()).toEqual([1, 2]);
  });
  it("al massimo 3 rinvii in 24 ore: al quarto si risponde con l'ultima consegnata, senza un'altra richiesta", async () => {
    let ultima = await chiedi(ASTA);
    await consegna(ultima.codice);
    for (let i = 0; i < 3; i++) {
      // l'ora di creazione si sposta indietro per non toccare il limite di 5 richieste all'ora per IP
      await q("update richieste_annuncio set creata_il = creata_il - interval '2 hours'");
      ultima = await chiedi(ASTA);
      expect(ultima.ripetuta).toBe(true);
      await consegna(ultima.codice);
    }
    await q("update richieste_annuncio set creata_il = creata_il - interval '2 hours'");
    expect(await chiedi(ASTA)).toMatchObject({ ok: true, codice: ultima.codice, doppione: true });
    expect((await righe()).length).toBe(4);
    expect(await crediti()).toEqual([{ origine: "gratuite", schede: 2, usate: 1 }]);
  });
  it("un'asta non più in vendita non si rimanda: stesso rifiuto di sempre", async () => {
    const a = await chiedi(ASTA_2);
    await consegna(a.codice);
    await q("update aste set stato = 'sospesa' where id_annuncio = $1", [ASTA_2]);
    expect(await chiedi(ASTA_2)).toEqual({ ok: false, errore: "asta_non_disponibile" });
    await q("update aste set stato = 'in_corso' where id_annuncio = $1", [ASTA_2]);
  });
  it("la pulizia dei 12 mesi cancella la richiesta ripetuta senza errori", async () => {
    const a = await chiedi(ASTA);
    await consegna(a.codice);
    await chiedi(ASTA);
    await q("delete from richieste_annuncio where codice = $1", [a.codice]);
    const [rimasta] = await righe();
    expect(rimasta.ripete).toBeNull();
  });
});
