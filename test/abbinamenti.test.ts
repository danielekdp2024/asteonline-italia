/**
 * Collauda la migration 0005 (clienti, ricerche, abbinamenti) su un Postgres reale (PGlite, in memoria):
 * piano in numero, criteri di ricerca, "da verificare", riesecuzione.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SUPABASE_FINTO } from "./supabase-finto.js";

let db: PGlite;
const q = async <T = any>(sql: string, params?: unknown[]) => (await db.query<T>(sql, params as any[])).rows;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_FINTO); // ruoli e utenti di Supabase, assenti in PGlite
  for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
  }
  await db.exec(`
    insert into regioni values (8, 'Lazio', 'lazio');
    insert into province values ('RM', 'Roma', 'roma', 8), ('VT', 'Viterbo', 'viterbo', 8);
    insert into comuni values (58091, 'Roma', 'roma', 'RM'), (56059, 'Viterbo', 'viterbo', 'VT'), (56046, 'Tarquinia', 'tarquinia', 'VT');
    insert into clienti (nome) values ('Mario');
  `);
}, 60000);

type Asta = { id: number; categoria?: string; prov?: string; comune?: number; lat?: number | null; lon?: number | null;
  base?: number | null; minima?: number | null; giorni?: number; stato?: string };
async function asta(a: Asta) {
  await q(
    `insert into aste (id_annuncio, categoria, sigla_provincia, cod_comune, lat, lon, prezzo_base, offerta_minima, stato, data_ora_vendita)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, (now() at time zone 'Europe/Rome')::date + $10::int + time '10:00')`,
    [a.id, a.categoria ?? "residenziale", a.prov ?? "VT", a.comune ?? 56059, a.lat === undefined ? 42.42 : a.lat,
     a.lon === undefined ? 12.1 : a.lon, a.base === undefined ? 100000 : a.base, a.minima === undefined ? 75000 : a.minima,
     a.stato ?? "in_corso", a.giorni ?? 30],
  );
}
async function perizia(id: number, c: Record<string, unknown> = {}, esito = "ok") {
  const k = Object.keys(c);
  await q(
    `insert into caratteristiche (id_annuncio, esito, dati${k.map((x) => ", " + x).join("")}) values ($1, $2, '{}'${k.map((_, i) => `, $${i + 3}`).join("")})`,
    [id, esito, ...Object.values(c)],
  );
}
async function ricerca(r: Record<string, unknown> = {}): Promise<number> {
  const k = Object.keys(r);
  const rows = await q<{ id: string }>(
    `insert into ricerche (cliente_id, nome${k.map((x) => ", " + x).join("")}) values (1, 'prova'${k.map((_, i) => `, $${i + 1}`).join("")}) returning id`,
    Object.values(r),
  );
  return Number(rows[0].id);
}
const trova = async (id: number, aste?: number[]) =>
  Number((await q("select trova_abbinamenti($1, $2::bigint[]) n", [id, aste ?? null]))[0].n);
/** id → "ok" oppure i motivi "da verificare" */
async function esito(id: number): Promise<Record<number, string>> {
  const rows = await q("select id_annuncio, completo, da_verificare from abbinamenti where ricerca_id = $1 order by 1", [id]);
  return Object.fromEntries(rows.map((r: any) => {
    expect(r.completo).toBe(r.da_verificare.length === 0);
    return [Number(r.id_annuncio), r.completo ? "ok" : r.da_verificare.join(",")];
  }));
}

beforeEach(async () => {
  await db.exec("delete from ricerche; delete from aste;");
});

describe("piano in numero", () => {
  const casi: [string | null, number | null][] = [
    ["terra", 0], ["Terra", 0], ["T", 0], ["PT", 0], ["piano terra", 0], ["rialzato", 0], ["T (terreno)", 0], ["terra (T)", 0],
    ["1", 1], ["primo", 1], ["Primo", 1], ["1°", 1], ["2", 2], ["2°", 2], ["secondo", 2], ["II", 2], ["3°", 3], ["quarto", 4], ["9", 9],
    ["S1", -1], ["seminterrato", -1], ["interrato", -1], ["S2", -2], ["S3", -3], ["primo sottostrada", -1],
    ["seminterrato (S1)", -1], ["S1 (interrato)", -1], ["S1 (primo sottostrada)", -1], ["S1 seminterrato", -1],
    // più livelli: il più basso fuori terra
    ["T-1", 0], ["terra e primo", 0], ["S1-T-1", 0], ["T-S1", 0], ["S1, T, 1, 2", 0], ["S-T-1", 0], ["S-1, T, 1", 0],
    ["PS1-PT-P1-P2", 0], ["S1 + PT", 0], ["0-1", 0], ["seminterrato, terra/rialzato, 1° e sottotetto", 0],
    ["terra, primo seminterrato, secondo seminterrato", 0], ["terra e interrato (-1, -2)", 0], ["S2, T, sottotetto", 0],
    ["1-2", 1], ["primo e secondo (sottotetto)", 1], ["P2-P3", 2], ["PT-2P", 0], ["2°-3°", 2], ["3 e seminterrato", 3],
    ["S1/1/2/3", 1], ["4/5", 4], ["4/attico", 4], ["S1-S2-T", 0],
    // precisazioni tra parentesi o dopo
    ["primo (catastalmente secondo)", 1], ["primo (T-1)", 1], ["1 (accesso dal piano terra)", 1], ["4 interno 8", 4],
    ["3° (con locale pertinenziale ai piani T e S1)", 3], ["primo (con piano seminterrato S1 e piano terra)", 1],
    ["secondo (mansardato), accesso dal piano terra con vano scala autonomo", 2], ["terra, con seminterrato e sottotetto", 0],
    ["ultimo (secondo, interno 5, secondo il pignoramento)", 2], ["quarto (ultimo, mansardato)", 4],
    // niente da capire
    ["sottotetto", null], ["ultimo", null], ["", null], [null, null],
  ];
  it("valori reali delle perizie", async () => {
    const r = await q("select t.p, piano_numero(t.p) n from unnest($1::text[]) with ordinality t(p, i) order by i", [casi.map((c) => c[0])]);
    expect(r.map((x: any) => [x.p, x.n])).toEqual(casi);
  });

  it("la colonna piano_num si calcola da sola e segue le modifiche", async () => {
    await asta({ id: 1 });
    await perizia(1, { piano: "S1-T-1" });
    expect((await q("select piano_num from caratteristiche"))[0].piano_num).toBe(0);
    await q("update caratteristiche set piano = 'terzo'");
    expect((await q("select piano_num from caratteristiche"))[0].piano_num).toBe(3);
  });
});

describe("criteri che scartano (zona, categoria, data, prezzo)", () => {
  it("ricerca senza criteri: tutte le aste in corso ad almeno 10 giorni", async () => {
    await asta({ id: 1 });
    await asta({ id: 2, giorni: 5 }); // troppo vicina
    await asta({ id: 3, giorni: -2 }); // passata
    await asta({ id: 4, stato: "sospesa" });
    await asta({ id: 5, giorni: 10 }); // giusto al limite
    const r = await ricerca();
    expect(await trova(r)).toBe(2);
    expect(await esito(r)).toEqual({ 1: "ok", 5: "ok" });
  });

  it("giorni minimi e data entro", async () => {
    await asta({ id: 1, giorni: 5 });
    await asta({ id: 2, giorni: 30 });
    await asta({ id: 3, giorni: 90 });
    const r = await ricerca({ giorni_minimi_all_asta: 0 });
    await q("update ricerche set data_asta_entro = (now() at time zone 'Europe/Rome')::date + 30 where id = $1", [r]);
    await trova(r);
    expect(await esito(r)).toEqual({ 1: "ok", 2: "ok" }); // il giorno limite è compreso
  });

  it("categoria", async () => {
    await asta({ id: 1 });
    await asta({ id: 2, categoria: "commerciale" });
    await asta({ id: 3, categoria: "box" });
    const r = await ricerca({ categorie: ["residenziale", "commerciale"] });
    await trova(r);
    expect(Object.keys(await esito(r))).toEqual(["1", "2"]);
  });

  it("zona: provincia, oppure comune, oppure raggio", async () => {
    await asta({ id: 1, prov: "VT", comune: 56059 }); // Viterbo
    await asta({ id: 2, prov: "VT", comune: 56046, lat: 42.25, lon: 11.76 }); // Tarquinia, ~34 km da Viterbo
    await asta({ id: 3, prov: "RM", comune: 58091, lat: 41.9, lon: 12.5 }); // Roma
    await asta({ id: 4, prov: "RM", comune: 58091, lat: null, lon: null }); // senza coordinate
    const prov = await ricerca({ province: ["VT"] });
    const com = await ricerca({ comuni: [56046] });
    const mista = await ricerca({ province: ["RM"], comuni: [56046] });
    const r15 = await ricerca({ centro_lat: 42.42, centro_lon: 12.1, raggio_km: 15 });
    const r40 = await ricerca({ centro_lat: 42.42, centro_lon: 12.1, raggio_km: 40 });
    for (const r of [prov, com, mista, r15, r40]) await trova(r);
    expect(Object.keys(await esito(prov))).toEqual(["1", "2"]);
    expect(Object.keys(await esito(com))).toEqual(["2"]);
    expect(Object.keys(await esito(mista))).toEqual(["2", "3", "4"]);
    expect(Object.keys(await esito(r15))).toEqual(["1"]);
    expect(Object.keys(await esito(r40))).toEqual(["1", "2"]);
    expect((await q("select round(distanza_km(42.42, 12.1, 41.9, 12.5)) d"))[0].d).toBe(67); // Viterbo–Roma
    await expect(ricerca({ raggio_km: 10 })).rejects.toThrow(); // raggio senza centro
  });

  it("prezzo: di default la base d'asta (decisione del 2/12/2026), a scelta l'offerta minima", async () => {
    await asta({ id: 1, base: 100000, minima: 75000 });
    await asta({ id: 2, base: 160000, minima: 120000 });
    await asta({ id: 3, base: 200000, minima: 150000 });
    await asta({ id: 4, base: 110000, minima: null }); // offerta minima non pubblicata
    const minima = await ricerca({ prezzo_max: 120000, campo_prezzo: "offerta_minima" });
    const base = await ricerca({ prezzo_max: 120000 });
    const fascia = await ricerca({ prezzo_min: 100000, prezzo_max: 150000, campo_prezzo: "offerta_minima" });
    for (const r of [minima, base, fascia]) await trova(r);
    expect(await esito(minima)).toEqual({ 1: "ok", 2: "ok", 4: "prezzo" });
    expect(await esito(base)).toEqual({ 1: "ok", 4: "ok" });
    expect(await esito(fascia)).toEqual({ 2: "ok", 3: "ok", 4: "prezzo" });
    expect((await q("select campo_prezzo from ricerche where id = $1", [base]))[0].campo_prezzo).toBe("prezzo_base");
  });
});

describe("criteri da perizia: scartano solo se il dato c'è", () => {
  it("mq, camere, bagni", async () => {
    await asta({ id: 1 });
    await perizia(1, { mq: 85, camere: 2, bagni: 1 });
    await asta({ id: 2 });
    await perizia(2, { mq: 50, camere: 1, bagni: 1 }); // troppo piccolo
    await asta({ id: 3 });
    await perizia(3, { mq: 90, camere: null, bagni: 2 }); // camere non indicate
    await asta({ id: 4 }); // nessuna perizia
    await asta({ id: 5 });
    await perizia(5, { mq: 300, camere: 5, bagni: 3 }); // troppo grande
    const r = await ricerca({ mq_min: 70, mq_max: 120, camere_min: 2, bagni_min: 1 });
    expect(await trova(r)).toBe(3);
    expect(await esito(r)).toEqual({ 1: "ok", 3: "camere", 4: "mq,camere,bagni" });
  });

  it("perizia non riuscita (illeggibile, senza perizia) = dato mancante", async () => {
    await asta({ id: 1 });
    await perizia(1, { mq: 20 }, "perizia_illeggibile"); // i dati di una lettura fallita non contano
    await asta({ id: 2 });
    await perizia(2, {}, "senza_perizia");
    const r = await ricerca({ mq_min: 70 });
    await trova(r);
    expect(await esito(r)).toEqual({ 1: "mq", 2: "mq" });
  });

  it("senza criteri da perizia, l'asta senza perizia è un abbinamento completo", async () => {
    await asta({ id: 1, categoria: "box" });
    const r = await ricerca({ categorie: ["box"], prezzo_max: 100000 });
    await trova(r);
    expect(await esito(r)).toEqual({ 1: "ok" });
  });

  it("piano minimo e massimo", async () => {
    const piani: [number, string | null][] = [[1, "terra"], [2, "2°"], [3, "S1-T-1"], [4, "5"], [5, "sottotetto"], [6, null], [7, "rialzato"], [8, "seminterrato"]];
    for (const [id, piano] of piani) {
      await asta({ id });
      await perizia(id, { piano });
    }
    const alti = await ricerca({ piano_min: 1 });
    const bassi = await ricerca({ piano_min: 0, piano_max: 2 });
    await trova(alti);
    await trova(bassi);
    expect(await esito(alti)).toEqual({ 2: "ok", 4: "ok", 5: "piano", 6: "piano" });
    expect(await esito(bassi)).toEqual({ 1: "ok", 2: "ok", 3: "ok", 5: "piano", 6: "piano", 7: "ok" });
  });

  it("ascensore obbligatorio ed escludi abusi", async () => {
    await asta({ id: 1 });
    await perizia(1, { ascensore: true, abusi: false });
    await asta({ id: 2 });
    await perizia(2, { ascensore: false, abusi: false });
    await asta({ id: 3 });
    await perizia(3, { ascensore: true, abusi: true });
    await asta({ id: 4 });
    await perizia(4, { ascensore: null, abusi: null });
    const r = await ricerca({ ascensore: true, escludi_abusi: true });
    await trova(r);
    expect(await esito(r)).toEqual({ 1: "ok", 4: "ascensore,abusi" });
    const libera = await ricerca(); // senza questi criteri passano tutte
    await trova(libera);
    expect(await esito(libera)).toEqual({ 1: "ok", 2: "ok", 3: "ok", 4: "ok" });
  });

  it("locato: mai scartato; con escludi_locati esce da verificare", async () => {
    const occ = ["locato a terzi", "locato", "libero", "occupato dal debitore", null];
    for (const [i, stato_occupazione] of occ.entries()) {
      await asta({ id: i + 1 });
      await perizia(i + 1, { stato_occupazione });
    }
    const escludi = await ricerca({ escludi_locati: true });
    const tutte = await ricerca();
    await trova(escludi);
    await trova(tutte);
    expect(await esito(escludi)).toEqual({ 1: "locato", 2: "locato", 3: "ok", 4: "ok", 5: "ok" });
    expect(await esito(tutte)).toEqual({ 1: "ok", 2: "ok", 3: "ok", 4: "ok", 5: "ok" });
  });
});

describe("riesecuzione", () => {
  it("non duplica, conta solo i nuovi, mantiene proposte e scarti, toglie le 'nuova' non più valide", async () => {
    for (const id of [1, 2, 3]) await asta({ id, minima: 80000 });
    const r = await ricerca({ prezzo_max: 100000, mq_min: 70, campo_prezzo: "offerta_minima" });
    expect(await trova(r)).toBe(3);
    expect(await trova(r)).toBe(0);
    expect(await esito(r)).toEqual({ 1: "mq", 2: "mq", 3: "mq" });

    await q("update abbinamenti set stato = 'proposta', proposta_il = now() where id_annuncio = 1");
    await q("update abbinamenti set stato = 'scartata', motivo_scarto = 'zona rumorosa' where id_annuncio = 2");
    // arriva la perizia della 1; le aste 1, 2 e 3 salgono di prezzo oltre il limite; ne arriva una nuova
    await perizia(1, { mq: 90 });
    await q("update aste set offerta_minima = 130000");
    await asta({ id: 4, minima: 90000 });
    await perizia(4, { mq: 80 });
    expect(await trova(r)).toBe(1);
    const righe = await q("select id_annuncio, stato, motivo_scarto, completo from abbinamenti where ricerca_id = $1 order by 1", [r]);
    expect(righe.map((x: any) => [Number(x.id_annuncio), x.stato, x.motivo_scarto, x.completo])).toEqual([
      [1, "proposta", null, false], // già proposta: resta, anche se non corrisponde più
      [2, "scartata", "zona rumorosa", false],
      [4, "nuova", null, true],
    ]);

    // l'asta proposta torna in criterio con la perizia letta: stato invariato, ora completa
    await q("update aste set offerta_minima = 95000 where id_annuncio = 1");
    expect(await trova(r)).toBe(0);
    expect((await q("select stato, completo, da_verificare from abbinamenti where id_annuncio = 1"))[0])
      .toEqual({ stato: "proposta", completo: true, da_verificare: [] });
  });

  it("solo le aste indicate (giro notturno): le altre non si toccano", async () => {
    for (const id of [1, 2, 3]) await asta({ id });
    const r = await ricerca({ prezzo_max: 100000, campo_prezzo: "offerta_minima" });
    expect(await trova(r, [1, 2])).toBe(2);
    expect(Object.keys(await esito(r))).toEqual(["1", "2"]);
    await q("update aste set offerta_minima = 500000 where id_annuncio in (1, 2)");
    expect(await trova(r, [2, 3])).toBe(1); // la 2 esce, la 3 entra, la 1 non è stata riguardata
    expect(Object.keys(await esito(r))).toEqual(["1", "3"]);
  });

  it("tutte le ricerche attive; quelle disattivate restano ferme; ricerca inesistente = errore", async () => {
    await asta({ id: 1 });
    await asta({ id: 2, categoria: "box" });
    const a = await ricerca({ categorie: ["residenziale"] });
    const b = await ricerca({ categorie: ["box"] });
    const spenta = await ricerca({ attiva: false });
    expect(Number((await q("select trova_abbinamenti_tutte() n"))[0].n)).toBe(2);
    expect(await esito(a)).toEqual({ 1: "ok" });
    expect(await esito(b)).toEqual({ 2: "ok" });
    expect(await esito(spenta)).toEqual({});
    expect(await trova(spenta)).toBe(0);
    await asta({ id: 3 });
    expect(Number((await q("select trova_abbinamenti_tutte($1::bigint[]) n", [[3]]))[0].n)).toBe(1);
    await expect(trova(999999)).rejects.toThrow(/inesistente/);
  });
});

describe("fase notturna del motore", () => {
  it("Repo.trovaAbbinamenti: tutte le ricerche attive, conta solo i nuovi; senza ricerche non fa nulla", async () => {
    const { Repo } = await import("../src/db/repo.js");
    const repo = new Repo(async (sql: string, params?: unknown[]) => (await db.query<any>(sql, params as any[])).rows);
    expect(await repo.trovaAbbinamenti()).toEqual({ ricerche: 0, nuovi: 0 });
    await asta({ id: 1 });
    await asta({ id: 2, categoria: "box" });
    const a = await ricerca({ categorie: ["residenziale"] });
    await ricerca({ categorie: ["box"] });
    await ricerca({ attiva: false });
    expect(await repo.trovaAbbinamenti()).toEqual({ ricerche: 2, nuovi: 2 });
    expect(await repo.trovaAbbinamenti()).toEqual({ ricerche: 2, nuovi: 0 });
    // la notte dopo: un'asta nuova, e la perizia della 1 è stata letta
    await asta({ id: 3 });
    await q("update ricerche set mq_min = 70 where id = $1", [a]);
    await perizia(1, { mq: 80 });
    expect(await repo.trovaAbbinamenti()).toEqual({ ricerche: 2, nuovi: 1 });
    expect(await esito(a)).toEqual({ 1: "ok", 3: "mq" });
  });
});

describe("pulizia e sicurezza", () => {
  it("cancellando cliente o asta spariscono ricerche e abbinamenti", async () => {
    await q("insert into clienti (id, nome) values (50, 'Temporaneo')");
    await asta({ id: 1 });
    await asta({ id: 2 });
    const r = Number((await q("insert into ricerche (cliente_id, nome) values (50, 'x') returning id"))[0].id);
    await trova(r);
    await q("delete from aste where id_annuncio = 1");
    expect(Object.keys(await esito(r))).toEqual(["2"]);
    await q("delete from clienti where id = 50");
    expect(await q("select 1 from abbinamenti where ricerca_id = $1", [r])).toEqual([]);
  });

  // Dalla 0006 lo staff ha le sue regole (test/gestione.test.ts): qui resta il controllo che
  // nessuna regola valga per la chiave pubblica senza accesso.
  it("RLS accesa e nessuna regola per la chiave pubblica: senza accesso non si legge nulla", async () => {
    const t = await q(
      `select c.relname, c.relrowsecurity,
              (select count(*)::int from pg_policy p where p.polrelid = c.oid
                and (0 = any(p.polroles) or (select oid from pg_roles where rolname = 'anon') = any(p.polroles))) regole
       from pg_class c where c.relname in ('profili', 'clienti', 'ricerche', 'abbinamenti', 'email_clienti') order by 1`,
    );
    expect(t).toHaveLength(5);
    for (const x of t as any[]) expect([x.relname, x.relrowsecurity, x.regole]).toEqual([x.relname, true, 0]);
    const f = await q(
      `select has_function_privilege('anon', 'trova_abbinamenti(bigint, bigint[])', 'execute') a,
              has_function_privilege('authenticated', 'trova_abbinamenti_tutte(bigint[])', 'execute') b`,
    );
    expect(f[0]).toEqual({ a: false, b: false });
  });
});
