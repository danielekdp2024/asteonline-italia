/**
 * Collauda la migration 0008 (scheda dettagliata riservata) su un Postgres reale (PGlite):
 * la scheda si apre allo staff sempre, al cliente solo con un'abilitazione in corso e solo nella
 * sua regione; la regione la sceglie il cliente una volta; nessuno legge la tabella delle abilitazioni.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { comeUtente, SUPABASE_FINTO } from "./supabase-finto.js";

const U = {
  staff: "00000000-0000-0000-0000-00000000000a",
  mario: "00000000-0000-0000-0000-0000000000b1", // abilitato, regione da scegliere
  anna: "00000000-0000-0000-0000-0000000000b2", // abilitata sul Lazio
  piero: "00000000-0000-0000-0000-0000000000b3", // abilitazione scaduta
  gino: "00000000-0000-0000-0000-0000000000b4", // abilitazione revocata
  luca: "00000000-0000-0000-0000-0000000000b5", // cliente mai abilitato
} as const;
type Chi = keyof typeof U | "anon";
let db: PGlite;

async function come<T = any>(chi: Chi, ...sql: string[]): Promise<T[]> {
  let rows: T[] = [];
  await db.transaction(async (tx) => {
    await tx.exec(chi === "anon" ? comeUtente("anon") : comeUtente("authenticated", U[chi]));
    for (const s of sql) rows = (await tx.query<T>(s)).rows;
    await tx.rollback();
  });
  return rows;
}
const errore = (chi: Chi, sql: string, testo?: RegExp) => expect(come(chi, sql)).rejects.toThrow(testo);
const SCHEDA = (id: number) => `select scheda_dettagliata(${id}) s`;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_FINTO);
  for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
  }
  const oggi = "(now() at time zone 'Europe/Rome')::date";
  await db.exec(`
    insert into regioni values (8, 'Lazio', 'lazio'), (9, 'Toscana', 'toscana');
    insert into province values ('RM', 'Roma', 'roma', 8), ('FI', 'Firenze', 'firenze', 9);
    insert into comuni values (58091, 'Roma', 'roma', 'RM'), (48017, 'Firenze', 'firenze', 'FI');
    insert into lotti (id_lotto) values (100), (200);
    insert into aste (id_annuncio, id_lotto, categoria, sigla_provincia, cod_comune, comune, cod_regione, regione, indirizzo,
                      prezzo_base, offerta_minima, stato, data_ora_vendita, raw_dettaglio) values
      (1, 100, 'residenziale', 'RM', 58091, 'Roma', 8, 'Lazio', 'Via di Torre Angela 1', 50000, 37500, 'in_corso', ${oggi} + 30 + time '10:00', '{}'),
      (2, 200, 'residenziale', 'FI', 48017, 'Firenze', 9, 'Toscana', 'Via Roma 2', 90000, 67500, 'in_corso', ${oggi} + 30 + time '10:00', '{}');
    insert into storico_vendite (id_lotto, id_annuncio, data_vendita, prezzo_base, offerta_minima, esito) values
      (100, 90, '2026-03-10 10:00', 66667, 50000, 'deserta'), (100, 1, ${oggi} + 30 + time '10:00', 50000, 37500, null);
    insert into allegati (id_allegato, id_annuncio, tipo, nome_file, link_pvp) values
      (11, 1, 'AVEND', 'avviso.pdf', 'https://pvp.giustizia.it/a'), (12, 1, 'PERIZ', 'perizia.pdf', 'https://pvp.giustizia.it/p');
    insert into caratteristiche (id_annuncio, esito, mq, stato_occupazione, abusi, valore_stima, dati) values
      (1, 'ok', 68, 'libero', false, 88000, '{}');
    insert into auth.users (id, email, email_confirmed_at) values
      ${Object.entries(U).map(([k, v]) => `('${v}', '${k}@example.com', now())`).join(", ")};
    insert into profili values ('${U.staff}', 'staff', 'Daniele'),
      ${Object.entries(U).filter(([k]) => k !== "staff").map(([k, v]) => `('${v}', 'cliente', '${k}')`).join(", ")};
    insert into clienti (nome, utente_id, email) values
      ('Mario', '${U.mario}', 'mario@example.com'), ('Anna', '${U.anna}', 'anna@example.com'),
      ('Piero', '${U.piero}', 'piero@example.com'), ('Gino', '${U.gino}', 'gino@example.com'),
      ('Luca', '${U.luca}', 'luca@example.com');
    insert into abilitazioni_scouting (cliente_id, cod_regione, dal, al, revocata_il, nota_staff) values
      (1, null, ${oggi} - 1, ${oggi} + 60, null, 'mandato firmato'),
      (2, 8, ${oggi}, ${oggi} + 30, null, null),
      (3, 8, ${oggi} - 90, ${oggi} - 1, null, null),
      (4, 8, ${oggi} - 1, ${oggi} + 30, now(), null);
    insert into analisi_perizie (cliente_id, id_annuncio, stato, occupazione, difformita, stima, vincoli_spese, bozza, pronta_il) values
      (5, 1, 'pronta', 'Libero', 'Nessuna', 'Comparativa', 'Nessuno', '{"segreta":1}', now());
  `);
}, 60000);

describe("scheda dettagliata", () => {
  it("al cliente abilitato nella sua regione: stima, perizia, documenti, storico e analisi pronta", async () => {
    const [{ s }] = await come("anna", SCHEDA(1));
    expect(s.perizia).toMatchObject({ valore_stima: 88000, mq: 68, stato_occupazione: "libero", abusi: false });
    expect(s.prezzo_base).toBe(50000);
    expect(s.offerta_minima).toBe(37500);
    expect(s.documenti[0]).toMatchObject({ tipo: "PERIZ", link_pvp: "https://pvp.giustizia.it/p" });
    expect(s.storico).toEqual([expect.objectContaining({ prezzo_base: 66667, offerta_minima: 50000, esito: "deserta" })]);
    expect(s.analisi).toMatchObject({ occupazione: "Libero", stima: "Comparativa" });
    expect(JSON.stringify(s)).not.toContain("segreta"); // la bozza dello staff non esce
  });

  it("fuori dalla regione del cliente: rifiutata", async () => {
    await errore("anna", SCHEDA(2), /fuori dalla regione/);
  });

  it("regione non ancora scelta, scaduta, revocata o mai abilitato: rifiutata", async () => {
    await errore("mario", SCHEDA(1), /Scegli prima la regione/);
    await errore("piero", SCHEDA(1), /dopo la call/);
    await errore("gino", SCHEDA(1), /dopo la call/);
    await errore("luca", SCHEDA(1), /dopo la call/);
    await errore("anon", SCHEDA(1));
  });

  it("allo staff sempre, in ogni regione", async () => {
    const [{ s }] = await come("staff", SCHEDA(2));
    expect(s.comune).toBe("Firenze");
  });

  it("asta che non esiste: errore chiaro", async () => {
    await errore("anna", SCHEDA(999), /Asta non trovata/);
  });
});

describe("regione dello scouting", () => {
  it("il cliente vede il suo accesso, con le date e se deve scegliere la regione", async () => {
    expect(await come("mario", "select regione, deve_scegliere from mio_scouting")).toEqual([{ regione: null, deve_scegliere: true }]);
    expect(await come("anna", "select regione, deve_scegliere from mio_scouting")).toEqual([{ regione: "Lazio", deve_scegliere: false }]);
    expect(await come("piero", "select * from mio_scouting")).toEqual([]);
    expect(await come("luca", "select * from mio_scouting")).toEqual([]);
  });

  it("sceglie la regione una volta, poi la scheda si apre solo lì", async () => {
    const r = await come("mario", "select scegli_regione_scouting(9)", SCHEDA(2), "select regione from mio_scouting");
    expect(r).toEqual([{ regione: "Toscana" }]);
    await expect(come("mario", "select scegli_regione_scouting(9)", SCHEDA(1))).rejects.toThrow(/fuori dalla regione/);
    await expect(come("mario", "select scegli_regione_scouting(9)", "select scegli_regione_scouting(8)")).rejects.toThrow(/già scelta/);
  });

  it("senza accesso attivo o con una regione che non esiste: rifiutata", async () => {
    await errore("luca", "select scegli_regione_scouting(8)", /non è attivo/);
    await errore("anna", "select scegli_regione_scouting(9)", /già scelta/);
    await errore("mario", "select scegli_regione_scouting(99)", /Regione non trovata/);
  });

  it("i clienti non leggono né scrivono la tabella delle abilitazioni; lo staff sì", async () => {
    expect(await come("anna", "select * from abilitazioni_scouting")).toEqual([]);
    expect(await come("anna", "select * from gestione_scouting")).toEqual([]);
    await errore("anna", "insert into abilitazioni_scouting (cliente_id, cod_regione, al) values (2, 9, current_date + 999)");
    await errore("anon", "select * from mio_scouting");
    const r = await come("staff", "select count(*)::int n, count(*) filter (where attiva)::int attive from gestione_scouting");
    expect(r).toEqual([{ n: 4, attive: 2 }]);
  });
});
