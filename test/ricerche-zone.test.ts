/**
 * Collauda la migration 0009 (ricerche dei mandati) su un Postgres reale (PGlite):
 * area disegnata e CAP come zone, budget confrontato con la base d'asta, ricerche impostate
 * dal cliente abilitato solo nella regione del suo accesso.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { comeUtente, SUPABASE_FINTO } from "./supabase-finto.js";

const U = {
  staff: "00000000-0000-0000-0000-00000000000a",
  anna: "00000000-0000-0000-0000-0000000000c1", // Lazio, può impostare le ricerche
  mario: "00000000-0000-0000-0000-0000000000c2", // Lazio, ricerche le imposta lo staff
  sara: "00000000-0000-0000-0000-0000000000c3", // può impostarle ma non ha ancora scelto la regione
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

// Torre Angela, all'incirca: un rettangolo [lon, lat]
const TORRE_ANGELA = { type: "Polygon", coordinates: [[[12.6, 41.85], [12.64, 41.85], [12.64, 41.88], [12.6, 41.88], [12.6, 41.85]]] };
const AREA = `'${JSON.stringify(TORRE_ANGELA)}'::jsonb`;
const salva = (zona: string, extra = "") =>
  `select salva_mia_ricerca(null, 'Casa a Torre Angela', ${zona}${extra}) id`;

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
    insert into lotti (id_lotto) values (1), (2), (3), (4);
    insert into aste (id_annuncio, id_lotto, categoria, sigla_provincia, cod_comune, comune, cod_regione, regione, cap, lat, lon,
                      prezzo_base, offerta_minima, stato, data_ora_vendita, raw_dettaglio) values
      (1, 1, 'residenziale', 'RM', 58091, 'Roma', 12, 'Lazio', '00133', 41.865, 12.62, 50000, 37500, 'in_corso', ${tra30}, '{}'),
      (2, 2, 'residenziale', 'RM', 58091, 'Roma', 12, 'Lazio', '00186', 41.898, 12.476, 45000, 33750, 'in_corso', ${tra30}, '{}'),
      (3, 3, 'residenziale', 'FI', 48017, 'Firenze', 9, 'Toscana', '50122', 43.77, 11.25, 40000, 30000, 'in_corso', ${tra30}, '{}'),
      (4, 4, 'residenziale', 'RM', 58091, 'Roma', 12, 'Lazio', '00133', 41.87, 12.61, 60000, 45000, 'in_corso', ${tra30}, '{}');
    insert into auth.users (id, email, email_confirmed_at) values
      ${Object.entries(U).map(([k, v]) => `('${v}', '${k}@example.com', now())`).join(", ")};
    insert into profili values ('${U.staff}', 'staff', 'Daniele'),
      ${Object.entries(U).filter(([k]) => k !== "staff").map(([k, v]) => `('${v}', 'cliente', '${k}')`).join(", ")};
    insert into clienti (nome, utente_id, email) values
      ('Anna', '${U.anna}', 'anna@example.com'), ('Mario', '${U.mario}', 'mario@example.com'), ('Sara', '${U.sara}', 'sara@example.com');
    insert into abilitazioni_scouting (cliente_id, cod_regione, dal, al, puo_impostare_ricerche) values
      (1, 12, current_date - 1, current_date + 60, true),
      (2, 12, current_date - 1, current_date + 60, false),
      (3, null, current_date - 1, current_date + 60, true);
    -- una ricerca impostata dallo staff per Anna: lei non la vede fra le sue
    insert into ricerche (cliente_id, nome, comuni) values (1, 'Roma, dallo staff', '{58091}');
  `);
}, 60000);

describe("area disegnata", () => {
  it("area_valida: poligono di almeno tre punti, anche dentro una Feature", async () => {
    const v = (g: unknown) => `area_valida('${JSON.stringify(g)}'::jsonb)`;
    const [r] = await come("staff", `select ${v(TORRE_ANGELA)} a, ${v({ type: "Feature", geometry: TORRE_ANGELA })} b,
      ${v({ type: "Polygon", coordinates: [[[12.6, 41.85], [12.64, 41.85]]] })} c, ${v({ type: "Point", coordinates: [12.6, 41.85] })} d,
      ${v({ type: "Polygon", coordinates: [[[12.6, 141], [12.64, 41.85], [12.6, 41.88]]] })} e`);
    expect(r).toEqual({ a: true, b: true, c: false, d: false, e: false });
  });

  it("punto_in_area: dentro, fuori, senza coordinate", async () => {
    const [r] = await come("staff", `select punto_in_area(41.865, 12.62, ${AREA}) dentro,
      punto_in_area(41.898, 12.476, ${AREA}) fuori, punto_in_area(null, 12.62, ${AREA}) senza`);
    expect(r).toEqual({ dentro: true, fuori: false, senza: false });
  });

  it("una ricerca con un'area non valida o un CAP sbagliato non si salva", async () => {
    await errore("staff", `insert into ricerche (cliente_id, nome, area) values (2, 'x', '{"type":"Point"}')`, /ricerche_area_valida/);
    await errore("staff", `insert into ricerche (cliente_id, nome, cap) values (2, 'x', '{0013}')`, /ricerche_cap_validi/);
  });
});

describe("abbinamenti dello staff", () => {
  const trovate = (colonne: string, valori: string) => [
    `insert into ricerche (cliente_id, nome, prezzo_max, ${colonne}) values (2, 'Mario', 50000, ${valori})`,
    "select trova_abbinamenti(currval('ricerche_id_seq'))",
    "select array_agg(id_annuncio order by id_annuncio)::int[] ids from abbinamenti where ricerca_id = currval('ricerche_id_seq')",
  ];

  it("area disegnata e budget sulla base d'asta: la 4 (base 60.000, minima 45.000) resta fuori", async () => {
    expect(await come("staff", ...trovate("area", AREA))).toEqual([{ ids: [1] }]);
  });

  it("CAP", async () => {
    expect(await come("staff", ...trovate("cap", "'{00186}'"))).toEqual([{ ids: [2] }]);
  });

  it("le zone si sommano: CAP oppure area", async () => {
    expect(await come("staff", ...trovate("area, cap", `${AREA}, '{00186}'`))).toEqual([{ ids: [1, 2] }]);
  });

  it("la nuova ricerca confronta il budget con la base d'asta", async () => {
    const [r] = await come("staff", "insert into ricerche (cliente_id, nome) values (2, 'x') returning campo_prezzo");
    expect(r).toEqual({ campo_prezzo: "prezzo_base" });
  });
});

describe("ricerche impostate dal cliente", () => {
  it("con l'abilitazione: salva, trova le aste e le mostra solo a lui", async () => {
    const r = await come("anna", salva(`p_area => ${AREA}`, ", p_prezzo_max => 50000"),
      "select nome, aste, prezzo_max from mie_ricerche");
    expect(r).toEqual([{ nome: "Casa a Torre Angela", aste: 1, prezzo_max: "50000.00" }]);
    const aste = await come("anna", salva(`p_area => ${AREA}`, ", p_prezzo_max => 50000"),
      "select id_annuncio::int, prezzo_base::int from mie_ricerche_aste");
    expect(aste).toEqual([{ id_annuncio: 1, prezzo_base: 50000 }]);
    expect(await come("mario", "select count(*)::int n from mie_ricerche_aste")).toEqual([{ n: 0 }]);
  });

  it("solo nella regione del suo accesso: un CAP di Firenze non trova nulla, un comune di Firenze è rifiutato", async () => {
    expect(await come("anna", salva("p_cap => '{50122}'"), "select aste from mie_ricerche")).toEqual([{ aste: 0 }]);
    await errore("anna", salva("p_comuni => '{48017}'"), /non è nella regione/);
  });

  it("la ricerca dello staff non compare fra le sue e non la può modificare", async () => {
    expect(await come("anna", "select * from mie_ricerche")).toEqual([]);
    await errore("anna", "select salva_mia_ricerca(1, 'mia', p_cap => '{00133}')", /Ricerca non trovata/);
    await errore("anna", "select attiva_mia_ricerca(1, false)", /Ricerca non trovata/);
  });

  it("senza permesso, senza regione o senza zona: rifiutata", async () => {
    await errore("mario", salva("p_cap => '{00133}'"), /dopo la firma del mandato/);
    await errore("sara", salva("p_cap => '{00133}'"), /Scegli prima la regione/);
    await errore("anna", salva("p_categorie => '{residenziale}'"), /Indica la zona/);
    await errore("anna", salva("p_cap => '{0013}'"), /CAP non è valido/);
    await errore("anna", salva(`p_area => '{"type":"Polygon","coordinates":[[[1,2],[3,4]]]}'`), /area disegnata non è valida/);
    await errore("anna", salva("p_cap => '{00133}'", ", p_prezzo_max => -5"), /numeri positivi/);
    await errore("anon", salva("p_cap => '{00133}'"));
  });

  it("al massimo 3 ricerche attive; disattivandone una se ne aggiunge un'altra", async () => {
    const tre = [1, 2, 3].map(() => salva("p_cap => '{00133}'"));
    await expect(come("anna", ...tre, salva("p_cap => '{00133}'"))).rejects.toThrow(/3 ricerche attive/);
    const r = await come("anna", ...tre, "select attiva_mia_ricerca(max(id), false) from mie_ricerche", salva("p_cap => '{00186}'"),
      "select count(*) filter (where attiva)::int attive, count(*)::int tutte from mie_ricerche");
    expect(r).toEqual([{ attive: 3, tutte: 4 }]);
    await expect(come("anna", ...tre, "select attiva_mia_ricerca(max(id), false) from mie_ricerche", salva("p_cap => '{00186}'"),
      "select attiva_mia_ricerca(min(id), true) from mie_ricerche where not attiva")).rejects.toThrow(/3 ricerche attive/);
  });

  it("sceglie i comuni solo nella sua regione e li rivede per nome", async () => {
    expect(await come("anna", "select cod_istat, nome from comuni_scouting")).toEqual([{ cod_istat: 58091, nome: "Roma" }]);
    expect(await come("sara", "select * from comuni_scouting")).toEqual([]);
    expect(await come("anna", salva("p_comuni => '{58091}'"), "select comuni_nomi, aste from mie_ricerche"))
      .toEqual([{ comuni_nomi: ["Roma (RM)"], aste: 3 }]); // senza budget: tutte e tre le aste di Roma
  });

  it("il cliente vede se può impostare le ricerche; non lancia gli abbinamenti da sé né scrive la tabella", async () => {
    expect(await come("anna", "select puo_impostare_ricerche from mio_scouting")).toEqual([{ puo_impostare_ricerche: true }]);
    expect(await come("mario", "select puo_impostare_ricerche from mio_scouting")).toEqual([{ puo_impostare_ricerche: false }]);
    await errore("anna", "select trova_abbinamenti(1)", /riservata allo staff/);
    await errore("anna", "insert into ricerche (cliente_id, nome, cap) values (1, 'x', '{00133}')");
    expect(await come("anna", "select * from ricerche")).toEqual([]);
  });
});
