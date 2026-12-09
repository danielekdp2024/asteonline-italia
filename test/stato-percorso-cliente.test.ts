/**
 * Percorso del cliente (migration 0017): richiesta_stato dice quante schede restano (gratuite e pagate) a scheda pronta,
 * se la richiesta sta riprovando dopo un errore tecnico e da quanti minuti è stata fatta. PGlite con 0013–0017.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";

let db: PGlite;
const LINK = "https://www.immobiliare.it/annunci/134113209/";
const q = async (sql: string, p: unknown[] = []) => (await db.query<{ r: any }>(sql, p)).rows[0].r;
const stato = (c: string) => q("select richiesta_stato($1) as r", [c]);

beforeAll(async () => {
  db = new PGlite();
  await db.exec("create role anon; create role authenticated;");
  for (const f of ["0013_richieste_annuncio", "0014_richieste_consensi_pulizia_conteggio", "0015_codice_scheda_solo_mail",
    "0016_pagamenti_saldo_fatture", "0017_stato_richiesta_percorso_cliente"])
    await db.exec(readFileSync(`supabase/migrations/${f}.sql`, "utf8"));
}, 120000);

describe("richiesta_stato per il percorso del cliente", () => {
  it("a scheda pronta: schede gratuite e pagate rimaste; prima: niente saldo", async () => {
    const a = await q("select richiesta_crea($1,$2,false,'ip1') as r", [LINK, "cliente@example.com"]);
    expect(a.ok).toBe(true);
    const prima = await stato(a.codice);
    expect(prima.schede_gratuite).toBeNull();
    expect(prima.attesa_tecnica).toBe(false);
    expect(prima.minuti).toBe(0);
    await db.query("insert into crediti (email, origine, schede) values ('cliente@example.com', 'pacchetto', 3)");
    const id = (await db.query<any>("select id from richieste_annuncio where codice = $1", [a.codice])).rows[0].id;
    await db.query("select coda_aggiorna($1, 'pronta', $2::jsonb)", [id, JSON.stringify({ email: { inviata_il: "x" } })]);
    const dopo = await stato(a.codice);
    expect(dopo.stato).toBe("pronta");
    expect(dopo.schede_gratuite).toBe(1);        // 2 gratuite, una usata da questa richiesta
    expect(dopo.schede_pagate).toBe(3);
    expect(dopo.email_inviata).toBe(true);
  });

  it("attesa_tecnica solo mentre la richiesta è ancora in lavorazione", async () => {
    const a = await q("select richiesta_crea($1,$2,false,'ip2') as r", [LINK, "altro@example.com"]);
    const id = (await db.query<any>("select id from richieste_annuncio where codice = $1", [a.codice])).rows[0].id;
    await db.query("select coda_aggiorna($1, 'in_lettura', $2::jsonb)", [id, JSON.stringify({ attesa_tecnica: true })]);
    expect((await stato(a.codice)).attesa_tecnica).toBe(true);
    await db.query("select coda_aggiorna($1, 'errore', $2::jsonb)", [id, JSON.stringify({ attesa_tecnica: true })]);
    expect((await stato(a.codice)).attesa_tecnica).toBe(false);
  });
});
