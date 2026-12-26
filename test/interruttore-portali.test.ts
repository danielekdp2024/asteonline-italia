import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { conTurno, PortaleSpento } from "../src/fonti/turno.js";
import type { Query, Transazione } from "../src/db/repo.js";

const MIGRAZIONE = readFileSync("supabase/migrations/0023_interruttore_aste_giudiziarie.sql", "utf8");

async function db() {
  const pg = new PGlite();
  await pg.exec("create role anon; create role authenticated;");
  await pg.exec(MIGRAZIONE);
  const q: Query = async (t, p = []) => (await pg.query(t, p as any[])).rows as any;
  const transazione: Transazione = (fn) => pg.transaction((tx) => fn(async (t, p = []) => (await tx.query(t, p as any[])).rows as any)) as any;
  return { pg, q, transazione };
}

describe("interruttore unico e turno comune (0023)", () => {
  it("Aste Giudiziarie parte acceso e si spegne/riaccende con una riga", async () => {
    const { q } = await db();
    expect((await q("select acceso from portali_esterni where portale = 'astegiudiziarie.it'"))[0].acceso).toBe(true);
    await q("update portali_esterni set acceso = false, motivo = 'no alla PEC', cambiato_il = now() where portale = 'astegiudiziarie.it'");
    expect((await q("select acceso from portale_turno('astegiudiziarie.it', 6)"))[0].acceso).toBe(false);
    await q("update portali_esterni set acceso = true where portale = 'astegiudiziarie.it'");
    expect((await q("select acceso from portale_turno('astegiudiziarie.it', 6)"))[0].acceso).toBe(true);
  });

  it("un portale sconosciuto è spento; il blocco automatico spegne", async () => {
    const { q } = await db();
    expect((await q("select acceso from portale_turno('altro.it', 6)"))[0].acceso).toBe(false);
    await q("select portale_spegni('astegiudiziarie.it', 'HTTP 403')");
    const r = (await q("select acceso, motivo from portali_esterni where portale = 'astegiudiziarie.it'"))[0];
    expect(r.acceso).toBe(false);
    expect(r.motivo).toBe("HTTP 403");
  });

  it("dopo una richiesta il turno chiede di aspettare la pausa", async () => {
    const { q } = await db();
    expect(Number((await q("select attesa_s from portale_turno('astegiudiziarie.it', 6)"))[0].attesa_s)).toBe(0);
    await q("select portale_fatto('astegiudiziarie.it')");
    const att = Number((await q("select attesa_s from portale_turno('astegiudiziarie.it', 6)"))[0].attesa_s);
    expect(att).toBeGreaterThan(5);
    expect(att).toBeLessThanOrEqual(6);
  });

  it("conTurno: esegue la richiesta, segna l'ora anche se fallisce, e rifiuta se spento", async () => {
    const { q, transazione } = await db();
    expect(await conTurno(transazione, "astegiudiziarie.it", 0, async () => 42)).toBe(42);
    await q("update portali_esterni set ultima_richiesta = null");
    await expect(conTurno(transazione, "astegiudiziarie.it", 0, async () => { throw new Error("rete"); })).rejects.toThrow("rete");
    expect((await q("select ultima_richiesta from portali_esterni"))[0].ultima_richiesta).not.toBeNull();
    await q("update portali_esterni set acceso = false");
    let chiamata = false;
    await expect(conTurno(transazione, "astegiudiziarie.it", 0, async () => { chiamata = true; })).rejects.toBeInstanceOf(PortaleSpento);
    expect(chiamata).toBe(false);
  });

  it("il sito (anon) non può leggere né usare l'interruttore", () => {
    expect(MIGRAZIONE).toMatch(/revoke all on portali_esterni from anon, authenticated/);
    expect(MIGRAZIONE).toMatch(/revoke all on function portale_turno\(text, numeric\) from public, anon, authenticated/);
  });
});
