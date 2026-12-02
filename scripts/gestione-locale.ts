/**
 * npm run gestione:locale → http://localhost:8770/gestione/ (staff) · /area/ (clienti) · / (sito)
 *
 * Server di PROVA per l'area gestione e l'area clienti, senza toccare Supabase: un Postgres in memoria (PGlite)
 * con le migrazioni vere e dati finti, più un'imitazione della piccola parte di Supabase che le
 * pagine usano (accesso con email e password, lettura e scrittura delle tabelle, funzioni).
 * Ogni richiesta gira con il ruolo di chi l'ha fatta (`anon` o `authenticated` + utente), quindi
 * le regole RLS della 0006 sono esercitate davvero.
 *
 * È un'imitazione: copre solo quello che serve alle pagine. La conferma definitiva si ha sul
 * progetto Supabase vero. Gli utenti di prova sono in UTENTI qui sotto (valgono solo qui).
 */
import { PGlite } from "@electric-sql/pglite";
import { createHmac, randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, normalize } from "node:path";
import { SUPABASE_FINTO } from "../test/supabase-finto.js";
import { gunzipSync } from "node:zlib";
import { caricaOmi, leggiOmi } from "../src/fonti/omi.js";
import { caricaQuartieri, leggiQuartieri } from "../src/fonti/quartieri.js";

const PORTA = Number(process.env.PORT ?? 8770);
const SITO = "sito";
const SEGRETO = randomUUID(); // firma dei gettoni: cambia a ogni avvio
const CHIAVE_PUBBLICA = "chiave-pubblica-di-prova";

/** Utenti di prova: esistono solo in questo server. Chi si registra dall'area clienti si aggiunge qui. */
type Utente = { id: string; email: string; password: string; ruolo: string | null; nome: string | null;
  confermata?: boolean; metadati?: Record<string, unknown> };
const UTENTI: Utente[] = [
  { id: "00000000-0000-0000-0000-0000000000a1", email: "daniele@prova.test", password: "prova-gestione", ruolo: "staff", nome: "Daniele" },
  { id: "00000000-0000-0000-0000-0000000000a2", email: "alfonso@prova.test", password: "prova-gestione", ruolo: "staff", nome: "Alfonso" },
  { id: "00000000-0000-0000-0000-0000000000c1", email: "cliente@prova.test", password: "prova-cliente", ruolo: "cliente", nome: "Mario Rossi" },
  { id: "00000000-0000-0000-0000-0000000000e1", email: "nessuno@prova.test", password: "prova-nessuno", ruolo: null, nome: null },
];

// ───────────────────────── database ─────────────────────────
const db = new PGlite();
await db.exec(SUPABASE_FINTO);
for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
  await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
}
await datiFinti();

async function datiFinti() {
  await db.exec(`
    insert into regioni values (12, 'Lazio', 'lazio');
    insert into province values ('RM', 'Roma', 'roma', 12), ('VT', 'Viterbo', 'viterbo', 12), ('LT', 'Latina', 'latina', 12),
      ('FR', 'Frosinone', 'frosinone', 12), ('RI', 'Rieti', 'rieti', 12);
    insert into comuni values (58091, 'Roma', 'roma', 'RM'), (58032, 'Fiumicino', 'fiumicino', 'RM'), (58104, 'Tivoli', 'tivoli', 'RM'),
      (56059, 'Viterbo', 'viterbo', 'VT'), (56046, 'Tarquinia', 'tarquinia', 'VT'), (56036, 'Montefiascone', 'montefiascone', 'VT'),
      (59011, 'Latina', 'latina', 'LT'), (60038, 'Frosinone', 'frosinone', 'FR'), (57059, 'Rieti', 'rieti', 'RI');
  `);
  for (const u of UTENTI) {
    await db.query("insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())", [u.id, u.email]);
    if (u.ruolo) await db.query("insert into profili values ($1, $2, $3)", [u.id, u.ruolo, u.nome]);
  }
  type A = [id: number, cat: string, tip: string, prov: string, cod: number, comune: string, ind: string, lat: number, lon: number,
    base: number, minima: number, giorni: number, perizia: Record<string, unknown> | null];
  const aste: A[] = [
    [4700001, "residenziale", "Appartamento", "VT", 56059, "Viterbo", "Via Garbini 12", 42.42, 12.105, 98000, 73500, 25,
      { mq: 85, camere: 2, bagni: 1, piano: "2°", ascensore: true, abusi: false, stato_occupazione: "libero", tipologia: "appartamento" }],
    [4700002, "residenziale", "Appartamento", "VT", 56059, "Viterbo", "Via Cattaneo 40", 42.43, 12.09, 132000, 99000, 32,
      { mq: 110, camere: 3, bagni: 2, piano: "terra", ascensore: false, abusi: true, stato_occupazione: "occupato dal debitore", tipologia: "appartamento" }],
    [4700003, "residenziale", "Villetta", "VT", 56046, "Tarquinia", "Strada Litoranea 5", 42.25, 11.75, 160000, 120000, 45,
      { mq: 140, camere: 4, bagni: 2, piano: "S1-T-1", ascensore: null, abusi: null, stato_occupazione: "locato", tipologia: "villetta" }],
    [4700004, "residenziale", "Appartamento", "VT", 56036, "Montefiascone", "Via Cassia 201", 42.54, 12.03, 61000, 45750, 18, null],
    [4700005, "residenziale", "Appartamento", "VT", 56059, "Viterbo", "Piazza del Sacrario 3", 42.418, 12.107, 115000, 86250, 60,
      { mq: 95, camere: 3, bagni: 1, piano: "1", ascensore: null, abusi: false, stato_occupazione: "locato", tipologia: "appartamento" }],
    [4700006, "residenziale", "Appartamento", "RM", 58091, "Roma", "Via Tuscolana 900", 41.86, 12.56, 210000, 157500, 28,
      { mq: 75, camere: 2, bagni: 1, piano: "4", ascensore: true, abusi: false, stato_occupazione: "libero", tipologia: "appartamento" }],
    [4700007, "residenziale", "Appartamento", "RM", 58091, "Roma", "Via Cassia 1020", 41.97, 12.44, 340000, 255000, 50,
      { mq: 120, camere: 3, bagni: 2, piano: "terzo", ascensore: true, abusi: true, stato_occupazione: "occupato dal debitore", tipologia: "appartamento" }],
    [4700008, "commerciale", "Negozio", "RM", 58091, "Roma", "Via Flaminia 480", 41.94, 12.47, 180000, 135000, 22,
      { mq: 60, camere: null, bagni: 1, piano: "terra", ascensore: null, abusi: false, stato_occupazione: "libero", tipologia: "negozio" }],
    [4700009, "commerciale", "Ufficio", "RM", 58091, "Roma", "Viale Mazzini 55", 41.915, 12.46, 260000, 195000, 70, null],
    [4700010, "box", "Box auto", "RM", 58104, "Tivoli", "Via Empolitana 14", 41.96, 12.8, 18000, 13500, 35, null],
    [4700011, "residenziale", "Appartamento", "RM", 58032, "Fiumicino", "Via della Scafa 90", 41.77, 12.24, 145000, 108750, 40,
      { mq: 70, camere: 2, bagni: 1, piano: "rialzato", ascensore: false, abusi: false, stato_occupazione: "libero", tipologia: "appartamento" }],
    [4700012, "terreni", "Terreno agricolo", "LT", 59011, "Latina", "Strada Sabotino", 41.45, 12.85, 42000, 31500, 55, null],
    [4700013, "residenziale", "Appartamento", "VT", 56059, "Viterbo", "Via Vicenza 8", 42.425, 12.11, 79000, 59250, 6,
      { mq: 65, camere: 2, bagni: 1, piano: "3°", ascensore: false, abusi: false, stato_occupazione: "libero", tipologia: "appartamento" }],
    [4700014, "residenziale", "Appartamento", "RM", 58091, "Roma", "Via di Torre Angela 120", 41.866, 12.627, 49000, 36750, 30,
      { mq: 68, camere: 2, bagni: 1, piano: "1", ascensore: false, abusi: false, stato_occupazione: "libero", tipologia: "appartamento" }],
  ];
  for (const [id, cat, tip, prov, cod, comune, ind, lat, lon, base, minima, giorni, per] of aste) {
    await db.query(
      `insert into aste (id_annuncio, categoria, tipologie_pvp, sigla_provincia, cod_comune, comune, indirizzo, lat, lon, prezzo_base,
         offerta_minima, stato, data_ora_vendita, tribunale, procedura, anno_procedura, numero_lotto)
       values ($1, $2, array[$3], $4, $5, $6, $7, $8, $9, $10, $11, 'in_corso',
         (now() at time zone 'Europe/Rome')::date + $12::int + time '10:30', $13, $14, 2024, '1')`,
      [id, cat, tip, prov, cod, comune, ind, lat, lon, base, minima, giorni, `Tribunale di ${prov === "VT" ? "Viterbo" : prov === "LT" ? "Latina" : "Roma"}`, String(id % 900)],
    );
    if (per) {
      const k = Object.keys(per);
      await db.query(
        `insert into caratteristiche (id_annuncio, esito, dati, ${k.join(", ")}) values ($1, 'ok', '{}', ${k.map((_, i) => `$${i + 2}`).join(", ")})`,
        [id, ...Object.values(per)],
      );
    }
  }
  await db.exec(`
    insert into clienti (nome, cognome, email, telefono, tipo, seguito_da, consenso_privacy, note) values
      ('Mario', 'Rossi', 'mario.rossi@example.com', '333 1112223', 'privato', '${UTENTI[0].id}', now() - interval '20 days', 'Cerca la prima casa a Viterbo, zona centro o Pilastro.'),
      ('Giulia', 'Bianchi', 'giulia.bianchi@example.com', '347 4445556', 'investitore', '${UTENTI[1].id}', now() - interval '5 days', 'Investe in piccoli tagli a Roma, anche negozi.'),
      ('Paolo', 'Verdi', null, '06 7778889', 'privato', null, null, 'Contatto telefonico: manca ancora il consenso privacy.');
    insert into ricerche (cliente_id, nome, province, comuni, categorie, prezzo_max, mq_min, camere_min, escludi_locati, escludi_abusi) values
      (1, 'Trilocale a Viterbo sotto 120.000 €', null, '{56059}', '{residenziale}', 120000, 70, 2, true, true),
      (1, 'Casa in provincia di Viterbo', '{VT}', null, '{residenziale}', 130000, null, null, false, false);
    insert into ricerche (cliente_id, nome, province, categorie, prezzo_min, prezzo_max, ascensore) values
      (2, 'Roma: appartamenti con ascensore', '{RM}', '{residenziale}', 100000, 300000, true),
      (2, 'Roma: negozi e uffici', '{RM}', '{commerciale}', null, 250000, null);
    -- il cliente di prova ha già l'accesso: è Mario Rossi
    update clienti set utente_id = '${UTENTI[2].id}', email = '${UTENTI[2].email}' where id = 1;
    -- scheda dettagliata (0008): aste nel Lazio, stima del perito, Mario abilitato dopo la call (la regione la sceglie lui)
    update aste set cod_regione = 12, regione = 'Lazio';
    update caratteristiche c set valore_stima = round(a.prezzo_base * 1.35, -3) from aste a where a.id_annuncio = c.id_annuncio;
    -- tre numeri (0011): una pratica che torna, una con la stima da leggere; le altre hanno la stima diversa dalla base (attenzione)
    update caratteristiche set valore_stima = 49000 where id_annuncio = 4700014;
    update caratteristiche set valore_stima = null where id_annuncio = 4700011;
    insert into abilitazioni_scouting (cliente_id, dal, al, nota_staff, puo_impostare_ricerche) values
      (1, current_date, current_date + 90, 'call conoscitiva del 2/12', true);
    -- ricerche dei mandati (0009): CAP delle aste di Roma
    update aste set cap = case id_annuncio when 4700014 then '00133' when 4700006 then '00174' when 4700007 then '00189'
      when 4700008 then '00191' when 4700009 then '00195' else null end;
    insert into mandati (cliente_id, stato, firmato_il) values (2, 'firmato', current_date - 3);
    insert into richieste (cliente_id, tipo, id_annuncio, messaggio, creato_il) values
      (1, 'consulenza', 4700002, 'Vorrei capire quanto costa sanare le difformità.', now() - interval '5 hours'),
      (2, 'contatto', null, null, now() - interval '2 days');
    insert into analisi_perizie (cliente_id, id_annuncio, richiesta_il) values (1, 4700002, now() - interval '5 hours');
    -- la scheda già letta dal motore per quell'asta: da qui la bozza immediata
    update caratteristiche set dati = '{"stato_occupazione":"occupato dal debitore","stato_occupazione_nota":"Abitato dall''esecutato e dalla famiglia","abusi":true,"abusi_nota":"Veranda chiusa senza titolo, sanabile","costo_regolarizzazione_euro":4500,"valore_stima_euro":98000,"valore_mercato_euro":115000,"spese_condominiali_insolute_euro":1260}'
      where id_annuncio = 4700002;
    -- una seconda analisi con la bozza scritta dalla lettura dedicata (come la lascia il motore di notte)
    insert into analisi_perizie (cliente_id, id_annuncio, richiesta_il, bozza) values (2, 4700006, now() - interval '1 day',
      '{"versione":1,"modello":"prova","creata_il":"2026-11-21T03:40:00Z","accorciata":false,"documenti":["perizia.pdf (14 pagine)","integrazione.pdf (2 pagine)"],
        "occupazione":"- L''immobile è abitato dall''esecutato e dai familiari (perizia, pagine 6 e 7).\\n- La perizia non cita contratti di affitto (perizia, pagina 7).",
        "difformita":"- Il perito dichiara l''immobile abusivo e non sanabile (perizia, pagina 9).\\n- Costo di demolizione stimato: 60.000 € (perizia, pagina 10).",
        "stima":"- Perizia: valore 0 €, terreno al netto della demolizione (perizia, pagina 10).\\n- Integrazione: valore 500.000 €, metodo comparativo e costo di costruzione (integrazione, pagina 2).",
        "vincoli_spese":"- Unica formalità: pignoramento del 19/04/2017 (perizia, pagina 8).\\n- Nessun onere condominiale (perizia, pagina 9).",
        "da_verificare":["L''annuncio riporta foglio 36, la perizia foglio 136.","Perizia e integrazione sono del 2019."]}');
    insert into esecuzioni (inizio, fine, stato) values (now() - interval '3 hours', now() - interval '2 hours 40 minutes', 'ok');
    select trova_abbinamenti_tutte();
    -- qualcosa di già valutato e qualcosa di più vecchio dell'ultima notte
    update abbinamenti set trovato_il = now() - interval '4 days' where id_annuncio in (4700002, 4700006);
    update abbinamenti set stato = 'proposta', proposta_il = now() - interval '2 days' where ricerca_id = 3 and id_annuncio = 4700006;
    update abbinamenti set stato = 'proposta', proposta_il = now() - interval '1 day' where ricerca_id = 1 and id_annuncio = 4700001;
  `);
  // zone OMI vere di Viterbo (Agenzia delle Entrate – OMI, 2° semestre 2025), le stesse dei test
  await caricaOmi(async (t, p = []) => (await db.query(t, p as any[])).rows as any,
    leggiOmi(JSON.parse(gunzipSync(readFileSync("test/fixtures/omi/viterbo-20252.json.gz")).toString("utf8"))));
  await db.query("select assegna_zone_omi(true)");
  // quartieri (0012): due confini di prova a Roma, semplificati (i veri si caricano con npm run quartieri:carica)
  const rett = (a: number, b: number, c: number, d: number) => [[[a, b], [c, b], [c, d], [a, d], [a, b]]];
  await caricaQuartieri(async (t, p = []) => (await db.query(t, p as any[])).rows as any, leggiQuartieri({ type: "FeatureCollection", features: [
    { type: "Feature", properties: { name: "Torre Angela" }, geometry: { type: "Polygon", coordinates: rett(12.6, 41.85, 12.64, 41.88) } },
    { type: "Feature", properties: { name: "Tuscolano" }, geometry: { type: "Polygon", coordinates: rett(12.53, 41.85, 12.58, 41.88) } },
  ] }, { codComune: 58091, fonte: "confini di prova (non reali)" }));
  await asteDelSito();
}

/**
 * Se nella cartella del sito ci sono i dati esportati (sito/dati/indice.json), le stesse aste
 * entrano anche nel database di prova: così dal sito di prova si può seguire un'asta vera.
 * Codici dei comuni inventati: qui servono solo i nomi.
 */
async function asteDelSito() {
  const file = join(SITO, "dati", "indice.json");
  if (!existsSync(file)) return;
  const aste = (JSON.parse(readFileSync(file, "utf8")).aste ?? []) as any[];
  const comuni = new Map<string, number>();
  for (const a of aste) {
    if (!a.pr) continue;
    await db.query("insert into province values ($1, $2, $3, 12) on conflict do nothing", [a.pr, a.prov ?? a.pr, `p-${a.pr.toLowerCase()}`]);
    let cod: number | null = null;
    if (a.com) {
      const chiave = `${a.pr}|${a.com.toLowerCase()}`;
      const noto = (await db.query<{ cod_istat: number }>("select cod_istat from comuni where sigla_provincia = $1 and lower(nome) = lower($2)", [a.pr, a.com])).rows[0];
      cod = noto?.cod_istat ?? comuni.get(chiave) ?? null;
      if (cod == null) {
        cod = 900000 + comuni.size;
        comuni.set(chiave, cod);
        await db.query("insert into comuni values ($1, $2, $3, $4)", [cod, a.com, `c-${cod}`, a.pr]);
      }
    }
    const cat = ["residenziale", "commerciale", "terreni", "box", "industriale"].includes(a.cat) ? a.cat : "altro";
    await db.query(
      `insert into aste (id_annuncio, categoria, tipologie_pvp, sigla_provincia, cod_comune, comune, prezzo_base, offerta_minima, stato,
         data_ora_vendita, tribunale, numero_lotto, creato_il)
       values ($1, $2, array[$3], $4, $5, $6, $7, $8, 'in_corso', $9::timestamp, $10, $11, now() - interval '10 days')
       on conflict do nothing`,
      [a.id, cat, a.tip ?? "Immobile", a.pr, cod, a.com ?? null, a.base ?? null, a.off ?? null, a.data ?? null, a.trib ? `Tribunale di ${a.trib}` : null, a.lotto ?? null]);
  }
  console.log(`Aste del sito caricate nel database di prova: ${aste.length}`);
}

// ───────────────────────── gettoni di accesso (JWT firmati HS256) ─────────────────────────
const b64 = (x: string | Buffer) => Buffer.from(x).toString("base64url");
function firma(dati: Record<string, unknown>): string {
  const corpo = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify(dati))}`;
  return `${corpo}.${createHmac("sha256", SEGRETO).update(corpo).digest("base64url")}`;
}
function leggi(gettone: string | undefined): { sub: string; role: string; exp: number } | null {
  const p = (gettone ?? "").split(".");
  if (p.length !== 3 || createHmac("sha256", SEGRETO).update(`${p[0]}.${p[1]}`).digest("base64url") !== p[2]) return null;
  const d = JSON.parse(Buffer.from(p[1], "base64url").toString());
  return d.exp > Date.now() / 1000 ? d : null;
}
/** Le "email" spedite dal server di prova: non parte nulla, il link si legge da /prova/email. */
const EMAIL: { a: string; utente: string; tipo: "signup" | "recovery"; codice: string; ritorno: string | null }[] = [];
function spedisci(u: Utente, tipo: "signup" | "recovery", ritorno: string | null) {
  const codice = randomUUID();
  EMAIL.push({ a: u.email, utente: u.id, tipo, codice, ritorno });
  console.log(`Email di prova a ${u.email} (${tipo}): http://localhost:${PORTA}/auth/v1/verify?token=${codice}`);
}
const rinnovi = new Map<string, string>(); // gettone di rinnovo → id utente
function sessione(u: Utente) {
  const scade = Math.floor(Date.now() / 1000) + 3600;
  const rinnovo = randomUUID();
  rinnovi.set(rinnovo, u.id);
  const user = { id: u.id, aud: "authenticated", role: "authenticated", email: u.email, app_metadata: {}, user_metadata: u.metadati ?? {},
    email_confirmed_at: u.confermata === false ? null : new Date().toISOString(),
    created_at: new Date().toISOString() };
  return { access_token: firma({ sub: u.id, role: "authenticated", aud: "authenticated", email: u.email, exp: scade }),
    token_type: "bearer", expires_in: 3600, expires_at: scade, refresh_token: rinnovo, user };
}

// ───────────────────────── imitazione dell'API dei dati (PostgREST) ─────────────────────────
class Errore extends Error {
  constructor(public stato: number, public codice: string, messaggio: string) { super(messaggio); }
}
const nome = (x: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(x)) throw new Errore(400, "PGRST100", `nome non valido: ${x}`);
  return `"${x}"`;
};
const OPERATORI: Record<string, string> = { eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=" };
const RISERVATI = new Set(["select", "order", "limit", "offset", "columns", "on_conflict"]);

/** I filtri dell'indirizzo (`colonna=eq.5`, `colonna=in.(1,2)`, `colonna=is.null`) → condizione SQL. */
function filtri(q: URLSearchParams, params: unknown[]): string {
  const cond: string[] = [];
  for (const [col, v] of q) {
    if (RISERVATI.has(col)) continue;
    if (col === "or") { // solo `or=(a.ilike.x*,b.ilike.*y*)`, quello che usano le pagine
      const parti = v.replace(/^\(|\)$/g, "").split(",").map((x) => {
        const [c, o, ...resto] = x.split(".");
        if (o !== "ilike") throw new Errore(400, "PGRST100", `filtro or non gestito dal server di prova: ${x}`);
        params.push(resto.join(".").replaceAll("*", "%"));
        return `${nome(c)} ilike $${params.length}`;
      });
      cond.push(`(${parti.join(" or ")})`);
      continue;
    }
    const punto = v.indexOf(".");
    const op = v.slice(0, punto), val = v.slice(punto + 1);
    if (op in OPERATORI) {
      params.push(val);
      // uguale / diverso: confronto sul testo; maggiore / minore: sul tipo della colonna
      cond.push(`${nome(col)}${op === "eq" || op === "neq" ? "::text" : ""} ${OPERATORI[op]} $${params.length}`);
    } else if (op === "ilike") {
      params.push(val.replaceAll("*", "%"));
      cond.push(`${nome(col)} ilike $${params.length}`);
    } else if (op === "in") {
      params.push(val.replace(/^\(|\)$/g, "").split(",").map((x) => x.replace(/^"|"$/g, "")));
      cond.push(`${nome(col)}::text = any($${params.length}::text[])`);
    } else if (op === "is" && ["null", "true", "false"].includes(val)) {
      cond.push(`${nome(col)} is ${val}`);
    } else throw new Errore(400, "PGRST100", `filtro non gestito dal server di prova: ${col}=${v}`);
  }
  return cond.length ? ` where ${cond.join(" and ")}` : "";
}

async function dati(metodo: string, risorsa: string, q: URLSearchParams, corpo: any, richiesta: IncomingMessage) {
  const funzione = risorsa.startsWith("rpc/");
  const params: unknown[] = [];
  let sql: string;
  const ritorna = String(richiesta.headers.prefer ?? "").includes("return=representation");
  const colonne = (q.get("select") ?? "*").split(",").map((c) => (c === "*" ? "*" : nome(c.trim()))).join(", ");

  if (funzione) {
    const f = risorsa.slice(4);
    const def = (await db.query<{ nomi: string[] | null; tipi: string[]; vuota: boolean }>(
      `select proargnames nomi, array(select format_type(t, null) from unnest(proargtypes) t) tipi, prorettype = 'void'::regtype vuota
       from pg_proc where proname = $1 and pronamespace = 'public'::regnamespace`, [f])).rows[0];
    if (!def) throw new Errore(404, "PGRST202", `funzione ${f} inesistente`);
    const arg = Object.keys(corpo ?? {}).map((k) => {
      const i = (def.nomi ?? []).indexOf(k);
      if (i < 0) throw new Errore(404, "PGRST202", `la funzione ${f} non ha il parametro ${k}`);
      const v = corpo[k];
      params.push(v === null ? null : Array.isArray(v) ? `{${v.join(",")}}` : typeof v === "object" ? JSON.stringify(v) : String(v));
      return `${nome(k)} => $${params.length}::${def.tipi[i]}`;
    });
    sql = def.vuota // le funzioni che non restituiscono nulla rispondono null, come su Supabase
      ? `select 'null' as j from (select ${nome(f)}(${arg.join(", ")})) x`
      : `select to_json(${nome(f)}(${arg.join(", ")}))::text as j`;
  } else if (metodo === "GET") {
    let coda = filtri(q, params);
    if (q.get("order")) {
      coda += " order by " + q.get("order")!.split(",").map((o) => {
        const [c, ...mod] = o.split(".");
        return `${nome(c)} ${mod.includes("desc") ? "desc" : "asc"} nulls ${mod.includes("nullsfirst") ? "first" : "last"}`;
      }).join(", ");
    }
    if (q.get("limit")) coda += ` limit ${Number(q.get("limit"))}`;
    sql = `select coalesce(json_agg(t), '[]')::text as j from (select ${colonne} from ${nome(risorsa)}${coda}) t`;
  } else {
    let scrittura: string;
    if (metodo === "POST") {
      if (Array.isArray(corpo)) throw new Errore(400, "PGRST100", "il server di prova inserisce una riga alla volta");
      const k = Object.keys(corpo).map(nome).join(", ");
      params.push(JSON.stringify(corpo));
      scrittura = `insert into ${nome(risorsa)} (${k}) select ${k} from jsonb_populate_record(null::${nome(risorsa)}, $1::jsonb)`;
    } else if (metodo === "PATCH") {
      params.push(JSON.stringify(corpo));
      const set = Object.keys(corpo).map((k) => `${nome(k)} = (select ${nome(k)} from jsonb_populate_record(null::${nome(risorsa)}, $1::jsonb))`);
      scrittura = `update ${nome(risorsa)} set ${set.join(", ")}${filtri(q, params)}`;
    } else if (metodo === "DELETE") {
      scrittura = `delete from ${nome(risorsa)}${filtri(q, params)}`;
    } else throw new Errore(405, "PGRST117", "metodo non gestito");
    sql = `with m as (${scrittura} returning *) select coalesce(json_agg(t), '[]')::text as j from (select ${colonne} from m) t`;
  }

  // chi sta chiamando: senza gettone valido è la chiave pubblica (anon)
  const chi = leggi(String(richiesta.headers.authorization ?? "").replace(/^Bearer /, ""));
  const claims = chi ? { role: "authenticated", sub: chi.sub } : { role: "anon" };
  let json = "null";
  await db.transaction(async (tx) => {
    await tx.exec(`set local role ${claims.role}`);
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
    json = (await tx.query<{ j: string }>(sql, params as any[])).rows[0].j ?? "null";
  });
  if (!funzione && metodo !== "GET" && !ritorna) return { stato: metodo === "POST" ? 201 : 204, json: "" };
  // .single() / .maybeSingle(): un oggetto invece di un elenco
  if (String(richiesta.headers.accept ?? "").includes("vnd.pgrst.object")) {
    const righe = JSON.parse(json) as unknown[];
    if (righe.length !== 1) throw new Errore(406, "PGRST116", `attesa una riga, trovate ${righe.length}`);
    json = JSON.stringify(righe[0]);
  }
  return { stato: metodo === "POST" && !funzione ? 201 : 200, json };
}

// ───────────────────────── server ─────────────────────────
const TIPI: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg" };

async function corpoJson(r: IncomingMessage): Promise<any> {
  const pezzi: Buffer[] = [];
  for await (const p of r) pezzi.push(p as Buffer);
  const t = Buffer.concat(pezzi).toString("utf8");
  return t ? JSON.parse(t) : null;
}
const rispondi = (res: ServerResponse, stato: number, corpo: unknown, tipo = "application/json") => {
  res.writeHead(stato, { "content-type": tipo, "cache-control": "no-store" });
  res.end(typeof corpo === "string" || Buffer.isBuffer(corpo) ? corpo : JSON.stringify(corpo));
};

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORTA}`);
  const p = url.pathname;
  try {
    // registrazione: l'utente nasce non confermato; il "link nell'email" si legge da /prova/email
    if (p === "/auth/v1/signup") {
      const c = await corpoJson(req);
      const email = String(c?.email ?? "").trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return rispondi(res, 422, { code: 422, error_code: "validation_failed", msg: "Unable to validate email address: invalid format" });
      if (String(c?.password ?? "").length < 8) return rispondi(res, 422, { code: 422, error_code: "weak_password", msg: "Password should be at least 8 characters." });
      let u = UTENTI.find((x) => x.email === email);
      if (!u) {
        u = { id: randomUUID(), email, password: c.password, ruolo: null, nome: null, confermata: false, metadati: c?.data ?? {} };
        UTENTI.push(u);
        await db.query("insert into auth.users (id, email) values ($1, $2)", [u.id, u.email]);
      }
      // come Supabase: se l'indirizzo esiste già non lo si rivela, la risposta è la stessa
      if (u.confermata === false) spedisci(u, "signup", url.searchParams.get("redirect_to"));
      return rispondi(res, 200, { ...sessione(u).user, id: u.confermata === false ? u.id : randomUUID(), email_confirmed_at: null });
    }
    if (p === "/auth/v1/recover") {
      const c = await corpoJson(req);
      const u = UTENTI.find((x) => x.email === String(c?.email ?? "").trim().toLowerCase());
      if (u) spedisci(u, "recovery", url.searchParams.get("redirect_to"));
      return rispondi(res, 200, {});
    }
    // il link dell'email: conferma l'indirizzo e riporta alla pagina con la sessione già aperta
    if (p === "/auth/v1/verify") {
      const m = EMAIL.find((x) => x.codice === url.searchParams.get("token"));
      const u = UTENTI.find((x) => x.id === m?.utente);
      if (!m || !u) return rispondi(res, 400, "link non valido o già usato", "text/plain");
      EMAIL.splice(EMAIL.indexOf(m), 1);
      if (u.confermata === false) {
        u.confermata = true;
        await db.query("update auth.users set email_confirmed_at = now() where id = $1", [u.id]);
      }
      const s = sessione(u);
      const dove = m.ritorno && m.ritorno.startsWith(`http://localhost:${PORTA}/`) ? m.ritorno : `http://localhost:${PORTA}/area/`;
      res.writeHead(303, { location: `${dove.split("#")[0]}#access_token=${s.access_token}&refresh_token=${s.refresh_token}&expires_in=3600&expires_at=${s.expires_at}&token_type=bearer&type=${m.tipo}` });
      return res.end();
    }
    if (p === "/prova/email") return rispondi(res, 200, EMAIL.map((m) => ({ a: m.a, tipo: m.tipo, link: `http://localhost:${PORTA}/auth/v1/verify?token=${m.codice}` })));
    // accesso
    if (p === "/auth/v1/token") {
      const c = await corpoJson(req);
      const u = url.searchParams.get("grant_type") === "refresh_token"
        ? UTENTI.find((x) => x.id === rinnovi.get(c?.refresh_token))
        : UTENTI.find((x) => x.email === String(c?.email).toLowerCase() && x.password === c?.password);
      if (!u) return rispondi(res, 400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" });
      if (u.confermata === false) return rispondi(res, 400, { code: 400, error_code: "email_not_confirmed", msg: "Email not confirmed" });
      return rispondi(res, 200, sessione(u));
    }
    if (p === "/auth/v1/user") {
      const chi = leggi(String(req.headers.authorization ?? "").replace(/^Bearer /, ""));
      const u = UTENTI.find((x) => x.id === chi?.sub);
      if (u && req.method === "PUT") { // cambio password (dopo il link di recupero)
        const c = await corpoJson(req);
        if (c?.password) {
          if (String(c.password).length < 8) return rispondi(res, 422, { code: 422, error_code: "weak_password", msg: "Password should be at least 8 characters." });
          u.password = c.password;
        }
      }
      return u ? rispondi(res, 200, sessione(u).user) : rispondi(res, 401, { code: 401, msg: "invalid JWT" });
    }
    if (p === "/auth/v1/logout") return rispondi(res, 204, "");
    // dati
    if (p.startsWith("/rest/v1/")) {
      const corpo = ["POST", "PATCH"].includes(req.method!) ? await corpoJson(req) : null;
      const r = await dati(req.method!, p.slice("/rest/v1/".length), url.searchParams, corpo, req);
      return rispondi(res, r.stato, r.json);
    }
    // impostazioni delle pagine: puntano a questo server
    if (p === "/gestione/config.js") {
      return rispondi(res, 200, `window.GESTIONE_CONFIG = { url: location.origin, chiave: ${JSON.stringify(CHIAVE_PUBBLICA)} };`, TIPI[".js"]);
    }
    // file del sito
    let file = normalize(join(SITO, decodeURIComponent(p)));
    if (!file.startsWith(SITO)) return rispondi(res, 403, "vietato", "text/plain");
    if (existsSync(file) && statSync(file).isDirectory()) {
      if (!p.endsWith("/")) { res.writeHead(302, { location: p + "/" }); return res.end(); }
      file = join(file, "index.html");
    }
    if (!existsSync(file)) return rispondi(res, 404, "non trovato", "text/plain");
    return rispondi(res, 200, readFileSync(file), TIPI[extname(file)] ?? "application/octet-stream");
  } catch (e: any) {
    if (e instanceof Errore) return rispondi(res, e.stato, { code: e.codice, message: e.message, details: null, hint: null });
    // errore del database, nella forma di PostgREST (42501 = permesso negato o regola RLS)
    const codice = e?.code ?? "XX000";
    const stato = codice === "42501" ? 403 : codice?.startsWith?.("23") ? 409 : codice?.startsWith?.("P0") || codice?.startsWith?.("22") ? 400 : 500;
    if (stato === 500) console.error(e);
    return rispondi(res, stato, { code: codice, message: e?.message ?? String(e), details: e?.detail ?? null, hint: null });
  }
}).listen(PORTA, () => {
  console.log(`Gestione di prova: http://localhost:${PORTA}/gestione/ · area clienti: http://localhost:${PORTA}/area/`);
  console.log(`Utenti di prova (solo qui): vedi UTENTI in scripts/gestione-locale.ts`);
});
