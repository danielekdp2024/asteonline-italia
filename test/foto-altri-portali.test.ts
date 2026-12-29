/**
 * Interruttore D (Daniele, 28-29/12/2026): prima il PVP, poi il primo portale di «Pubblicato anche in» con foto, nella
 * stessa catena della fase A. Spento = solo PVP. Le gallerie già online restano identiche.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { SUPABASE_FINTO } from "./supabase-finto.js";
import { CODA_SQL, INTERRUTTORI_SQL, leggiInterruttori } from "../src/foto/correzione.js";
import { FONTE_GALLERIA_SQL, leggiFotoEscluse, ordinePortali } from "../src/sito/foto.js";

describe("interruttore D, foto di altri portali", () => {
  it("nasce spento e si legge con gli altri due", () => {
    expect(INTERRUTTORI_SQL).toContain("'foto_altri_portali'");
    expect(leggiInterruttori([]).portali).toBe(false);
    expect(leggiInterruttori([{ chiave: "foto_altri_portali", valore: "accesa" }]).portali).toBe(true);
    const m = readFileSync("supabase/migrations/0037_foto_altri_portali.sql", "utf8");
    expect(m).toContain(`('foto_altri_portali', '"spenta"')`);
    expect(readFileSync("supabase/indietro/0037_foto_altri_portali_indietro.sql", "utf8")).toContain("delete from pvp_config where chiave = 'foto_altri_portali'");
  });

  it("coda: prima il PVP; un portale solo con D acceso e per aste senza foto online; un portale solo, il primo", () => {
    expect(CODA_SQL).toContain("and i.fonte = " + FONTE_GALLERIA_SQL);
    expect(CODA_SQL).toContain("and (i.fonte = 'pvp' or ($6::boolean and a.id_annuncio <> all($3::bigint[])))");
    expect(CODA_SQL).toContain("j.fonte = i.fonte");
    expect(FONTE_GALLERIA_SQL).toMatch(/select 'pvp' where exists/);
    expect(ordinePortali("q")).toMatch(/^case q\.fonte when 'astegiudiziarie' then 0 when 'astalegale' then 1 when 'fallco' then 2 when 'asteannunci' then 3/);
  });

  it("il giro passa D solo con A acceso", () => {
    const g = readFileSync("src/foto/correzione-giro.ts", "utf8");
    expect(g).toContain("!!(interruttori.nuove && interruttori.portali)");
    const i = readFileSync("src/foto/correzione-interruttore.ts", "utf8");
    expect(i).toContain('portali=${i.nuove && i.portali ? "accesa" : "spenta"}');
    expect(readFileSync(".github/workflows/sito-mattino.yml", "utf8")).toContain("FOTO_ALTRI_PORTALI: ${{ steps.interruttore.outputs.portali }}");
  });

  it("esportazione: le foto dei portali solo senza foto PVP e senza foto online; le gallerie online non cambiano", () => {
    const e = readFileSync("src/sito/esporta.ts", "utf8");
    expect(e).toContain('const ALTRI_PORTALI = process.env.FOTO_ALTRI_PORTALI === "accesa";');
    expect(e).toContain("!r.foto?.length && ALTRI_PORTALI && !fotoOnline.has(id) ? r.foto_altri : r.foto");
    // la galleria PVP resta quella di sempre
    expect(e).toMatch(/i\.drive_file_id is not null and i\.fonte = 'pvp'\) foto,/);
  });

  it("segnaposto e immagini generiche fuori dalla galleria e dal controllo", () => {
    const s = leggiFotoEscluse(readFileSync("elenchi/foto-segnaposto.txt", "utf8"));
    expect(s.size).toBeGreaterThan(200);
    expect(readFileSync("src/sito/esporta.ts", "utf8")).toContain('elenchi/foto-segnaposto.txt');
    expect(readFileSync("src/foto/correzione-giro.ts", "utf8")).toContain('elenchi/foto-segnaposto.txt');
  });
});

describe("interruttore D sulla coda vera (PGlite)", () => {
  let db: PGlite;
  const q = async <T = any>(sql: string, params?: unknown[]) => (await db.query<T>(sql, params as any[])).rows as T[];
  const coda = async (online: number[], d: boolean) =>
    (await q<{ id_annuncio: string; drive_file_id: string }>(CODA_SQL, [100, [], online, true, false, d])).map((r) => `${r.id_annuncio}:${r.drive_file_id}`);

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(SUPABASE_FINTO);
    for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
    for (const id of [10, 11, 12])
      await q(`insert into aste (id_annuncio, categoria, stato, stato_annuncio_pvp, dettaglio_completo, data_ora_vendita)
               values ($1, 'residenziale', 'in_corso', 'P', true, (now() at time zone 'Europe/Rome') + interval '10 days')`, [id]);
    // 10: foto PVP e foto Fallco → solo PVP; 11: solo Fallco e Aste Giudiziarie → il primo portale (Aste Giudiziarie);
    // 12: solo Fallco, ma con foto online → mai
    await q(`insert into immagini (id_annuncio, ordine, url_pvp, drive_file_id, fonte) values
      (10, 1, 'u', 'pvp10', 'pvp'), (10, 2, 'u', 'fal10', 'fallco'),
      (11, 1, 'u', 'fal11', 'fallco'), (11, 2, 'u', 'ag11', 'astegiudiziarie'),
      (12, 1, 'u', 'fal12', 'fallco')`);
  }, 60000);

  it("D spento: solo foto PVP", async () => {
    expect(await coda([], false)).toEqual(["10:pvp10"]);
  });

  it("D acceso: PVP se c'è, altrimenti il primo portale con foto; le aste con foto online mai", async () => {
    expect((await coda([12], true)).sort()).toEqual(["10:pvp10", "11:ag11"]);
  });
});
