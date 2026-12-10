/**
 * La raccolta di oggi è già fatta? (10/12: un giro breve a mano non deve bloccare la raccolta pianificata.)
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Repo, RICHIESTE_RACCOLTA_VERA } from "../src/db/repo.js";
import { SUPABASE_FINTO } from "./supabase-finto.js";

let db: PGlite;
let repo: Repo;
const q = async <T = any>(sql: string, params?: unknown[]) => (await db.query<T>(sql, params as any[])).rows as T[];
// oggi alle 10:00 ora di Roma (dopo le 03:00): l'esecuzione conta per "oggi" in ogni caso
const OGGI_DIECI = `((now() at time zone 'Europe/Rome')::date + time '10:00') at time zone 'Europe/Rome'`;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_FINTO);
  for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
  }
  repo = new Repo(q as any);
}, 60000);
beforeEach(async () => { await db.exec("delete from esecuzioni"); });

async function esecuzione(stato: string, richieste: number) {
  await q(`insert into esecuzioni (inizio, stato, richieste) values (${OGGI_DIECI}, $1, $2)`, [stato, richieste]);
}

describe("esecuzioneGiaFattaOggi", () => {
  it("nessuna esecuzione oggi: si raccoglie", async () => {
    expect(await repo.esecuzioneGiaFattaOggi()).toBe(false);
  });
  it("un giro breve a mano (25 richieste) non conta", async () => {
    await esecuzione("ok", 25);
    expect(await repo.esecuzioneGiaFattaOggi()).toBe(false);
  });
  it("una raccolta vera conta", async () => {
    await esecuzione("ok", RICHIESTE_RACCOLTA_VERA + 1200);
    expect(await repo.esecuzioneGiaFattaOggi()).toBe(true);
  });
  it("una raccolta in corso conta (non se ne avvia un'altra)", async () => {
    await esecuzione("in_corso", 0);
    expect(await repo.esecuzioneGiaFattaOggi()).toBe(true);
  });
});
