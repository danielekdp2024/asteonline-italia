/**
 * Collauda la migrazione 0011 (i tre numeri di ogni pratica) su un Postgres reale (PGlite): stima del
 * perito, prezzo base e offerta minima, con le regole di RADAR (D198, D199, D207); chi li vede.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { comeUtente, SUPABASE_FINTO } from "./supabase-finto.js";

const U = {
  staff: "00000000-0000-0000-0000-00000000000a",
  anna: "00000000-0000-0000-0000-0000000000e1", // Lazio, accesso in corso
  piero: "00000000-0000-0000-0000-0000000000e2", // accesso scaduto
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
const tre = async (id: number) => (await come("staff", `select tre_numeri(${id}) t`))[0].t;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_FINTO);
  for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
  }
  const tra30 = "(now() at time zone 'Europe/Rome')::date + 30 + time '10:00'";
  await db.exec(`
    insert into regioni values (12, 'Lazio', 'lazio');
    insert into province values ('RM', 'Roma', 'roma', 12);
    insert into comuni values (58091, 'Roma', 'roma', 'RM');
    insert into lotti (id_lotto) values (1), (2), (3), (4), (5), (6);
    insert into aste (id_annuncio, id_lotto, categoria, sigla_provincia, cod_comune, comune, cod_regione, registro,
                      prezzo_base, offerta_minima, stato, data_ora_vendita, raw_dettaglio) values
      -- 1: tutto torna (stima = base del primo esperimento, minima = 75%)
      (1, 1, 'residenziale', 'RM', 58091, 'Roma', 12, 'Esecuzioni Civili Immobiliari', 75000, 56250, 'in_corso', ${tra30}, '{}'),
      -- 2: secondo esperimento, stima diversa dal primo (attenzione, non blocca)
      (2, 2, 'residenziale', 'RM', 58091, 'Roma', 12, 'Esecuzioni Civili Immobiliari', 60000, 45000, 'in_corso', ${tra30}, '{}'),
      -- 3: stima non letta (mancante)
      (3, 3, 'residenziale', 'RM', 58091, 'Roma', 12, null, 50000, 37500, 'in_corso', ${tra30}, '{}'),
      -- 4: offerta minima che non è il 75% (dubbio)
      (4, 4, 'residenziale', 'RM', 58091, 'Roma', 12, 'Esecuzioni Civili Immobiliari', 100000, 70000, 'in_corso', ${tra30}, '{}'),
      -- 5: fallimento a base d'asta (minima = base: va bene)
      (5, 5, 'residenziale', 'RM', 58091, 'Roma', 12, 'Fallimentare', 90000, 90000, 'in_corso', ${tra30}, '{}'),
      -- 6: offerta minima arrotondata all'euro e senza base
      (6, 6, 'residenziale', 'RM', 58091, 'Roma', 12, null, 110848, 83136, 'in_corso', ${tra30}, '{}');
    update aste set prezzo_base = null where id_annuncio = 6;
    insert into storico_vendite (id_lotto, id_annuncio, data_vendita, prezzo_base, offerta_minima) values
      (2, 90, '2026-01-10 10:00', 80000, 60000), (2, 91, '2026-06-10 10:00', 64000, 48000);
    insert into caratteristiche (id_annuncio, esito, valore_stima, dati) values
      (1, 'ok', 75300, '{}'), (2, 'ok', 85000, '{}'), (4, 'ok', 100000, '{}'), (5, 'ok', 90000, '{}'), (6, 'ok', 110848, '{}');
    insert into auth.users (id, email, email_confirmed_at) values
      ${Object.entries(U).map(([k, v]) => `('${v}', '${k}@example.com', now())`).join(", ")};
    insert into profili values ('${U.staff}', 'staff', 'Daniele'), ('${U.anna}', 'cliente', 'Anna'), ('${U.piero}', 'cliente', 'Piero');
    insert into clienti (nome, utente_id, email) values ('Anna', '${U.anna}', 'anna@example.com'), ('Piero', '${U.piero}', 'piero@example.com');
    insert into abilitazioni_scouting (cliente_id, cod_regione, dal, al, puo_impostare_ricerche) values
      (1, 12, current_date - 1, current_date + 60, true), (2, 12, current_date - 90, current_date - 1, true);
    insert into ricerche (cliente_id, nome, creata_da, cod_regione, comuni) values (1, 'Roma', 'cliente', 12, '{58091}'), (2, 'Roma', 'cliente', 12, '{58091}');
    insert into abbinamenti (ricerca_id, id_annuncio, completo, trovato_il) values
      (1, 1, true, now() - interval '2 days'), (1, 3, true, now() - interval '20 days'), (2, 1, true, now());
  `);
}, 60000);

describe("i tre numeri", () => {
  it("tutto torna: stima uguale alla base del primo esperimento (entro l'1%), minima al 75%", async () => {
    expect(await tre(1)).toMatchObject({ stima: { esito: "OK", valore: 75300 }, base: { esito: "OK" }, minima: { esito: "OK" }, da_controllare: false });
  });

  it("stima diversa dal primo esperimento: attenzione, ma la pratica non si blocca (D207)", async () => {
    const t = await tre(2);
    expect(t.base_primo_esperimento).toBe(80000);
    expect(t.stima).toMatchObject({ esito: "ATTENZIONE", valore: 85000 });
    expect(t.stima.nota).toMatch(/primo esperimento/);
    expect(t.da_controllare).toBe(false);
  });

  it("stima mancante o minima che non è il 75%: da controllare", async () => {
    expect(await tre(3)).toMatchObject({ stima: { esito: "MANCANTE" }, da_controllare: true });
    const t = await tre(4);
    expect(t.minima).toMatchObject({ esito: "DUBBIO", valore: 70000 });
    expect(t.minima.nota).toMatch(/75% della base \(75\.000 €\)/);
    expect(t.da_controllare).toBe(true);
  });

  it("fuori dalle esecuzioni la vendita a base d'asta va bene; senza base è un dubbio", async () => {
    expect(await tre(5)).toMatchObject({ minima: { esito: "OK" }, da_controllare: false });
    expect(await tre(6)).toMatchObject({ base: { esito: "MANCANTE" }, minima: { esito: "DUBBIO" }, da_controllare: true });
  });
});

describe("chi li vede", () => {
  it("lo staff nelle aste abbinate", async () => {
    const r = await come("staff", "select id_annuncio::int id, valore_stima, (tre_numeri->>'da_controllare')::boolean dc from gestione_abbinamenti order by ricerca_id, id_annuncio");
    expect(r).toEqual([{ id: 1, valore_stima: "75300.00", dc: false }, { id: 3, valore_stima: null, dc: true }, { id: 1, valore_stima: "75300.00", dc: false }]);
  });

  it("il cliente con l'accesso in corso, con le nuove della settimana; con l'accesso scaduto niente stima", async () => {
    expect(await come("anna", "select id_annuncio::int id, valore_stima, tre_numeri->'minima'->>'esito' m, nuova from mie_ricerche_aste order by 1"))
      .toEqual([{ id: 1, valore_stima: "75300.00", m: "OK", nuova: true }, { id: 3, valore_stima: null, m: "OK", nuova: false }]);
    expect(await come("piero", "select id_annuncio::int id, valore_stima, tre_numeri from mie_ricerche_aste"))
      .toEqual([{ id: 1, valore_stima: null, tre_numeri: null }]);
  });

  it("al cliente la funzione non risponde; nella scheda dettagliata ci sono", async () => {
    expect(await come("anna", "select tre_numeri(1) t")).toEqual([{ t: null }]);
    expect((await come("anna", "select scheda_dettagliata(4) s"))[0].s.tre_numeri.minima.esito).toBe("DUBBIO");
    await expect(come("anon", "select tre_numeri(1)")).rejects.toThrow();
  });
});
