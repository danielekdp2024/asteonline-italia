/**
 * Database di PROVA riempito dai file pubblici del sito (proposta del 22/12/2026, ok di Daniele il 28/12/2026):
 * src/sito/riempi-prova.ts, scripts/riempi-prova.ts e il passo del workflow «Sito di prova».
 */
import { PGlite } from "@electric-sql/pglite";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { AmbienteSbagliato, controllaDatabase, type Query } from "../src/ambiente-db.js";
import { ASTA_IN_VENDITA } from "../src/db/repo.js";
import { nomeTipologia } from "../src/sito/dati.js";
import {
  delLazio, FONTE_PUBBLICA, ribasso, riempi, riepilogo, rigaAsta, rigaCaratteristiche, scegliSchede, SEGNO, TABELLE_DEI_CLIENTI,
  tipologiePvp, type AstaIndice, type QueryP, type SchedaPubblica,
} from "../src/sito/riempi-prova.js";
import { SUPABASE_FINTO } from "./supabase-finto.js";

const MIGRAZIONI = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();
const query = (db: PGlite): Query => async (sql) => ((await db.exec(sql)).at(-1)?.rows ?? []) as Record<string, unknown>[];
const queryP = (db: PGlite): QueryP => async (sql, p) => (await db.query(sql, (p ?? []) as any[])).rows as Record<string, unknown>[];
const uno = async (db: PGlite, sql: string) => Number((await db.query<{ n: number }>(sql)).rows[0].n);

/** Un database come quello che prepara il workflow: `prova` = dichiarato «prova» prima delle migrazioni. */
async function database(prova: boolean): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(SUPABASE_FINTO);
  if (prova) await controllaDatabase(query(db), "prova", true);
  for (const f of MIGRAZIONI) await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
  return db;
}

/** Un indice pubblico finto: 160 aste del Lazio in vendita tra un anno, 20 di altre regioni. Con `occ` e `ab`, come oggi. */
const TRA_UN_ANNO = new Date().getFullYear() + 1;
const PROVINCE = [["RM", "Roma"], ["VT", "Viterbo"], ["FR", "Frosinone"], ["LT", "Latina"], ["RI", "Rieti"]];
const CATEGORIE = ["residenziale", "residenziale", "residenziale", "box", "commerciale", "terreni", "industriale", "altro"];
const TIPI: Record<string, string> = { residenziale: "Appartamento", box: "Box", commerciale: "Negozio", terreni: "Terreno", industriale: "Capannone", altro: "Immobile" };
function asta(i: number, altro: Partial<AstaIndice> = {}): AstaIndice {
  const [pr, prov] = PROVINCE[i % 5];
  const cat = CATEGORIE[i % 8];
  const base = 40_000 + i * 1000;
  const conPerizia = i % 3 !== 0;
  return {
    id: 4_600_000 + i, tip: i % 16 === 0 ? "Villetta a schiera" : TIPI[cat], cat, com: prov, pr, prov, reg: "Lazio", trib: prov,
    ind: `Via di Prova ${i}`, term: `${TRA_UN_ANNO}-03-${String(1 + (i % 27)).padStart(2, "0")}T12:00`, rge: `${100 + i}/2024`,
    lotto: i % 7 === 0 ? "2" : "LOTTO UNICO", off: base * 0.75, base, data: `${TRA_UN_ANNO}-03-${String(2 + (i % 27)).padStart(2, "0")}T10:00`,
    foto: 3, occ: i % 2 ? "occupato" : "libero", ab: i % 2 === 0, mq: conPerizia ? 60 + i : null, cam: conPerizia ? 2 : null,
    bagni: conPerizia ? 1 : null, kw: [], stima: conPerizia ? Math.round((base * 0.75) / (1 - (0.1 + (i % 9) * 0.08))) : null, fl: null,
    pub: "2026-11-20", ...altro,
  };
}
const INDICE: AstaIndice[] = [
  ...Array.from({ length: 160 }, (_, i) => asta(i)),
  ...Array.from({ length: 20 }, (_, i) => asta(500 + i, { reg: "Toscana", pr: "GR", prov: "Grosseto", com: "Grosseto" })),
];
const scheda = (a: AstaIndice): SchedaPubblica => ({
  ...a, descr: "Appartamento al piano secondo con cantina", rialzo: 1000, mod: "Telematica asincrona", tipoVendita: "Senza Incanto",
  termine: a.term, vani: 5.5, loc: 4, mqTipo: "commerciale", piano: "2", asc: true, pert: ["cantina", "balcone"], stato: "buono", anno: 1975,
  ape: "F", unita: 1, risc: "autonomo", pianiEd: 4, descrAi: "Appartamento luminoso al secondo piano.", perizia: "2026-11-25", perEst: false,
  noPer: false, pvp: `https://pvp.giustizia.it/pvp/it/detail_annuncio.page?idAnnuncio=${a.id}`, geo: [41.9, 12.5], agg: "2026-12-27T04:32:47.587Z",
});

describe("quali aste e quali schede", () => {
  it("solo il Lazio e le sue cinque province", () => {
    expect(delLazio(INDICE)).toHaveLength(160);
    expect(delLazio([asta(1, { reg: "Lazio", pr: "GR" }), asta(2, { reg: null }), asta(3)])).toHaveLength(1);
  });
  it("50 schede, sempre le stesse: i 12 maggiori ribassi di Roma e di Viterbo, poi gli altri casi", () => {
    const scelte = scegliSchede(INDICE);
    expect(scelte).toHaveLength(50);
    expect(new Set(scelte).size).toBe(50);
    expect(scegliSchede([...INDICE].reverse())).toEqual(scelte);
    const per = new Map(INDICE.map((a) => [a.id, a]));
    for (const [blocco, pr] of [[scelte.slice(0, 12), "RM"], [scelte.slice(12, 24), "VT"]] as const) {
      const r = blocco.map((id) => per.get(id)!);
      expect(r.every((a) => a.pr === pr && ribasso(a)! <= 0.6 && a.lotto === "LOTTO UNICO")).toBe(true);
      expect(r.map((a) => ribasso(a)!)).toEqual([...r.map((a) => ribasso(a)!)].sort((x, y) => y - x)); // dal ribasso più alto
    }
    const resto = scelte.slice(24).map((id) => per.get(id)!);
    expect(resto.some((a) => ribasso(a)! > 0.6)).toBe(true);
    expect(resto.some((a) => a.lotto !== "LOTTO UNICO")).toBe(true);
    for (const cat of ["box", "commerciale", "terreni", "industriale", "altro"]) expect([cat, resto.some((a) => a.cat === cat)]).toEqual([cat, true]);
    for (const pr of ["RI", "LT", "FR"]) expect([pr, resto.some((a) => a.pr === pr)]).toEqual([pr, true]);
    expect(scelte.every((id) => per.get(id)!.reg === "Lazio")).toBe(true);
    expect(scegliSchede(INDICE.slice(0, 20))).toHaveLength(20); // indice piccolo: tutte, senza doppioni
  });
  it("il nome della tipologia torna uguale: dal PVP quando basta, altrimenti dalla lettura", () => {
    for (const [tip, cat] of [["Appartamento", "residenziale"], ["Box", "box"], ["Terreno", "terreni"], ["Negozio", "commerciale"], ["Capannone", "industriale"]])
      expect([tip, nomeTipologia(tipologiePvp(tip, cat), cat)]).toEqual([tip, tip]);
    expect(tipologiePvp("Villetta a schiera", "residenziale")).toEqual([]);
    expect(rigaCaratteristiche(asta(16))!.tipologia).toBe("villetta a schiera"); // l'esportazione rimette la maiuscola
    expect(rigaCaratteristiche(asta(3))).toBeNull(); // nessun dato della perizia e nome già ricavabile dal PVP
  });
  it("le righe non portano mai occupazione né difformità, anche se i file pubblici di oggi le riportano", () => {
    const a = asta(1), s = scheda(a);
    expect(a.occ).toBe("occupato");
    const testo = JSON.stringify([rigaAsta(a, s), rigaCaratteristiche(a, s)]);
    expect(testo).not.toMatch(/occupa|abusi|"occ"|"ab"|libero/i);
    expect(rigaAsta(a, s)).toMatchObject({ id_annuncio: a.id, tribunale: "Tribunale di Viterbo", procedura: "101", anno_procedura: 2024, lat: 41.9, lon: 12.5 });
  });
});

describe("scrittura nel database", () => {
  let db: PGlite;
  const scelte = scegliSchede(INDICE);
  const schede = INDICE.filter((a) => scelte.includes(a.id)).map(scheda);
  beforeAll(async () => { db = await database(true); }, 120_000);

  it("un database che dichiara «produzione» non viene toccato, nemmeno saltando il controllo", async () => {
    const vero = await database(false);
    expect((await vero.query("select ambiente_nome() n")).rows).toEqual([{ n: "produzione" }]);
    await expect(riempi(queryP(vero), INDICE, schede)).rejects.toThrow(AmbienteSbagliato);
    await expect(riempi(queryP(vero), INDICE, schede)).rejects.toThrow(/dichiara «produzione»[\s\S]*Non è stato scritto nulla/);
    for (const t of ["aste", "caratteristiche", "regioni", "province"]) expect([t, await uno(vero, `select count(*) n from ${t}`)]).toEqual([t, 0]);
    // la condizione sta dentro ogni istruzione: con il database che dice «prova» solo per finta, alla prima scrittura si ferma
    const finto: QueryP = async (sql, p) => (/from ambiente$/.test(sql.trim()) ? [{ nome: "prova" }] : queryP(vero)(sql, p));
    await expect(riempi(finto, INDICE, schede)).rejects.toThrow(/Scritte 0 aste su 160/);
    expect(await uno(vero, "select count(*) n from aste")).toBe(0);
  }, 120_000);

  it("database vuoto, senza tabelle: stop", async () => {
    const vuoto = new PGlite();
    await expect(riempi(queryP(vuoto), INDICE, schede)).rejects.toThrow(/è vuoto/);
  }, 120_000);

  it("indice che non sembra quello giusto: stop senza scrivere", async () => {
    await expect(riempi(queryP(db), INDICE.slice(0, 40), [])).rejects.toThrow(/solo 40 aste del Lazio/);
    expect(await uno(db, "select count(*) n from aste")).toBe(0);
  }, 120_000);

  it("scrive il Lazio dell'indice, le letture e le 50 schede; niente altro", async () => {
    const esito = await db.transaction((tx) => riempi(async (sql, p) => (await tx.query(sql, (p ?? []) as any[])).rows as Record<string, unknown>[], INDICE, schede));
    expect(esito).toMatchObject({ aste: 160, schede: 50 });
    expect(esito.righe).toMatchObject({ aste: 160, regioni: 1, province: 5, richieste_annuncio: 0, crediti: 0, pagamenti: 0, contatti_liste: 0, allegati: 0, immagini: 0 });
    expect(riepilogo(esito)).toMatch(/160 aste del Lazio[\s\S]*richieste_annuncio 0/);
    for (const t of TABELLE_DEI_CLIENTI) expect([t, esito.righe[t]]).toEqual([t, 0]);
    expect(await uno(db, "select count(*) n from aste where regione <> 'Lazio' or raw_elenco->>'fonte' is distinct from '" + SEGNO + "'")).toBe(0);
    expect(await uno(db, "select count(*) n from aste where stato_occupazione is not null")).toBe(0);
    expect(await uno(db, "select count(*) n from caratteristiche where stato_occupazione is not null or abusi is not null or costo_regolarizzazione is not null")).toBe(0);
    expect(await uno(db, "select count(*) n from caratteristiche")).toBe(esito.caratteristiche);
    expect(esito.caratteristiche).toBeGreaterThan(100);
    // le 50 con la scheda hanno descrizione, coordinate e i dati della lettura
    expect(await uno(db, "select count(*) n from aste a join caratteristiche c using (id_annuncio) where a.descrizione is not null and a.lat is not null and c.piano = '2' and c.descrizione is not null")).toBe(50);
    // l'esportazione del sito le vede tutte: stessa condizione di src/sito/esporta.ts
    expect(await uno(db, `select count(*) n from aste a where ${ASTA_IN_VENDITA} and a.dettaglio_completo and a.data_ora_vendita >= (now() at time zone 'Europe/Rome')`)).toBe(160);
    expect((await db.query("select link_pvp from aste limit 1")).rows[0]).toMatchObject({ link_pvp: expect.stringContaining("pvp.giustizia.it") });
  }, 120_000);

  it("si può rilanciare: le righe si aggiornano senza doppioni e i dati della scheda non si perdono", async () => {
    const cambiato = INDICE.map((a) => (a.id === scelte[0] ? { ...a, base: 99_000, off: 74_250 } : a));
    const esito = await riempi(queryP(db), cambiato, []); // stavolta nessuna scheda
    expect(esito).toMatchObject({ aste: 160, schede: 0 });
    expect(await uno(db, "select count(*) n from aste")).toBe(160);
    expect(await uno(db, `select prezzo_base n from aste where id_annuncio = ${scelte[0]}`)).toBe(99_000);
    expect(await uno(db, "select count(*) n from aste a join caratteristiche c using (id_annuncio) where a.descrizione is not null and c.piano = '2'")).toBe(50);
  }, 120_000);

  it("le righe scritte da altri (richieste, crediti) restano: si contano prima e dopo", async () => {
    await db.exec("insert into crediti (email, origine, schede) values ('prova@esempio.it', 'gratuite', 2)");
    const esito = await riempi(queryP(db), INDICE, schede);
    expect(esito.righe.crediti).toBe(1);
  }, 120_000);
});

describe("comando e workflow", () => {
  it("la fonte è il sito pubblico, e nel programma non c'è nessun indirizzo di database", () => {
    expect(FONTE_PUBBLICA).toBe("https://www.asteonlineitalia.it/dati");
    for (const f of ["src/sito/riempi-prova.ts", "scripts/riempi-prova.ts"]) {
      const t = readFileSync(f, "utf8");
      expect([f, /supabase\.co|postgres(ql)?:\/\/|dotenv/.test(t)]).toEqual([f, false]); // DATABASE_URL solo dall'ambiente, mai dal file .env
    }
  });
  it("fuori dall'ambiente «prova» il comando si ferma prima di scaricare o scrivere qualcosa", () => {
    for (const AMBIENTE of ["produzione", ""]) {
      const r = spawnSync("npx", ["tsx", "scripts/riempi-prova.ts"], { env: { ...process.env, AMBIENTE, DATABASE_URL: "postgres://nessuno@127.0.0.1:9/nessuno" }, encoding: "utf8" });
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/solo nell'ambiente «prova»\. Non è stato scritto nulla/);
    }
    const senza = spawnSync("npx", ["tsx", "scripts/riempi-prova.ts"], { env: { ...process.env, AMBIENTE: "prova", DATABASE_URL: "" }, encoding: "utf8" });
    expect([senza.status, /Manca DATABASE_URL/.test(senza.stderr)]).toEqual([1, true]);
  }, 60_000);
  it("il workflow riempie il database dopo le migrazioni e prima di esportare i dati, a ogni aggiornamento del ramo", () => {
    const y = readFileSync(".github/workflows/prova.yml", "utf8");
    const [controllo, migra, riempie, esporta] = ["npm run db:ambiente -- prova --prepara", "npm run db:migra", "npm run prova:riempi", "npm run sito:esporta"].map((t) => y.indexOf(t));
    expect([controllo > 0, controllo < migra, migra < riempie, riempie < esporta]).toEqual([true, true, true, true]);
    expect(y.replace(/#.*$/gm, "")).not.toMatch(/inputs\.|if:/); // nessun passo facoltativo: parte tutto all'aggiornamento del ramo «prova»
    expect(JSON.parse(readFileSync("package.json", "utf8")).scripts["prova:riempi"]).toBe("tsx scripts/riempi-prova.ts");
  });
});

const HA_PHP = spawnSync("php", ["-v"]).status === 0;
describe("i due modelli di impostazioni PHP del sito di prova", () => {
  const cartella = "docs/sito-di-prova";
  const modelli = ["impostazioni-coda.modello.php", "impostazioni-consulenza.modello.php"];
  it("dichiarano «prova» e hanno solo segnaposto: nessun valore vero, nessun indirizzo del sito vero", () => {
    for (const f of modelli) {
      const t = readFileSync(`${cartella}/${f}`, "utf8");
      expect([f, /'ambiente' => 'prova'/.test(t)]).toEqual([f, true]);
      expect([f, /eyJ[A-Za-z0-9_-]{10,}|[a-z0-9]{15,}\.supabase\.co|asteonlineitalia|sk_(live|test)_|@gmail\.|@casaenza\./.test(t)]).toEqual([f, false]);
      expect(t.match(/'<<[^>]+>>'/g)?.length).toBeGreaterThanOrEqual(2);
    }
  });
  it("stanno fuori dalla cartella del sito: nessun caricamento li porta online", () => {
    expect(readdirSync("sito").filter((f) => /modello|prova/.test(f))).toEqual([]);
    expect(readFileSync(`${cartella}/README.md`, "utf8")).toMatch(/solo sul server di prova/);
  });
  it.skipIf(!HA_PHP)("sono PHP valido, con le chiavi che i moduli leggono", () => {
    const chiavi = (f: string) => spawnSync("php", ["-r", `echo implode(',', array_keys(require '${cartella}/${f}'));`], { encoding: "utf8" }).stdout;
    expect(chiavi(modelli[0])).toBe("ambiente,supabase_url,anon_key,sale_ip");
    expect(chiavi(modelli[1])).toBe("ambiente,destinatario,mittente,modo");
  });
});
