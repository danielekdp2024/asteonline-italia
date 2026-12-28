/**
 * Scheda Analisi non scalata quando la perizia non c'è (migrazione 0032, Daniele 22/12/2026, verifica G).
 * Postgres reale (PGlite) con tutte le migrazioni. Il servizio restituisce la scheda (credito_rilascia) e chiude la
 * richiesta in «pronta» con esito.senza_scheda = true: qui si prova quello che ne fanno il database e la pagina.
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
const ASTA = 4600020;
const MAIL = `"email":{"inviata_il":"2026-12-22T10:00:00+00:00"}`;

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
const chiedi = (email = "a@esempio.it") => dalSito<any>("select richiesta_crea_asta($1, $2, false, $3) as r", [ASTA, email, ip(++n)]);
const stato = (codice: string) => dalSito<any>("select richiesta_stato($1) as r", [codice]);
const crediti = () => q("select origine, schede, usate from crediti where email = 'a@esempio.it' order by id");
/** Quello che fa il servizio: scheda restituita, poi richiesta chiusa in «pronta» con l'esito. */
const chiudi = async (codice: string, esito: string, restituisci: boolean) => {
  const [r] = await q("select id from richieste_annuncio where codice = $1", [codice]);
  if (restituisci) await q("select credito_rilascia($1)", [r.id]);
  await q("select coda_aggiorna($1, 'pronta', $2::jsonb)", [r.id, esito]);
};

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

describe("richiesta chiusa senza Scheda: la scheda torna nel saldo", () => {
  it("la gratuita prenotata è di nuovo disponibile e la richiesta resta «pronta»", async () => {
    const r = await chiedi();
    expect(await crediti()).toEqual([{ origine: "gratuite", schede: 2, usate: 1 }]);
    await chiudi(r.codice, `{"fase":"perizia_non_pubblicata","senza_scheda":true,${MAIL}}`, true);
    expect(await crediti()).toEqual([{ origine: "gratuite", schede: 2, usate: 0 }]);
    const [riga] = await q("select stato, credito_id from richieste_annuncio where codice = $1", [r.codice]);
    expect(riga).toEqual({ stato: "pronta", credito_id: null });
  });

  it("richiesta_stato lo dice alla pagina, con il saldo già aggiornato", async () => {
    const r = await chiedi();
    expect((await stato(r.codice)).senza_scheda).toBe(false);
    await chiudi(r.codice, `{"fase":"lotto_non_identificato","senza_scheda":true,${MAIL}}`, true);
    expect(await stato(r.codice)).toMatchObject({ stato: "pronta", senza_scheda: true, email_inviata: true, schede_gratuite: 2, schede_pagate: 0 });
  });

  it("una Scheda consegnata davvero ha senza_scheda false", async () => {
    const r = await chiedi();
    await chiudi(r.codice, `{"fase":"scheda_pronta",${MAIL}}`, false);
    expect(await stato(r.codice)).toMatchObject({ stato: "pronta", senza_scheda: false, schede_gratuite: 1 });
  });
});

describe("stessa asta chiesta di nuovo dopo una chiusura senza Scheda", () => {
  it("non è una ripetizione gratuita: è una richiesta normale e prenota una scheda", async () => {
    const prima = await chiedi();
    await chiudi(prima.codice, `{"fase":"perizia_non_pubblicata","senza_scheda":true,${MAIL}}`, true);
    const dopo = await chiedi();
    expect(dopo.codice).not.toBe(prima.codice);
    expect(dopo.doppione).toBeUndefined();
    const [riga] = await q("select stato, ripete, credito_id is not null prenotata from richieste_annuncio where codice = $1", [dopo.codice]);
    expect(riga).toEqual({ stato: "in_coda", ripete: null, prenotata: true });
    expect(await crediti()).toEqual([{ origine: "gratuite", schede: 2, usate: 1 }]);
  });

  it("senza schede disponibili serve il pagamento, come per ogni richiesta dalla pagina di un'asta", async () => {
    await q("insert into crediti (email, origine, schede, usate) values ('a@esempio.it', 'gratuite', 2, 1)");
    const prima = await chiedi();
    await chiudi(prima.codice, `{"fase":"perizia_non_pubblicata","senza_scheda":true,${MAIL}}`, true);
    await q("update crediti set usate = 2 where email = 'a@esempio.it'");
    expect(await chiedi()).toMatchObject({ ok: true, serve_pagamento: true });
  });

  it("una Scheda consegnata davvero si ripete gratis come prima (0029 invariata)", async () => {
    const prima = await chiedi();
    await chiudi(prima.codice, `{"fase":"scheda_pronta",${MAIL}}`, false);
    const dopo = await chiedi();
    const [riga] = await q("select ripete is not null ripete, credito_id from richieste_annuncio where codice = $1", [dopo.codice]);
    expect(riga).toEqual({ ripete: true, credito_id: null });
    expect(await crediti()).toEqual([{ origine: "gratuite", schede: 2, usate: 1 }]);
  });
});

describe("pagina e punto d'ingresso del sito", () => {
  const pagina = readFileSync("sito/analisi.html", "utf8");
  it("analizza.php lascia passare senza_scheda", () => {
    expect(readFileSync("sito/analizza.php", "utf8")).toMatch(/'rintraccio', 'senza_scheda'\]/);
  });
  it("la pagina non scrive «Scheda Analisi inviata»: dice che non è stata scalata e che è partita la mail", () => {
    expect(pagina).toContain("if (x.senza_scheda === true && x.stato === 'pronta' && x.email_inviata)");
    const blocco = pagina.slice(pagina.indexOf("function senzaScheda("), pagina.indexOf("// 4. asta non disponibile"));
    expect(blocco).toContain("Per questa asta non siamo riusciti a preparare la Scheda Analisi.");
    expect(blocco).toContain("La Scheda Analisi non ti è stata scalata.");
    expect(blocco).not.toMatch(/Scheda Analisi inviata|pagamento\.html|pacchett|acquist/);
    // il controllo viene prima di quello della Scheda inviata
    expect(pagina.indexOf("x.senza_scheda === true")).toBeLessThan(pagina.indexOf("avanzamento('Scheda Analisi inviata alla tua email.')"));
  });
});
