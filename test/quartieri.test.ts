/**
 * Collauda i quartieri (migrazione 0012 e src/fonti/quartieri.ts) su un Postgres reale (PGlite):
 * lettura del GeoJSON (Roma Capitale, OpenStreetMap), quartiere di ogni asta, ricerche per quartiere.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { caricaQuartieri, leggiQuartieri } from "../src/fonti/quartieri.js";
import { comeUtente, SUPABASE_FINTO } from "./supabase-finto.js";

const U = {
  staff: "00000000-0000-0000-0000-00000000000a",
  anna: "00000000-0000-0000-0000-0000000000f1", // Lazio, imposta le ricerche
  bruno: "00000000-0000-0000-0000-0000000000f2", // Toscana
} as const;
type Chi = keyof typeof U;
let db: PGlite;
const q = async <T = any>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
async function come<T = any>(chi: Chi, ...sql: string[]): Promise<T[]> {
  let rows: T[] = [];
  await db.transaction(async (tx) => {
    await tx.exec(comeUtente("authenticated", U[chi]));
    for (const s of sql) rows = (await tx.query<T>(s)).rows;
    await tx.rollback();
  });
  return rows;
}

const rettangolo = (lon1: number, lat1: number, lon2: number, lat2: number) =>
  [[[lon1, lat1], [lon2, lat1], [lon2, lat2], [lon1, lat2], [lon1, lat1]]];
// come le zone urbanistiche di Roma Capitale (nomi nel campo DEN_Z_URB), semplificate
const ROMA = {
  type: "FeatureCollection",
  features: [
    { type: "Feature", properties: { DEN_Z_URB: "Torre Angela" }, geometry: { type: "Polygon", coordinates: rettangolo(12.6, 41.85, 12.64, 41.88) } },
    { type: "Feature", properties: { DEN_Z_URB: "Centro Storico" }, geometry: { type: "MultiPolygon", coordinates: [rettangolo(12.46, 41.89, 12.49, 41.91)] } },
    { type: "Feature", properties: { DEN_Z_URB: "Un punto" }, geometry: { type: "Point", coordinates: [12.5, 41.9] } },
  ],
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_FINTO);
  for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
  }
  const tra30 = "(now() at time zone 'Europe/Rome')::date + 30 + time '10:00'";
  await db.exec(`
    insert into regioni values (12, 'Lazio', 'lazio'), (9, 'Toscana', 'toscana');
    insert into province values ('RM', 'Roma', 'roma', 12), ('FI', 'Firenze', 'firenze', 9);
    insert into comuni values (58091, 'Roma', 'roma', 'RM'), (48017, 'Firenze', 'firenze', 'FI');
    insert into lotti (id_lotto) values (1), (2), (3);
    insert into aste (id_annuncio, id_lotto, categoria, sigla_provincia, cod_comune, comune, cod_regione, lat, lon,
                      prezzo_base, offerta_minima, stato, data_ora_vendita, raw_dettaglio) values
      (1, 1, 'residenziale', 'RM', 58091, 'Roma', 12, 41.865, 12.62, 49000, 36750, 'in_corso', ${tra30}, '{}'),
      (2, 2, 'residenziale', 'RM', 58091, 'Roma', 12, 41.90, 12.475, 300000, 225000, 'in_corso', ${tra30}, '{}'),
      (3, 3, 'residenziale', 'RM', 58091, 'Roma', 12, 41.95, 12.30, 90000, 67500, 'in_corso', ${tra30}, '{}');
    insert into auth.users (id, email, email_confirmed_at) values
      ${Object.entries(U).map(([k, v]) => `('${v}', '${k}@example.com', now())`).join(", ")};
    insert into profili values ('${U.staff}', 'staff', 'Daniele'), ('${U.anna}', 'cliente', 'Anna'), ('${U.bruno}', 'cliente', 'Bruno');
    insert into clienti (nome, utente_id, email) values ('Anna', '${U.anna}', 'anna@example.com'), ('Bruno', '${U.bruno}', 'bruno@example.com');
    insert into abilitazioni_scouting (cliente_id, cod_regione, dal, al, puo_impostare_ricerche) values
      (1, 12, current_date - 1, current_date + 60, true), (2, 9, current_date - 1, current_date + 60, true);
  `);
  await caricaQuartieri(q, leggiQuartieri(ROMA, { codComune: 58091, fonte: "Roma Capitale – open data", livello: "zona urbanistica" }));
}, 60000);

describe("lettura del GeoJSON", () => {
  it("poligoni e multipoligoni diventano quartieri con chiave stabile; i punti si saltano", () => {
    const r = leggiQuartieri(ROMA, { codComune: 58091, fonte: "Roma Capitale – open data" });
    expect(r.map((x) => [x.chiave, x.nome])).toEqual([["58091:torre-angela", "Torre Angela"], ["58091:centro-storico", "Centro Storico"]]);
    expect(r[0]).toMatchObject({ lat_min: 41.85, lat_max: 41.88, lon_min: 12.6, lon_max: 12.64 });
  });

  it("OpenStreetMap: nome nel campo name, pezzi con lo stesso nome uniti", () => {
    const osm = { type: "FeatureCollection", features: [
      { type: "Feature", properties: { name: "Prati", admin_level: "10" }, geometry: { type: "Polygon", coordinates: rettangolo(12.45, 41.9, 12.47, 41.92) } },
      { type: "Feature", properties: { name: "Prati", admin_level: "10" }, geometry: { type: "Polygon", coordinates: rettangolo(12.47, 41.9, 12.48, 41.91) } },
    ] };
    const [prati, ...altri] = leggiQuartieri(osm, { codComune: 58091, fonte: "© OpenStreetMap contributors (ODbL)" });
    expect(altri).toEqual([]);
    expect(prati).toMatchObject({ chiave: "58091:prati", livello: "admin_level 10" });
    expect(prati.geometria.coordinates).toHaveLength(2);
  });

  it("errori chiari: senza fonte, senza nome, coordinate metriche", () => {
    expect(() => leggiQuartieri(ROMA, { codComune: 58091, fonte: "" })).toThrow(/fonte/);
    const senzaNome = { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: rettangolo(12.6, 41.85, 12.64, 41.88) } }] };
    expect(() => leggiQuartieri(senzaNome, { codComune: 58091, fonte: "x" })).toThrow(/campo-nome/);
    const metri = { type: "FeatureCollection", features: [{ type: "Feature", properties: { name: "X" }, geometry: { type: "Polygon", coordinates: rettangolo(2310000, 4640000, 2320000, 4650000) } }] };
    expect(() => leggiQuartieri(metri, { codComune: 58091, fonte: "x" })).toThrow(/WGS84/);
  });
});

describe("quartiere delle aste e ricerche", () => {
  it("ogni asta riceve il suo quartiere; fuori dai confini resta vuoto; ricaricare ricalcola", async () => {
    expect(await q("select id_annuncio::int id, quartiere from aste order by 1")).toEqual([
      { id: 1, quartiere: "58091:torre-angela" }, { id: 2, quartiere: "58091:centro-storico" }, { id: 3, quartiere: null }]);
    expect(await q("select assegna_quartieri() n")).toEqual([{ n: 0 }]);
    await caricaQuartieri(q, leggiQuartieri(ROMA, { codComune: 58091, fonte: "Roma Capitale – open data" }));
    expect(await q("select count(*)::int n from quartieri")).toEqual([{ n: 2 }]);
  });

  it("ricerca dello staff per quartiere: Torre Angela, budget sulla base", async () => {
    const r = await come("staff", "insert into ricerche (cliente_id, nome, quartieri, prezzo_max) values (1, 'Paperino', '{58091:torre-angela}', 50000)",
      "select trova_abbinamenti(currval('ricerche_id_seq'))",
      "select array_agg(quartiere) q, array_agg(id_annuncio::int) ids from gestione_abbinamenti where ricerca_id = currval('ricerche_id_seq')");
    expect(r).toEqual([{ q: ["Torre Angela"], ids: [1] }]);
  });

  it("ricerca del cliente: sceglie i quartieri della sua regione e li rivede per nome", async () => {
    expect((await come("anna", "select chiave, nome, comune, fonte from quartieri_scouting order by 1"))[0])
      .toEqual({ chiave: "58091:centro-storico", nome: "Centro Storico", comune: "Roma", fonte: "Roma Capitale – open data" });
    expect(await come("bruno", "select * from quartieri_scouting")).toEqual([]);
    const r = await come("anna", "select salva_mia_ricerca(null, 'Casa a Torre Angela', p_quartieri => '{58091:torre-angela}', p_prezzo_max => 50000)",
      "select quartieri_nomi, aste from mie_ricerche");
    expect(r).toEqual([{ quartieri_nomi: ["Torre Angela"], aste: 1 }]);
    expect(await come("anna", "select salva_mia_ricerca(null, 'x', p_quartieri => '{58091:torre-angela}')", "select quartiere from mie_ricerche_aste"))
      .toEqual([{ quartiere: "Torre Angela" }]);
    await expect(come("bruno", "select salva_mia_ricerca(null, 'x', p_quartieri => '{58091:torre-angela}')")).rejects.toThrow(/non è nella regione/);
  });

  it("il cliente non legge la tabella dei quartieri né ricalcola", async () => {
    expect(await come("anna", "select * from quartieri")).toEqual([]);
    await expect(come("anna", "select assegna_quartieri()")).rejects.toThrow(/permission denied/);
  });
});
