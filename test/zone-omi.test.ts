/**
 * Collauda le zone OMI (migrazione 0010 e src/fonti/omi.ts) su un Postgres reale (PGlite), con le
 * zone e le quotazioni vere di Viterbo (2° semestre 2025, catturate da RADAR dai servizi pubblici
 * dell'Agenzia delle Entrate – OMI): zona di ogni asta, ricerche per zona OMI, valutazione nella scheda.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import { caricaOmi, leggiOmi } from "../src/fonti/omi.js";
import { comeUtente, SUPABASE_FINTO } from "./supabase-finto.js";

const VITERBO = JSON.parse(gunzipSync(readFileSync("test/fixtures/omi/viterbo-20252.json.gz")).toString("utf8"));
const U = {
  staff: "00000000-0000-0000-0000-00000000000a",
  anna: "00000000-0000-0000-0000-0000000000d1", // Lazio, imposta le ricerche
  bruno: "00000000-0000-0000-0000-0000000000d2", // Toscana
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

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_FINTO);
  for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
  }
  const tra30 = "(now() at time zone 'Europe/Rome')::date + 30 + time '10:00'";
  await db.exec(`
    insert into regioni values (12, 'Lazio', 'lazio'), (9, 'Toscana', 'toscana');
    insert into province values ('VT', 'Viterbo', 'viterbo', 12), ('FI', 'Firenze', 'firenze', 9);
    insert into comuni values (56059, 'Viterbo', 'viterbo', 'VT'), (48017, 'Firenze', 'firenze', 'FI');
    insert into lotti (id_lotto) values (1), (2), (3), (4);
    insert into aste (id_annuncio, id_lotto, categoria, sigla_provincia, cod_comune, comune, cod_regione, lat, lon,
                      prezzo_base, offerta_minima, stato, data_ora_vendita, raw_dettaglio) values
      (1, 1, 'residenziale', 'VT', 56059, 'Viterbo', 12, 42.417, 12.105, 90000, 67500, 'in_corso', ${tra30}, '{}'),   -- centro storico (B6)
      (2, 2, 'residenziale', 'VT', 56059, 'Viterbo', 12, 42.43, 12.09, 90000, 67500, 'in_corso', ${tra30}, '{}'),     -- C3
      (3, 3, 'residenziale', 'VT', 56059, 'Viterbo', 12, 42.45, 12.05, 90000, 67500, 'in_corso', ${tra30}, '{}'),     -- agricola (R3)
      (4, 4, 'residenziale', 'VT', 56059, 'Viterbo', 12, null, null, 90000, 67500, 'in_corso', ${tra30}, '{}');       -- senza coordinate
    insert into caratteristiche (id_annuncio, esito, mq, valore_stima, dati) values (1, 'ok', 70, 100000, '{}');
    insert into auth.users (id, email, email_confirmed_at) values
      ${Object.entries(U).map(([k, v]) => `('${v}', '${k}@example.com', now())`).join(", ")};
    insert into profili values ('${U.staff}', 'staff', 'Daniele'), ('${U.anna}', 'cliente', 'Anna'), ('${U.bruno}', 'cliente', 'Bruno');
    insert into clienti (nome, utente_id, email) values ('Anna', '${U.anna}', 'anna@example.com'), ('Bruno', '${U.bruno}', 'bruno@example.com');
    insert into abilitazioni_scouting (cliente_id, cod_regione, dal, al, puo_impostare_ricerche) values
      (1, 12, current_date - 1, current_date + 60, true), (2, 9, current_date - 1, current_date + 60, true);
  `);
  await caricaOmi(q, leggiOmi(VITERBO));
  await q("select assegna_zone_omi()");
}, 60000);

describe("lettura del file di RADAR", () => {
  it("8 zone di Viterbo con chiave stabile, perimetro chiuso [lon, lat] e quotazioni senza doppioni", () => {
    const zone = leggiOmi(VITERBO);
    expect(zone.map((z) => z.chiave)).toEqual(["M082:B6", "M082:C3", "M082:D4", "M082:D5", "M082:E3", "M082:E4", "M082:R3", "M082:R4"]);
    const b6 = zone[0];
    expect(b6).toMatchObject({ sigla_provincia: "VT", semestre: "20252", fascia: "Centrale", descrizione: "CENTRO STORICO" });
    const anello = b6.geometria.coordinates[0];
    expect(anello[0]).toEqual(anello.at(-1));
    expect(anello[0][0]).toBeLessThan(anello[0][1]); // lon (12,…) prima di lat (42,…)
    expect(zone.find((z) => z.zona === "R3")!.geometria.coordinates).toHaveLength(5); // pezzi e buchi
    expect(b6.quotazioni).toContainEqual(expect.objectContaining({ tipologia: "Abitazioni civili", stato: "Normale", min: 800, max: 1200 }));
  });

  it("un file sbagliato si ferma con un errore", () => {
    expect(() => leggiOmi({ ...VITERBO, codice: "Viterbo" })).toThrow();
    expect(() => leggiOmi({ ...VITERBO, zone: [{ zona: "X", anelli: [[[42, 12], [42.1, 12]]] }] })).toThrow(/senza perimetro/);
  });
});

describe("zona OMI delle aste", () => {
  it("ogni asta con coordinate riceve la sua zona; senza coordinate resta vuota", async () => {
    const r = await q("select id_annuncio::int id, zona_omi, zona_omi_semestre from aste order by 1");
    expect(r).toEqual([
      { id: 1, zona_omi: "M082:B6", zona_omi_semestre: "20252" },
      { id: 2, zona_omi: "M082:C3", zona_omi_semestre: "20252" },
      { id: 3, zona_omi: "M082:R3", zona_omi_semestre: "20252" },
      { id: 4, zona_omi: null, zona_omi_semestre: null },
    ]);
  });

  it("ricaricare lo stesso semestre non duplica; le aste già fatte non si ricalcolano", async () => {
    await caricaOmi(q, leggiOmi(VITERBO));
    expect(await q("select count(*)::int n from zone_omi")).toEqual([{ n: 8 }]);
    expect(await q("select assegna_zone_omi() n")).toEqual([{ n: 0 }]);
  });
});

describe("ricerche per zona OMI", () => {
  it("dello staff: basta la zona", async () => {
    const r = await come("staff", "insert into ricerche (cliente_id, nome, zone_omi) values (1, 'centro', '{M082:B6,M082:C3}')",
      "select trova_abbinamenti(currval('ricerche_id_seq'))",
      "select array_agg(id_annuncio order by id_annuncio)::int[] ids from abbinamenti where ricerca_id = currval('ricerche_id_seq')");
    expect(r).toEqual([{ ids: [1, 2] }]);
  });

  it("del cliente: sceglie fra le zone della sua regione e le rivede per nome", async () => {
    expect((await come("anna", "select chiave from zone_omi_scouting order by 1")).map((z) => z.chiave)).toHaveLength(8);
    expect(await come("bruno", "select * from zone_omi_scouting")).toEqual([]);
    const r = await come("anna", "select salva_mia_ricerca(null, 'Centro storico', p_zone_omi => '{M082:B6}')",
      "select zone_omi_nomi, aste from mie_ricerche");
    expect(r).toEqual([{ zone_omi_nomi: ["Viterbo B6 · centro storico"], aste: 1 }]);
    await expect(come("bruno", "select salva_mia_ricerca(null, 'x', p_zone_omi => '{M082:B6}')")).rejects.toThrow(/non è nella regione/);
  });

  it("il cliente non legge le tabelle delle zone", async () => {
    expect(await come("anna", "select * from zone_omi")).toEqual([]);
    expect(await come("anna", "select * from quotazioni_omi")).toEqual([]);
    await expect(come("anna", "select assegna_zone_omi()")).rejects.toThrow(/permission denied/);
  });
});

describe("valutazione OMI nella scheda dettagliata", () => {
  it("zona e quotazioni dell'asta, prima il residenziale", async () => {
    const [{ s }] = await come("staff", "select scheda_dettagliata(1) s");
    expect(s.omi).toMatchObject({ chiave: "M082:B6", zona: "B6", fascia: "Centrale", descrizione: "CENTRO STORICO", semestre: "20252" });
    expect(s.omi.quotazioni[0]).toMatchObject({ destinazione: "Residenziale", tipologia: "Abitazioni civili", stato: "Ottimo", min: 1200, max: 1800 });
    expect(s.perizia.valore_stima).toBe(100000); // il resto della scheda non cambia
  });

  it("senza coordinate: nessuna zona; i controlli su chi chiama restano quelli della 0008", async () => {
    expect((await come("staff", "select scheda_dettagliata(4) s"))[0].s.omi).toBeNull();
    await expect(come("bruno", "select scheda_dettagliata(1)")).rejects.toThrow(/fuori dalla regione/);
    const [{ s }] = await come("anna", "select scheda_dettagliata(2) s");
    expect(s.omi.zona).toBe("C3");
  });
});
