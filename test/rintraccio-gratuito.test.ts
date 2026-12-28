/**
 * Rintraccio gratuito in «Ho visto un annuncio» (migrazione 0031, Daniele 22/12/2026).
 * Postgres reale (PGlite) con tutte le migrazioni; le chiamate arrivano come dal sito (ruolo anon).
 *
 *   - prime 2 richieste o crediti disponibili: come prima, Scheda Analisi;
 *   - gratuite finite e nessun credito: si cerca comunque l'asta, senza pagamento, senza crediti, senza Scheda Analisi;
 *   - restano i limiti per visitatore e per email;
 *   - le richieste dalla pagina di un'asta restano a pagamento.
 * Email e numeri sono inventati.
 */
import { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SUPABASE_FINTO, comeUtente } from "./supabase-finto.js";

let db: PGlite;
const q = async <T = any>(sql: string, params?: unknown[]) => (await db.query<T>(sql, params as any[])).rows as T[];
const ip = (n: number | string) => createHash("sha256").update(`ip-${n}`).digest("hex");
const LINK = "https://www.immobiliare.it/annunci/123456/";
const ASTA = 4600010;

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
let n = 0;
/** Ogni richiesta con un annuncio diverso (altrimenti sarebbe un doppione) e, se non detto, da un visitatore diverso. */
const chiedi = (email = "a@esempio.it", link = `${LINK}?n=${++n}`, impronta: string | null = ip(`v${n}`)) =>
  dalSito("select richiesta_crea($1, $2, false, $3) as r", [link, email, impronta]);
const stato = (codice: string) => dalSito("select richiesta_stato($1) as r", [codice]);
const righe = () => q("select * from richieste_annuncio order by id");
const crediti = (email = "a@esempio.it") => q("select origine, schede, usate from crediti where email = $1 order by id", [email]);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_FINTO);
  for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
  }
  await db.query(
    `insert into aste (id_annuncio, categoria, stato, stato_annuncio_pvp, dettaglio_completo, data_ora_vendita)
     values ($1, 'residenziale', 'in_corso', null, true, (now() at time zone 'Europe/Rome') + interval '30 days')`, [ASTA]);
}, 60000);

beforeEach(async () => {
  await db.exec("delete from richieste_annuncio; delete from crediti; delete from pagamenti; delete from sito_segreti;");
});

describe("rintraccio gratuito: quando scatta", () => {
  it("le prime 2 richieste sono Schede Analisi come prima: in coda, una gratuita ciascuna, nessun rintraccio", async () => {
    const a = await chiedi(), b = await chiedi();
    expect(a).toMatchObject({ ok: true, posizione: 1, saldo: 1 });
    expect(b).toMatchObject({ ok: true, posizione: 2, saldo: 0 });
    for (const r of [a, b]) { expect(r.rintraccio).toBeUndefined(); expect(r.serve_pagamento).toBeUndefined(); }
    expect((await righe()).map((r) => [r.stato, r.solo_rintraccio, r.credito_id != null])).toEqual([["in_coda", false, true], ["in_coda", false, true]]);
    expect(await crediti()).toEqual([{ origine: "gratuite", schede: 2, usate: 2 }]);
  });

  it("alla terza richiesta, senza crediti: niente pagamento, la richiesta va in coda come solo rintraccio e non scala niente", async () => {
    await chiedi(); await chiedi();
    const terza = await chiedi();
    expect(terza).toMatchObject({ ok: true, posizione: 3, rintraccio: true, saldo: 0 });
    expect(terza.serve_pagamento).toBeUndefined();
    expect(terza.codice).toHaveLength(32);
    const r = (await righe())[2];
    expect([r.stato, r.solo_rintraccio, r.credito_id, r.id_pvp]).toEqual(["in_coda", true, null, null]);
    expect(await crediti()).toEqual([{ origine: "gratuite", schede: 2, usate: 2 }]);
    expect((await righe()).filter((x) => x.stato === "attesa_pagamento")).toEqual([]);
  });

  it("con un credito acquistato la terza richiesta è una Scheda Analisi, non un rintraccio", async () => {
    await chiedi(); await chiedi();
    await q("insert into crediti (email, origine, schede, usate, scade_il) values ('a@esempio.it', 'pacchetto', 3, 0, now() + interval '1 year')");
    const terza = await chiedi();
    expect(terza).toMatchObject({ ok: true, saldo: 2 });
    expect(terza.rintraccio).toBeUndefined();
    expect((await righe())[2]).toMatchObject({ stato: "in_coda", solo_rintraccio: false });
    expect((await crediti())[1]).toEqual({ origine: "pacchetto", schede: 3, usate: 1 });
  });

  it("finito anche il pacchetto si torna al rintraccio", async () => {
    await q("insert into crediti (email, origine, schede, usate) values ('a@esempio.it', 'gratuite', 2, 2)");
    await q("insert into crediti (email, origine, schede, usate, scade_il) values ('a@esempio.it', 'pacchetto', 1, 1, now() + interval '1 year')");
    expect(await chiedi()).toMatchObject({ ok: true, rintraccio: true });
  });

  it("un'altra email ha ancora le sue 2 gratuite", async () => {
    await chiedi(); await chiedi();
    expect((await chiedi()).rintraccio).toBe(true);
    const altra = await chiedi("b@esempio.it");
    expect(altra.rintraccio).toBeUndefined();
    expect(altra.saldo).toBe(1);
  });
});

describe("rintraccio gratuito: nessun credito in nessun esito", () => {
  const rintraccio = async () => {
    await q("insert into crediti (email, origine, schede, usate) values ('a@esempio.it', 'gratuite', 2, 2)");
    return chiedi();
  };
  for (const esito of ["pronta", "non_trovata", "errore"]) {
    it(`chiusa in «${esito}»: le schede usate restano 2 su 2`, async () => {
      const r = await rintraccio();
      await q("update richieste_annuncio set stato = $1 where codice = $2", [esito, r.codice]);
      expect(await crediti()).toEqual([{ origine: "gratuite", schede: 2, usate: 2 }]);
    });
  }

  it("un pagamento arrivato dopo non trasforma il rintraccio in una Scheda Analisi", async () => {
    const r = await rintraccio();
    await q("insert into crediti (email, origine, schede, usate, scade_il) values ('a@esempio.it', 'pacchetto', 3, 0, now() + interval '1 year')");
    await q("select richieste_sblocca('a@esempio.it')");
    const [riga] = await q("select stato, solo_rintraccio, credito_id from richieste_annuncio where codice = $1", [r.codice]);
    expect(riga).toEqual({ stato: "in_coda", solo_rintraccio: true, credito_id: null });
    expect((await crediti())[1].usate).toBe(0);
  });
});

describe("rintraccio gratuito: cosa vede la pagina", () => {
  it("richiesta_stato dice che è un rintraccio, in coda e a mail partita", async () => {
    await q("insert into crediti (email, origine, schede, usate) values ('a@esempio.it', 'gratuite', 2, 2)");
    const r = await chiedi();
    expect(await stato(r.codice)).toMatchObject({ ok: true, stato: "in_coda", rintraccio: true, posizione: 1 });
    await q(`update richieste_annuncio set stato = 'pronta', esito = '{"fase":"asta_rintracciata","email":{"inviata_il":"2026-12-22T10:00:00+00:00"}}' where codice = $1`, [r.codice]);
    const s = await stato(r.codice);
    expect(s).toMatchObject({ stato: "pronta", rintraccio: true, asta_trovata: true, email_inviata: true });
    expect(JSON.stringify(s)).not.toContain("a@esempio.it");
  });

  it("una richiesta normale ha rintraccio false", async () => {
    const r = await chiedi();
    expect((await stato(r.codice)).rintraccio).toBe(false);
  });
});

describe("rintraccio gratuito: i limiti restano", () => {
  beforeEach(async () => {
    await q("insert into crediti (email, origine, schede, usate) values ('a@esempio.it', 'gratuite', 2, 2)");
  });

  it("per visitatore: 5 richieste all'ora, la sesta è rifiutata", async () => {
    for (let i = 0; i < 5; i++) expect(await chiedi("a@esempio.it", `${LINK}?v=${i}`, ip("stesso"))).toMatchObject({ ok: true, rintraccio: true });
    expect(await chiedi("a@esempio.it", `${LINK}?v=6`, ip("stesso"))).toEqual({ ok: false, errore: "troppe_richieste" });
  });

  it("per email: 10 richieste all'ora anche da visitatori diversi, l'undicesima è rifiutata", async () => {
    for (let i = 0; i < 10; i++) expect((await chiedi()).ok).toBe(true);
    expect(await chiedi()).toEqual({ ok: false, errore: "troppe_richieste" });
    expect((await righe()).length).toBe(10);
  });

  it("link non valido ed email non valida si rifiutano come prima", async () => {
    expect(await chiedi("a@esempio.it", "https://esempio.it/annuncio")).toEqual({ ok: false, errore: "link_non_valido" });
    expect(await chiedi("non-una-email")).toEqual({ ok: false, errore: "email_non_valida" });
  });
});

describe("rintraccio gratuito: la pagina di un'asta resta a pagamento", () => {
  it("richiesta_crea_asta, finite le gratuite: serve il pagamento, nessun rintraccio", async () => {
    await q("insert into crediti (email, origine, schede, usate) values ('a@esempio.it', 'gratuite', 2, 2)");
    const r = await dalSito<any>("select richiesta_crea_asta($1, $2, false, $3) as r", [ASTA, "a@esempio.it", ip("asta")]);
    expect(r).toMatchObject({ ok: true, serve_pagamento: true });
    expect(r.rintraccio).toBeUndefined();
    expect((await righe())[0]).toMatchObject({ stato: "attesa_pagamento", solo_rintraccio: false });
  });
});

describe("rintraccio gratuito: pagina e punto d'ingresso del sito", () => {
  const pagina = readFileSync("sito/analisi.html", "utf8");
  const php = readFileSync("sito/analizza.php", "utf8");

  it("analizza.php lascia passare alla pagina il campo rintraccio dello stato", () => {
    expect(php).toMatch(/'schede_gratuite', 'schede_pagate', 'rintraccio'[,\]]/);
  });

  it("la pagina non chiede il pagamento: conferma, avanzamento ed esito propri del rintraccio", () => {
    expect(pagina).toContain("rintraccio = x.rintraccio === true;");
    expect(pagina).toContain("Hai usato le tue Schede Analisi gratuite. Cerchiamo comunque l\\'asta: se la troviamo ti scriviamo a ");
    expect(pagina).toContain("Abbiamo trovato l\\'asta: ti abbiamo scritto a ");
    expect(pagina).toContain("if (rintraccio && x.stato === 'pronta' && x.email_inviata)");
    // l'esito del rintraccio non parla di Scheda inviata, di saldo o di pacchetti
    const esito = pagina.slice(pagina.indexOf("function rintracciata("), pagina.indexOf("// 3. Scheda Analisi inviata"));
    expect(esito.length).toBeGreaterThan(300);
    expect(esito).not.toMatch(/Scheda Analisi inviata|pagamento\.html|pacchett|acquist|Ti rest/);
  });

  it("asta non trovata: lo stesso messaggio unico, senza richiesta di pagamento", () => {
    const blocco = pagina.slice(pagina.indexOf("function nonTrovata("), pagina.indexOf("function nuovo("));
    expect(blocco).toContain("TITOLO_NON_DISPONIBILE");
    expect(blocco).not.toMatch(/pagamento|pacchett|acquist/);
  });
});
