/**
 * Codici omaggio (migrazione 0025, Daniele 17/12/2026): tetto totale letto da sito_limiti, un solo uso per indirizzo,
 * risposta neutra quando il tetto è raggiunto; nessun nome di codice nei file pubblicati sul sito.
 * Postgres reale (PGlite) con tutte le migrazioni; «dalSito» imita la chiamata dell'API pubblica (ruolo anon).
 */
import { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SUPABASE_FINTO, comeUtente } from "./supabase-finto.js";

let db: PGlite;
const q = async <T = any>(sql: string, params?: unknown[]) => (await db.query<T>(sql, params as any[])).rows as T[];
const ip = (n: number | string) => createHash("sha256").update(`ip-${n}`).digest("hex");
const FATTURA = { tipo: "privato", nome: "Prova", cognome: "Prova", codice_fiscale: "RSSMRA80A01H501U",
                  indirizzo: "Via Roma 1", cap: "00100", comune: "Roma", provincia: "RM", nazione: "IT" };

async function dalSito<T = any>(sql: string, params: unknown[]): Promise<T> {
  await db.exec("begin;" + comeUtente("anon"));
  try {
    const r = (await db.query<{ r: T }>(sql, params as any[])).rows[0].r;
    await db.exec("commit;");
    return r;
  } catch (e) {
    await db.exec("rollback;");
    throw e;
  }
}
/** Ordine dal modulo del sito con un codice (senza dati di fattura, come fa la pagina). */
const ordine = (email: string, codice: string | null = "PROVA", prodotto = "10") =>
  dalSito("select pagamento_crea($1, $2, $3::jsonb, true, null, $4, $5) as r", [email, prodotto, JSON.stringify(codice ? {} : FATTURA), ip(email), codice]);
const info = (codice = "PROVA") => dalSito("select omaggio_info($1) as r", [codice]);
const tetto = (n: number) => q("update sito_limiti set valore = $1 where chiave = 'omaggi_tetto'", [n]);
/** Quello che fa il servizio: attiva le schede (omaggio concesso), oppure rifiuta l'ordine. */
async function concedi(codiceOrdine: string, schede = 3) {
  const [p] = await q<{ id: number; email: string; codice_promo: string }>(
    "update pagamenti set stato = 'pagato', pagato_il = now(), omaggio = codice_promo where codice = $1 returning id, email, codice_promo", [codiceOrdine]);
  await q(`insert into crediti (email, origine, pagamento_id, schede, valido_dal, scade_il) values ($1, 'omaggio', $2, $3, now(), now() + interval '1 year')`,
    [p.email, p.id, schede]);
}
const rifiuta = (codiceOrdine: string, motivo = "codice_gia_usato") =>
  q("update pagamenti set stato = 'errore', errore = $2 where codice = $1", [codiceOrdine, motivo]);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_FINTO);
  for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
  }
  await db.exec(`insert into listino (prodotto, nome, prezzo_cent, schede, mesi_validita, ricorrente, attivo)
                 values ('10', 'Pacchetto da 10 schede', 1900, 10, 12, false, true) on conflict do nothing;
                 insert into omaggi (codice, schede, scade_il, per_email) values ('PROVA', 3, now() + interval '10 years', 1);`);
}, 60000);

beforeEach(async () => {
  await db.exec("delete from crediti; delete from pagamenti; update sito_limiti set valore = 30 where chiave = 'omaggi_tetto'; update omaggi set per_email = 1 where codice = 'PROVA';");
});

describe("la migrazione non cambia il codice e non lo spegne", () => {
  it("CLUB2026: stesse schede, stessa scadenza, ancora attivo; il tetto parte da 30", async () => {
    const [o] = await q<{ schede: number; scade_il: string; per_email: number; attivo: boolean }>("select * from omaggi where codice = 'CLUB2026'");
    expect({ schede: o.schede, per_email: o.per_email, attivo: o.attivo }).toEqual({ schede: 3, per_email: 1, attivo: true });
    expect(new Date(o.scade_il).toISOString()).toBe("2026-12-31T22:59:00.000Z");
    expect((await q("select valore from sito_limiti where chiave = 'omaggi_tetto'"))[0].valore).toBe(30);
    const sql = readFileSync("supabase/migrations/0025_omaggi_tetto.sql", "utf8").replace(/--.*$/gm, "");
    expect(sql).not.toMatch(/(update|delete from|insert into)\s+omaggi\b/i);
  });
});

describe("tetto totale degli omaggi", () => {
  it("raggiunto il tetto il codice risulta non valido, con la stessa risposta di un codice sbagliato", async () => {
    await tetto(3);
    for (const e of ["a@esempio.it", "b@esempio.it", "c@esempio.it"]) expect((await ordine(e)).ok).toBe(true);
    const oltre = await ordine("d@esempio.it");
    expect(oltre).toEqual({ ok: false, errore: "codice_non_valido" });
    expect(oltre).toEqual(await ordine("d@esempio.it", "NONESISTE")); // risposta neutra: identica a quella di un codice inventato
    expect(await info()).toEqual({ ok: true, valido: false });
    expect(await info()).toEqual(await info("NONESISTE"));
    expect((await q("select count(*)::int n from pagamenti where email = 'd@esempio.it'"))[0].n).toBe(0); // nessun ordine creato
  });
  it("il tetto si cambia dalla riga di sito_limiti, senza toccare il codice", async () => {
    await tetto(1);
    expect((await ordine("a@esempio.it")).ok).toBe(true);
    expect((await ordine("b@esempio.it")).errore).toBe("codice_non_valido");
    await tetto(2);
    expect((await info()).valido).toBe(true);
    expect((await ordine("b@esempio.it")).ok).toBe(true);
    await tetto(0); // zero: nessun omaggio, senza spegnere il codice nella tabella omaggi
    expect((await info()).valido).toBe(false);
    expect((await q("select attivo from omaggi where codice = 'PROVA'"))[0].attivo).toBe(true);
  });
  it("contano gli omaggi concessi e gli ordini in attesa; quelli rifiutati, in errore o senza schede no", async () => {
    await tetto(2);
    const a = await ordine("a@esempio.it");
    await concedi(a.codice); // concesso dal servizio
    const b = await ordine("b@esempio.it");
    await rifiuta(b.codice, "errore tecnico"); // ordine in errore: non conta
    const c = await ordine("c@esempio.it");
    await concedi(c.codice, 0); // chiuso senza schede (rifiutato dal servizio): non conta
    expect((await q("select omaggio_usi('PROVA') n"))[0].n).toBe(1);
    expect((await ordine("d@esempio.it")).ok).toBe(true); // in attesa del servizio: conta
    expect((await q("select omaggio_usi('PROVA') n"))[0].n).toBe(2);
    expect((await ordine("e@esempio.it")).errore).toBe("codice_non_valido");
  });
  it("senza la riga in sito_limiti vale 30", async () => {
    await db.exec("begin; delete from sito_limiti where chiave = 'omaggi_tetto';");
    try {
      await db.exec("update omaggi set per_email = 1000 where codice = 'PROVA'");
      for (let i = 0; i < 30; i++) await q("insert into pagamenti (email, prodotto, importo_cent, fatturazione, consenso_recesso_il, codice_promo) values ($1, '10', 0, '{}', now(), 'PROVA')", [`u${i}@esempio.it`]);
      expect((await q("select omaggio_info('PROVA') r"))[0].r.valido).toBe(false);
      await q("delete from pagamenti where email = 'u0@esempio.it'");
      expect((await q("select omaggio_info('PROVA') r"))[0].r.valido).toBe(true);
    } finally {
      await db.exec("rollback;");
    }
  });
  it("il tetto è per codice e non tocca gli acquisti normali", async () => {
    await tetto(1);
    await db.exec("insert into omaggi (codice, schede, scade_il, per_email) values ('ALTRO', 3, now() + interval '1 year', 1) on conflict do nothing");
    expect((await ordine("a@esempio.it")).ok).toBe(true);
    expect((await ordine("b@esempio.it")).errore).toBe("codice_non_valido");
    expect((await ordine("b@esempio.it", "ALTRO")).ok).toBe(true); // un altro codice ha il suo conteggio
    expect((await ordine("c@esempio.it", null)).ok).toBe(true); // acquisto a pagamento, senza codice
  });
});

describe("un solo uso per indirizzo email", () => {
  it("secondo ordine con lo stesso indirizzo: rifiutato, anche se il primo è ancora in attesa", async () => {
    expect((await ordine("mario.rossi@esempio.it")).ok).toBe(true);
    expect(await ordine("mario.rossi@esempio.it")).toEqual({ ok: false, errore: "codice_gia_usato" });
    expect((await q("select count(*)::int n from pagamenti"))[0].n).toBe(1);
  });
  it("omaggio già concesso: rifiutato, anche scrivendo la stessa casella in un altro modo", async () => {
    const primo = await ordine("mario.rossi@gmail.com");
    await concedi(primo.codice);
    for (const alias of ["mario.rossi@gmail.com", "MarioRossi@Gmail.com", "mario.rossi+club@gmail.com", "m.a.r.i.o.rossi@googlemail.com"])
      expect([alias, (await ordine(alias)).errore]).toEqual([alias, "codice_gia_usato"]);
    const altro = await ordine("anna@esempio.it");
    await concedi(altro.codice);
    expect((await ordine("anna+2@esempio.it")).errore).toBe("codice_gia_usato"); // «+qualcosa» anche fuori da Gmail
    expect((await ordine("anna.bianchi@esempio.it")).ok).toBe(true); // un'altra persona
  });
  it("se il primo ordine è finito in errore, lo stesso indirizzo può riprovare", async () => {
    const primo = await ordine("a@esempio.it");
    await rifiuta(primo.codice, "errore tecnico");
    expect((await ordine("a@esempio.it")).ok).toBe(true);
  });
  it("chi ha già avuto l'omaggio può sempre comprare senza codice", async () => {
    const primo = await ordine("a@esempio.it");
    await concedi(primo.codice);
    expect((await ordine("a@esempio.it", null)).ok).toBe(true);
  });
  it("il conteggio non è leggibile dal sito: direbbe se un indirizzo ha già usato il codice", async () => {
    await expect(dalSito("select omaggio_usi('PROVA', 'a@esempio.it') as r", [])).rejects.toThrow(/permission denied/i);
    await expect(dalSito("select omaggio_usi('PROVA') as r", [])).rejects.toThrow(/permission denied/i);
    expect(Object.keys(await info()).sort()).toEqual(["codice", "ok", "scade_il", "schede", "valido"]); // nessun conteggio
  });
});

describe("file pubblicati sul sito", () => {
  /** Tutti i file di testo di sito/ (le pagine, gli script, i PHP). */
  function fileDelSito(dir = "sito"): string[] {
    return readdirSync(dir).flatMap((n) => {
      const p = join(dir, n);
      return statSync(p).isDirectory() ? fileDelSito(p) : /\.(html?|php|js|css|txt|md|json|xml|svg)$/i.test(n) ? [p] : [];
    });
  }
  it("nessun file di sito/ contiene il nome di un codice omaggio", async () => {
    const codici = (await q<{ codice: string }>("select codice from omaggi where codice not in ('PROVA', 'ALTRO')")).map((r) => r.codice);
    expect(codici).toContain("CLUB2026");
    const file = fileDelSito();
    expect(file).toContain(join("sito", "pagamento.html"));
    expect(file).toContain(join("sito", "pagamento.php"));
    for (const f of file) {
      const testo = readFileSync(f, "utf8").toUpperCase();
      for (const c of codici) expect([f, c, testo.includes(c)]).toEqual([f, c, false]);
    }
  });
  it("i messaggi al cliente sono neutri: non dicono che gli omaggi sono finiti", () => {
    const php = readFileSync("sito/pagamento.php", "utf8");
    const messaggio = (chiave: string) => php.match(new RegExp(`'${chiave}' => \\[400, '(.*?)'\\],`))?.[1] ?? "";
    expect(messaggio("codice_non_valido")).toBe("Il codice promozionale non è valido o è scaduto: controllalo o lascia vuoto il campo.");
    expect(messaggio("codice_gia_usato")).toMatch(/già stato usato con questa email/);
    for (const testo of [messaggio("codice_non_valido"), readFileSync("sito/pagamento.html", "utf8")]) expect(testo).not.toMatch(/esaurit|tetto|terminat|limite di omagg/i);
  });
});
