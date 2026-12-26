/**
 * «Ho visto un annuncio» e aste a cui non si può più partecipare (Daniele, 26/12/2026, migrazione 0034).
 * Passato il termine delle offerte: niente richiesta di Scheda Analisi; la pagina mostra lo stesso avviso della pagina
 * dell'asta, con le aste simili. Il controllo è lato server (database e analizza.php) e nel servizio (asteonline-abbinamento);
 * la pagina si limita a mostrare l'avviso. Per il termine non credibile vale la data della vendita.
 *   1. database: Postgres reale (PGlite) con tutte le migrazioni, chiamate come dal sito (ruolo anon);
 *   2. analizza.php: server PHP vero e Supabase finto (si salta se PHP non c'è);
 *   3. pagine: analisi.html e app.js.
 */
import { PGlite } from "@electric-sql/pglite";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ASTA_SCADUTA } from "../src/db/repo.js";
import { SUPABASE_FINTO, comeUtente } from "./supabase-finto.js";

// ───────────── 1. database ─────────────
let db: PGlite;
const q = async <T = any>(sql: string, params?: unknown[]) => (await db.query<T>(sql, params as any[])).rows as T[];
async function dalSito<T = any>(sql: string, params: unknown[]): Promise<T> {
  await db.exec("begin;" + comeUtente("anon"));
  try {
    await db.query("select set_config('request.headers', '{}', true)");
    const r = (await db.query<{ r: T }>(sql, params as any[])).rows[0].r;
    await db.exec("commit;");
    return r;
  } catch (e) {
    await db.exec("rollback;");
    throw e;
  }
}
const scaduta = (id: number | null) => dalSito<{ ok: boolean; scaduta: boolean }>("select asta_scaduta($1) as r", [id]);
const chiusa = (codice: string | null) => dalSito<{ ok: boolean; asta?: number }>("select richiesta_asta_chiusa($1) as r", [codice]);

// vendita tra `vendita` giorni, termine tra `termine` giorni (null = manca), annuncio pubblicato `pubblicata` giorni fa
const ASTE: [number, number, number | null, number | null][] = [
  [1, 30, 29, 60],     // aperta: termine e vendita futuri
  [2, 30, -1, 60],     // termine passato ieri, vendita futura: scaduta
  [3, 30, null, 60],   // termine mancante: vale la vendita (futura)
  [4, 30, -300, 60],   // termine precedente alla pubblicazione (errore alla fonte): non conta, vale la vendita
  [5, -1, null, 60],   // vendita passata
  [6, 30, -1, null],   // pubblicazione sconosciuta: il termine vale
  [7, 30, 40, 60],     // termine dopo la vendita: vale la vendita
];

describe("database: asta_scaduta e richiesta_asta_chiusa", () => {
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(SUPABASE_FINTO);
    for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
      await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
    }
    for (const [id, vendita, termine, pubblicata] of ASTE) {
      await db.query(
        `insert into aste (id_annuncio, categoria, stato, dettaglio_completo, data_ora_vendita, termine_offerte, data_pubblicazione)
         values ($1, 'residenziale', 'in_corso', true, (now() at time zone 'Europe/Rome') + make_interval(days => $2),
                 (now() at time zone 'Europe/Rome') + make_interval(days => $3),
                 ((now() at time zone 'Europe/Rome') - make_interval(days => $4))::date)`,
        [id, vendita, termine, pubblicata],
      );
    }
  }, 60000);

  it("scaduta quando il termine è passato; se manca o non è credibile vale la vendita", async () => {
    const esiti: Record<number, boolean> = {};
    for (const [id] of ASTE) esiti[id] = (await scaduta(id)).scaduta;
    expect(esiti).toEqual({ 1: false, 2: true, 3: false, 4: false, 5: true, 6: true, 7: false });
  });
  it("è la stessa condizione dell'esportazione del sito (ASTA_SCADUTA)", async () => {
    const r = await q<{ id: string; a: boolean; b: boolean }>(
      `select a.id_annuncio id, ${ASTA_SCADUTA} a, (asta_scaduta(a.id_annuncio) ->> 'scaduta')::boolean b from aste a order by 1`);
    expect(r.length).toBe(ASTE.length);
    for (const x of r) expect([x.id, x.b]).toEqual([x.id, x.a]);
  });
  it("un'asta che non esiste, o senza numero, non è «scaduta»: la rifiuta richiesta_crea_asta come prima", async () => {
    expect(await scaduta(999)).toEqual({ ok: true, scaduta: false });
    expect(await scaduta(null)).toEqual({ ok: true, scaduta: false });
    expect(await dalSito("select richiesta_crea_asta($1, $2, false, $3) as r", [999, "a@esempio.it", "a".repeat(64)])).toEqual({ ok: false, errore: "asta_non_disponibile" });
  });
  it("richiesta_asta_chiusa: il solo numero dell'asta, e solo per la richiesta chiusa perché l'asta non è più partecipabile", async () => {
    const crea = async (stato: string, esito: unknown) =>
      (await q<{ codice: string }>(
        `insert into richieste_annuncio (link, email, consenso_il, stato, esito) values ('https://www.immobiliare.it/annunci/1/', 'cliente@esempio.it', now(), $1, $2) returning codice`,
        [stato, esito === null ? null : JSON.stringify(esito)]))[0].codice;
    const scritta = await crea("non_trovata", { fase: "asta_non_identificata", causa: "conclusa", asta_chiusa: { id: "4636848", fine: "2026-12-18T12:00" }, annuncio: { comune: "Fermo" } });
    expect(await chiusa(scritta)).toEqual({ ok: true, asta: 4636848 });                   // niente altro dell'esito
    expect(await chiusa(await crea("non_trovata", { causa: "non_trovata" }))).toEqual({ ok: true });
    expect(await chiusa(await crea("non_trovata", null))).toEqual({ ok: true });
    // solo richieste chiuse come «non trovata»: mai mentre è in lavorazione o a Scheda consegnata
    expect(await chiusa(await crea("in_ricerca_perizia", { asta_chiusa: { id: "4636848" } }))).toEqual({ ok: true });
    expect(await chiusa(await crea("pronta", { asta_chiusa: { id: "4636848" } }))).toEqual({ ok: true });
    // numero scritto male nell'esito: non esce
    for (const id of ["abc", "0", "12345678901", "1; drop table aste", ""]) {
      expect(await chiusa(await crea("non_trovata", { asta_chiusa: { id } }))).toEqual({ ok: true });
    }
    expect(await chiusa("0".repeat(32))).toEqual({ ok: true });
    expect(await chiusa(null)).toEqual({ ok: true });
  });
  it("le due funzioni sono le sole cose nuove aperte al sito: le tabelle restano chiuse", async () => {
    await expect(dalSito("select count(*) as r from aste", [])).rejects.toThrow();
    await expect(dalSito("select count(*) as r from richieste_annuncio", [])).rejects.toThrow();
  });
  it("la migrazione non ridefinisce le funzioni delle richieste (le toccano altre PR aperte)", () => {
    const sql = readFileSync("supabase/migrations/0034_asta_chiusa.sql", "utf8");
    expect(sql.match(/create or replace function (\w+)/g)).toEqual(["create or replace function asta_scaduta", "create or replace function richiesta_asta_chiusa"]);
    expect(sql).not.toMatch(/\b(insert|update|delete|alter|drop)\b/i);
  });
});

// ───────────── 2. analizza.php ─────────────
const HA_PHP = spawnSync("php", ["-v"]).status === 0;
let php: ChildProcess, finto: Server, porta = 0;
const chiamate: { url: string; corpo: any }[] = [];
// risposta del Supabase finto per funzione: [stato HTTP, corpo]
let risposte: Record<string, [number, unknown]> = {};

describe.skipIf(!HA_PHP)("analizza.php: niente richiesta per un'asta a cui non si può più partecipare", () => {
  beforeAll(async () => {
    finto = createServer((req, res) => {
      let b = "";
      req.on("data", (c) => (b += c));
      req.on("end", () => {
        const funzione = String(req.url).split("/").pop()!;
        chiamate.push({ url: funzione, corpo: b ? JSON.parse(b) : null });
        const [http, corpo] = risposte[funzione] ?? [200, { ok: true, codice: "a".repeat(32), posizione: 1 }];
        res.statusCode = http;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(corpo));
      });
    });
    await new Promise<void>((ok) => finto.listen(0, "127.0.0.1", () => ok()));
    const d = mkdtempSync(join(tmpdir(), "scaduta-"));
    const imp = join(d, "impostazioni-coda.php");
    writeFileSync(imp, `<?php return ['supabase_url' => 'http://127.0.0.1:${(finto.address() as any).port}', 'anon_key' => 'chiave-anon', 'cartella_limiti' => '${d}'];`);
    porta = 20000 + Math.floor(Math.random() * 20000);
    php = spawn("php", ["-S", `127.0.0.1:${porta}`, "-t", "sito"], { env: { ...process.env, ANALISI_IMPOSTAZIONI: imp }, stdio: "ignore" });
    for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${porta}/libro.html`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  }, 20000);
  afterAll(() => { php?.kill(); finto?.close(); });

  const invia = async (campi: Record<string, string>, r: Record<string, [number, unknown]> = {}) => {
    chiamate.length = 0; risposte = r;
    const x = await fetch(`http://127.0.0.1:${porta}/analizza.php`, { method: "POST", body: new URLSearchParams({ secondi: "9", sito_web: "", email: "mario@esempio.it", consenso_scheda: "1", contatto: "0", ...campi }) });
    return { http: x.status, j: await x.json() };
  };
  const stato = async (r: Record<string, [number, unknown]>) => {
    chiamate.length = 0; risposte = r;
    const x = await fetch(`http://127.0.0.1:${porta}/analizza.php?codice=${"b".repeat(32)}`);
    return { http: x.status, j: await x.json() };
  };

  it("numero di un'asta scaduta: 409, il numero per l'avviso, e la richiesta NON si crea", async () => {
    const r = await invia({ asta: "4636848" }, { asta_scaduta: [200, { ok: true, scaduta: true }] });
    expect(r).toEqual({ http: 409, j: { ok: false, errore: "Asta non più disponibile.", asta_chiusa: 4636848 } });
    expect(chiamate).toEqual([{ url: "asta_scaduta", corpo: { p_id_pvp: 4636848 } }]);
  });
  it("numero di un'asta ancora aperta: la richiesta parte come prima", async () => {
    const r = await invia({ asta: "4656821" }, { asta_scaduta: [200, { ok: true, scaduta: false }] });
    expect(r.http).toBe(200);
    expect(r.j).toMatchObject({ ok: true, codice: "a".repeat(32) });
    expect(chiamate.map((c) => c.url)).toEqual(["asta_scaduta", "richiesta_crea_asta"]);
  });
  it("se il controllo non risponde (migrazione non ancora applicata) la richiesta parte: ricontrolla il servizio", async () => {
    const r = await invia({ asta: "4656821" }, { asta_scaduta: [404, { message: "funzione non trovata" }] });
    expect(r.http).toBe(200);
    expect(chiamate.map((c) => c.url)).toEqual(["asta_scaduta", "richiesta_crea_asta"]);
  });
  it("da un annuncio l'asta non si conosce ancora: nessun controllo qui, lo fa il servizio", async () => {
    const r = await invia({ link: "https://www.immobiliare.it/annunci/123456/" });
    expect(r.http).toBe(200);
    expect(chiamate.map((c) => c.url)).toEqual(["richiesta_crea"]);
  });
  it("stato «non trovata» con asta riconosciuta e scaduta: alla pagina arriva il solo numero dell'asta", async () => {
    const r = await stato({
      richiesta_stato: [200, { ok: true, stato: "non_trovata", asta_trovata: false, minuti: 1, esito: { segreto: 1 } }],
      richiesta_asta_chiusa: [200, { ok: true, asta: 4636848, altro: "non deve passare" }],
    });
    expect(r).toEqual({ http: 200, j: { ok: true, stato: "non_trovata", asta_trovata: false, minuti: 1, asta_chiusa: 4636848 } });
    expect(chiamate).toEqual([{ url: "richiesta_stato", corpo: { p_codice: "b".repeat(32) } }, { url: "richiesta_asta_chiusa", corpo: { p_codice: "b".repeat(32) } }]);
  });
  it("stato «non trovata» senza asta scaduta, o con la funzione che non risponde: resta il messaggio unico", async () => {
    for (const risposta of [[200, { ok: true }], [404, { message: "funzione non trovata" }], [200, { ok: true, asta: "4636848" }], [200, { ok: true, asta: -5 }]] as [number, unknown][]) {
      const r = await stato({ richiesta_stato: [200, { ok: true, stato: "non_trovata", asta_trovata: false }], richiesta_asta_chiusa: risposta });
      expect(r).toEqual({ http: 200, j: { ok: true, stato: "non_trovata", asta_trovata: false } });
    }
  });
  it("negli altri stati non si chiede nulla in più, e un asta_chiusa arrivato dallo stato non passa", async () => {
    for (const s of ["in_coda", "in_ricerca_perizia", "pronta", "errore"]) {
      const r = await stato({ richiesta_stato: [200, { ok: true, stato: s, asta_chiusa: 4636848 }] });
      expect(r.j).toEqual({ ok: true, stato: s });
      expect(chiamate.map((c) => c.url)).toEqual(["richiesta_stato"]);
    }
  });
});

// ───────────── 3. pagine ─────────────
describe("pagine: lo stesso avviso della pagina dell'asta, con le aste simili", () => {
  const analisi = readFileSync("sito/analisi.html", "utf8");
  const app = readFileSync("sito/app.js", "utf8");
  it("analisi.html: richiesta chiusa per asta scaduta → pagina dell'asta (avviso «Asta non più disponibile» e simili)", () => {
    expect(analisi).toContain("if (x.stato === 'non_trovata') { chiudi(); if (x.asta_chiusa) astaChiusa(x.asta_chiusa); else nonTrovata(); return; }");
    expect(analisi).toContain("if (!x.ok && x.asta_chiusa) { astaChiusa(x.asta_chiusa); return; }");
    const f = analisi.slice(analisi.indexOf("function astaChiusa(id){"), analisi.indexOf("function nuovo(){"));
    expect(f).toContain("location.href = 'index.html#asta/' + id;");
    expect(f).toContain("sessionStorage.setItem('aoi-non-scalata', String(id))");
    // il numero arriva dal server, ma nell'indirizzo entra solo se è un numero
    expect(f).toContain("if (!/^[1-9][0-9]{0,8}$/.test(String(id))) { nonTrovata(); return; }");
  });
  it("la funzione della pagina: numero valido → pagina dell'asta; qualunque altra cosa → messaggio unico", () => {
    const corpo = analisi.slice(analisi.indexOf("function astaChiusa(id){"), analisi.indexOf("function nuovo(){"));
    const prova = (id: unknown) => {
      const visto: Record<string, unknown> = {};
      const location = { href: "" }, sessionStorage = { setItem: (k: string, v: string) => { visto[k] = v; } };
      new Function("location", "sessionStorage", "nonTrovata", `${corpo}; astaChiusa(${JSON.stringify(id)});`)(location, sessionStorage, () => { visto.generico = true; });
      return { vai: location.href, ...visto };
    };
    expect(prova(4636848)).toEqual({ vai: "index.html#asta/4636848", "aoi-non-scalata": "4636848" });
    for (const id of ["4636848/../x", "javascript:alert(1)", 0, -1, "", null, "12345678901"]) expect(prova(id)).toEqual({ vai: "", generico: true });
  });
  it("app.js: nell'avviso dell'asta chiusa, a chi arriva da lì, «La Scheda Analisi non ti è stata scalata.»", () => {
    const f = app.slice(app.indexOf("function disegnaChiusa(id, a, d){"), app.indexOf("function disegnaScheda(a, d){"));
    expect(f).toContain("nonScalata = sessionStorage.getItem('aoi-non-scalata') === String(id);");
    expect(f).toContain("(nonScalata ? '<p><strong>La Scheda Analisi non ti è stata scalata.</strong></p>' : '') +");
    // l'avviso resta quello della PR #132: testo, pulsanti e aste simili
    expect(f).toContain("esc(testoChiusa(a))");
    expect(f).toContain("'<h2>Aste simili ancora aperte</h2><div class=\"carte\">' + simili.map(card).join('') + '</div>'");
  });
});
