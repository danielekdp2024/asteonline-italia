/**
 * Ritorno indietro dalle migrazioni 0031 e 0032 (Daniele, 28/12/2026: «prima prepara e prova il comando per tornare
 * indietro»). Postgres reale (PGlite) con tutte le migrazioni; le chiamate arrivano come dal sito (ruolo anon).
 * Email e numeri sono inventati.
 */
import { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { FILE_RITORNO, FUNZIONI, MIGRAZIONI, definizione, ritorna, sqlRitorno, stato } from "../src/ritorno-0031-0032.js";
import { SUPABASE_FINTO, comeUtente } from "./supabase-finto.js";

let db: PGlite;
const ip = (n: number | string) => createHash("sha256").update(`ip-${n}`).digest("hex");
const q = async (sql: string) => (await db.exec(sql)).at(-1)!.rows as Record<string, unknown>[];
const migrazioni = () => readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();

/** Come `npm run db:migra`: applica i file non ancora segnati e li segna. */
async function migra(): Promise<string[]> {
  await db.exec("create table if not exists schema_migrazioni (nome text primary key, applicata_il timestamptz not null default now())");
  const fatte = new Set((await db.query<{ nome: string }>("select nome from schema_migrazioni")).rows.map((r) => r.nome));
  const applicate: string[] = [];
  for (const f of migrazioni()) {
    if (fatte.has(f)) continue;
    await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
    await db.query("insert into schema_migrazioni (nome) values ($1)", [f]);
    applicate.push(f);
  }
  return applicate;
}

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
const chiedi = (email: string) =>
  dalSito("select richiesta_crea($1, $2, false, $3) as r", [`https://www.immobiliare.it/annunci/${++n}/`, email, ip(`v${n}`)]);
const corpo = async (nome: string) =>
  String((await db.query<{ d: string }>("select pg_get_functiondef(p.oid) as d from pg_proc p where p.proname = $1", [nome])).rows[0].d);

beforeEach(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_FINTO);
  await migra();
}, 60000);

describe("ritorno indietro dalle migrazioni 0031 e 0032", () => {
  it("il file salvato è il testo generato dalle migrazioni precedenti, e sta fuori dalla cartella delle migrazioni", () => {
    expect(readFileSync(FILE_RITORNO, "utf8")).toBe(sqlRitorno());
    expect(FILE_RITORNO.startsWith("supabase/migrations")).toBe(false);
    expect(migrazioni().some((f) => f.includes("ritorno"))).toBe(false);
    // le versioni «di prima» sono davvero le ultime prima della 0031
    for (const [nome, migrazione] of FUNZIONI) {
      const definita = migrazioni().filter((f) => readFileSync(`supabase/migrations/${f}`, "utf8").includes(`create or replace function ${nome}(`));
      expect(definita.filter((f) => f < MIGRAZIONI[0]).at(-1), nome).toBe(migrazione);
      expect(definizione(migrazione, nome)).not.toMatch(/solo_rintraccio|senza_scheda/);
    }
  });

  it("il ritorno non cancella dati: nessun drop, nessun delete tranne le due righe dell'elenco delle migrazioni", () => {
    const sql = sqlRitorno().split("\n").filter((r) => !r.trimStart().startsWith("--")).join("\n");
    expect(sql).not.toMatch(/\bdrop\b|\btruncate\b|\balter\s+table\b/i);
    expect(sql.match(/\bdelete\s+from\s+(\w+)/gi)).toEqual(["delete from schema_migrazioni"]);
  });

  it("prima del ritorno: la terza richiesta senza crediti è un rintraccio gratuito; dopo: aspetta il pagamento, come prima", async () => {
    for (let i = 0; i < 2; i++) expect(await chiedi("a@esempio.it")).toMatchObject({ ok: true });
    const terza = await chiedi("a@esempio.it");
    expect(terza).toMatchObject({ ok: true, rintraccio: true });
    expect(await stato(q)).toEqual({ segnate: [...MIGRAZIONI], nuove: ["richiesta_crea", "richiesta_crea_asta", "richiesta_stato"] });

    const { dopo } = await ritorna(q);
    expect(dopo).toEqual({ segnate: [], nuove: [] });

    for (let i = 0; i < 2; i++) await chiedi("b@esempio.it");
    const dopoRitorno = await chiedi("b@esempio.it");
    expect(dopoRitorno.rintraccio).toBeUndefined();
    const [riga] = (await db.query<{ stato: string; solo_rintraccio: boolean }>(
      "select stato, solo_rintraccio from richieste_annuncio where codice = $1", [dopoRitorno.codice])).rows;
    expect(riga).toEqual({ stato: "attesa_pagamento", solo_rintraccio: false });
    // lo stato di una richiesta si legge ancora, senza i campi nuovi
    const st = await dalSito("select richiesta_stato($1) as r", [dopoRitorno.codice]);
    expect(st).toMatchObject({ ok: true });
    expect(st).not.toHaveProperty("rintraccio");
    expect(st).not.toHaveProperty("senza_scheda");
  });

  it("le tre funzioni tornano identiche a quelle di un database fermo alla migrazione precedente", async () => {
    const vecchio = new PGlite();
    await vecchio.exec(SUPABASE_FINTO);
    for (const f of migrazioni().filter((m) => m < MIGRAZIONI[0])) await vecchio.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
    await ritorna(q);
    for (const [nome] of FUNZIONI) {
      const prima = String((await vecchio.query<{ d: string }>("select pg_get_functiondef(p.oid) as d from pg_proc p where p.proname = $1", [nome])).rows[0].d);
      expect(await corpo(nome), nome).toBe(prima);
    }
  }, 60000);

  it("le richieste già create e la colonna solo_rintraccio restano; dopo il ritorno db:migra riapplica 0031 e 0032", async () => {
    for (let i = 0; i < 3; i++) await chiedi("c@esempio.it");
    const prima = (await db.query("select codice, stato, solo_rintraccio from richieste_annuncio order by id")).rows;
    expect(prima.filter((r: any) => r.solo_rintraccio)).toHaveLength(1);
    await ritorna(q);
    expect((await db.query("select codice, stato, solo_rintraccio from richieste_annuncio order by id")).rows).toEqual(prima);
    expect(await migra()).toEqual([...MIGRAZIONI]);
    expect(await chiedi("c@esempio.it")).toMatchObject({ ok: true, rintraccio: true });
    expect((await stato(q)).nuove).toHaveLength(3);
  });

  it("in una transazione annullata (prova a vuoto) il database resta com'era", async () => {
    const prima = await Promise.all(FUNZIONI.map(([nome]) => corpo(nome)));
    await db.exec("begin");
    await ritorna(q);
    await db.exec("rollback");
    expect(await Promise.all(FUNZIONI.map(([nome]) => corpo(nome)))).toEqual(prima);
    expect((await stato(q)).segnate).toEqual([...MIGRAZIONI]);
  });

  it("su un database dove 0031 e 0032 non sono mai state applicate il ritorno non cambia nulla e non dà errore", async () => {
    const vecchio = new PGlite();
    await vecchio.exec(SUPABASE_FINTO);
    await vecchio.exec("create table schema_migrazioni (nome text primary key, applicata_il timestamptz not null default now())");
    for (const f of migrazioni().filter((m) => m < MIGRAZIONI[0])) await vecchio.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
    const qv = async (sql: string) => (await vecchio.exec(sql)).at(-1)!.rows as Record<string, unknown>[];
    const esito = await ritorna(qv);
    expect(esito.prima).toEqual({ segnate: [], nuove: [] });
    expect(esito.dopo).toEqual({ segnate: [], nuove: [] });
  }, 60000);
});
