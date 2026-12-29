/**
 * Limiti contro gli abusi dentro il database (migrazione 0022, audit del 14/12/2026 punto A5).
 * Postgres reale (PGlite) con tutte le migrazioni. «dalSito» imita una chiamata dell'API pubblica: ruolo anon,
 * gettone con ruolo anon e intestazioni della richiesta, come fa PostgREST su Supabase.
 */
import { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SUPABASE_FINTO, comeUtente } from "./supabase-finto.js";

let db: PGlite;
const q = async <T = any>(sql: string, params?: unknown[]) => (await db.query<T>(sql, params as any[])).rows as T[];
const ip = (n: number | string) => createHash("sha256").update(`ip-${n}`).digest("hex");
const LINK = "https://www.immobiliare.it/annunci/123456/";
const SEGRETO = "segreto-lungo-e-a-caso-0123456789";

/** Esegue una funzione come la chiamerebbe il sito (o chiunque usi la chiave pubblica). */
async function dalSito<T = any>(sql: string, params: unknown[], intestazioni: Record<string, string> = {}): Promise<T> {
  await db.exec("begin;" + comeUtente("anon"));
  try {
    await db.query("select set_config('request.headers', $1, true)", [JSON.stringify(intestazioni)]);
    const r = (await db.query<{ r: T }>(sql, params as any[])).rows[0].r;
    await db.exec("commit;");
    return r;
  } catch (e) {
    await db.exec("rollback;");
    throw e;
  }
}
const richiesta = (email: string, link = LINK, impronta: string | null = ip(email), intestazioni = {}) =>
  dalSito("select richiesta_crea($1, $2, false, $3) as r", [link, email, impronta], intestazioni);
const iscrizione = (email: string, origine = "ebook_prezzo_basso", impronta: string | null = ip(email), intestazioni = {}) =>
  dalSito("select contatto_iscrivi('Mario', $1, $2, true, '{}'::jsonb, '/pagina.html', $3) as r", [email, origine, impronta], intestazioni);
const pagamento = (email: string, impronta: string | null = ip(email), intestazioni = {}) =>
  dalSito("select pagamento_crea($1, '10', '{}'::jsonb, true, null, $2, 'PROVA') as r", [email, impronta], intestazioni);
const contatti = () => q("select * from contatti_liste order by id");
const inviata = async (email: string) => {
  for (const r of await q("select id from contatti_liste where email = $1 and mail_da_inviare", [email])) await q("select contatto_inviato($1, null)", [r.id]);
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_FINTO);
  for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
  }
  await db.exec(`insert into listino (prodotto, nome, prezzo_cent, schede, mesi_validita, ricorrente, attivo)
                 values ('10', 'Pacchetto da 10 schede', 1900, 10, 12, false, true) on conflict do nothing;
                 -- per_email alto: qui si provano i limiti orari dei pagamenti, non l'uso unico del codice (quello è in omaggi-tetto.test.ts)
                 insert into omaggi (codice, schede, scade_il, per_email) values ('PROVA', 3, now() + interval '10 years', 1000);`);
}, 60000);

beforeEach(async () => {
  await db.exec(`delete from richieste_annuncio; delete from crediti; delete from pagamenti; delete from contatti_liste;
                 delete from sito_segreti;
                 update sito_limiti set valore = case chiave when 'liste_nuovi_giorno' then 300 when 'richieste_giorno' then 500
                   when 'richieste_email_ora' then 10 when 'richieste_doppione_minuti' then 30 when 'pagamenti_email_ora' then 10 else valore end;`);
});

describe("impronta IP obbligatoria per chi chiama dal sito", () => {
  it("senza impronta, o con un'impronta malformata, le tre funzioni rifiutano", async () => {
    for (const impronta of [null, "", "ip1", "A".repeat(64), "a".repeat(63)]) {
      expect(await richiesta("a@esempio.it", LINK, impronta)).toEqual({ ok: false, errore: "richiesta_non_valida" });
      expect(await iscrizione("a@esempio.it", "ebook_prezzo_basso", impronta)).toEqual({ ok: false, errore: "richiesta_non_valida" });
      expect(await pagamento("a@esempio.it", impronta)).toEqual({ ok: false, errore: "richiesta_non_valida" });
    }
    expect((await q("select count(*)::int n from richieste_annuncio"))[0].n).toBe(0);
    expect((await contatti()).length).toBe(0);
    expect((await q("select count(*)::int n from pagamenti"))[0].n).toBe(0);
  });
  it("con l'impronta che manda il PHP (sha256) passano", async () => {
    expect((await richiesta("a@esempio.it")).ok).toBe(true);
    expect(await iscrizione("a@esempio.it")).toEqual({ ok: true });
    expect((await pagamento("a@esempio.it")).ok).toBe(true);
  });
  it("basta il ruolo anon della connessione, anche senza gettone: è comunque una chiamata dal sito", async () => {
    await db.exec("begin; set local role anon;");
    const r = (await q("select richiesta_crea($1, 'a@esempio.it', false, null) as r", [LINK]))[0].r;
    await db.exec("rollback;");
    expect(r).toEqual({ ok: false, errore: "richiesta_non_valida" });
  });
  it("il servizio sul Mac mini (non passa dal ruolo anon) non è toccato", async () => {
    expect((await q("select richiesta_crea($1, 'a@esempio.it', false, null) as r", [LINK]))[0].r.ok).toBe(true);
    expect((await q("select contatto_iscrivi('Mario', 'a@esempio.it', 'lista_libro', true) as r"))[0].r.ok).toBe(true);
  });
});

describe("richieste di scheda", () => {
  it("doppio invio (stessa email, stesso annuncio): una sola richiesta e una sola scheda scalata", async () => {
    const a = await richiesta("a@esempio.it");
    const b = await richiesta("a@esempio.it", LINK, ip("altro-ip"));
    expect(b.ok).toBe(true);
    expect(b.codice).toBe(a.codice);
    expect(b.doppione).toBe(true);
    expect(typeof b.saldo).toBe("number");
    expect((await q("select count(*)::int n from richieste_annuncio"))[0].n).toBe(1);
    expect((await q("select usate from crediti where email = 'a@esempio.it'"))[0].usate).toBe(1);
  });
  it("caso reale del 12/12: la seconda richiesta arriva quando la prima è già «pronta»", async () => {
    const a = await richiesta("a@esempio.it");
    await q("update richieste_annuncio set stato = 'pronta', creata_il = now() - interval '290 seconds'");
    const b = await richiesta("a@esempio.it");
    expect([b.codice, b.doppione]).toEqual([a.codice, true]);
    expect((await q("select usate from crediti where email = 'a@esempio.it'"))[0].usate).toBe(1);
  });
  it("doppione di una richiesta che aspetta il pagamento (richieste ferme da prima della 0031): stessa richiesta, serve ancora il pagamento", async () => {
    await q("insert into crediti (email, origine, schede, usate) values ('a@esempio.it', 'gratuite', 2, 2)");
    // dal 22/12 (migrazione 0031) una richiesta nuova senza schede non aspetta più il pagamento: questa è una di prima
    const [vecchia] = await q("insert into richieste_annuncio (link, email, consenso_il, stato) values ($1, 'a@esempio.it', now(), 'attesa_pagamento') returning codice", [LINK]);
    const b = await richiesta("a@esempio.it");
    expect(b).toEqual({ ok: true, codice: vecchia.codice, serve_pagamento: true, doppione: true });
    expect((await q("select count(*)::int n from richieste_annuncio"))[0].n).toBe(1);
  });
  it("doppione di un rintraccio gratuito: stessa richiesta, ancora rintraccio, nessuna scheda toccata", async () => {
    await q("insert into crediti (email, origine, schede, usate) values ('a@esempio.it', 'gratuite', 2, 2)");
    const a = await richiesta("a@esempio.it");
    expect(a).toMatchObject({ ok: true, rintraccio: true });
    const b = await richiesta("a@esempio.it");
    expect(b).toEqual({ ok: true, codice: a.codice, doppione: true, rintraccio: true, saldo: 0 });
    expect((await q("select count(*)::int n from richieste_annuncio"))[0].n).toBe(1);
  });
  it("non è un doppione: altro annuncio, prima richiesta fallita, oppure passati i 30 minuti", async () => {
    const a = await richiesta("a@esempio.it");
    expect((await richiesta("a@esempio.it", LINK + "?altro")).codice).not.toBe(a.codice);
    await q("update richieste_annuncio set stato = 'non_trovata' where codice = $1", [a.codice]);
    const c = await richiesta("a@esempio.it");
    expect([c.codice === a.codice, c.doppione]).toEqual([false, undefined]);
    await q("update richieste_annuncio set creata_il = now() - interval '31 minutes'");
    const d = await richiesta("a@esempio.it");
    expect(d.doppione).toBeUndefined();
    expect((await q("select count(*)::int n from richieste_annuncio"))[0].n).toBe(4);
  });
  it("al massimo 10 richieste all'ora per indirizzo, anche cambiando impronta IP a ogni chiamata", async () => {
    for (let i = 0; i < 10; i++) expect((await richiesta("vittima@esempio.it", `${LINK}?n=${i}`, ip(i))).ok).toBe(true);
    expect(await richiesta("vittima@esempio.it", `${LINK}?n=99`, ip(99))).toEqual({ ok: false, errore: "troppe_richieste" });
    expect((await richiesta("altra@esempio.it", LINK, ip(100))).ok).toBe(true);
  });
  it("resta il limite di 5 all'ora per impronta IP", async () => {
    for (let i = 0; i < 5; i++) expect((await richiesta(`p${i}@esempio.it`, LINK, ip("fisso"))).ok).toBe(true);
    expect(await richiesta("p9@esempio.it", LINK, ip("fisso"))).toEqual({ ok: false, errore: "troppe_richieste" });
  });
  it("tetto giornaliero su tutto il sito, modificabile in sito_limiti", async () => {
    await q("update sito_limiti set valore = 3 where chiave = 'richieste_giorno'");
    for (let i = 0; i < 3; i++) expect((await richiesta(`t${i}@esempio.it`)).ok).toBe(true);
    expect(await richiesta("t9@esempio.it")).toEqual({ ok: false, errore: "limite_giornaliero" });
    await q("update sito_limiti set valore = 4 where chiave = 'richieste_giorno'");
    expect((await richiesta("t9@esempio.it")).ok).toBe(true);
  });
});

describe("liste: una sola mail per casella di posta e per lista", () => {
  it("iscrizione ripetuta dopo l'invio: la mail non riparte, nemmeno dopo giorni", async () => {
    await iscrizione("mario@esempio.it");
    expect((await contatti())[0].mail_da_inviare).toBe(true);
    await inviata("mario@esempio.it");
    await iscrizione("mario@esempio.it");
    expect((await contatti())[0].mail_da_inviare).toBe(false);
    await q("update contatti_liste set mail_inviata_il = now() - interval '40 days', aggiornato_il = now() - interval '40 days'");
    await iscrizione("MARIO@esempio.it");
    const [c] = await contatti();
    expect([c.mail_da_inviare, c.iscrizioni]).toEqual([false, 3]);
    expect((await q("select * from contatti_da_inviare(10)")).length).toBe(0);
  });
  it("mail mai partita (es. errore di posta): riiscrivendosi parte", async () => {
    await iscrizione("mario@esempio.it");
    const [c] = await contatti();
    await q("select contatto_inviato($1, 'errore: SMTP')", [c.id]);
    expect((await contatti())[0].mail_da_inviare).toBe(false);
    await iscrizione("mario@esempio.it");
    expect((await contatti())[0].mail_da_inviare).toBe(true);
  });
  it("si cancella e si riiscrive dopo aver già ricevuto la mail: l'iscrizione vale, la mail non riparte", async () => {
    await iscrizione("mario@esempio.it");
    await inviata("mario@esempio.it");
    const [c] = await contatti();
    expect(await dalSito("select contatto_disiscrivi($1) as r", [c.token])).toEqual({ ok: true });
    await iscrizione("mario@esempio.it");
    const [d] = await contatti();
    expect([d.disiscritto_il, d.mail_da_inviare]).toEqual([null, false]);
  });
  it("alias della stessa casella («+qualcosa», punti e maiuscole di Gmail): il contatto si registra, la mail non riparte", async () => {
    await iscrizione("mario.rossi@gmail.com");
    await inviata("mario.rossi@gmail.com");
    for (const alias of ["mario.rossi+1@gmail.com", "mariorossi@gmail.com", "Mario.Rossi+ebook@googlemail.com"]) {
      expect(await iscrizione(alias)).toEqual({ ok: true });
    }
    await iscrizione("vittima@esempio.it");
    await inviata("vittima@esempio.it");
    expect(await iscrizione("vittima+2@esempio.it")).toEqual({ ok: true });
    const c = await contatti();
    expect(c.length).toBe(6);
    expect(c.filter((x) => x.mail_da_inviare).length).toBe(0);
  });
  it("liste diverse restano distinte: l'ebook già inviato non blocca la conferma della lista del libro", async () => {
    await iscrizione("mario@esempio.it", "ebook_prezzo_basso");
    await inviata("mario@esempio.it");
    await iscrizione("mario@esempio.it", "lista_libro");
    expect((await contatti()).map((x) => [x.origine, x.mail_da_inviare])).toEqual([["ebook_prezzo_basso", false], ["lista_libro", true]]);
  });
  it("la risposta non dice se l'indirizzo era già iscritto", async () => {
    expect(await iscrizione("mario@esempio.it")).toEqual({ ok: true });
    expect(await iscrizione("mario@esempio.it")).toEqual({ ok: true });
  });
  it("tetto giornaliero sui contatti nuovi; chi è già iscritto può sempre aggiornare i suoi dati", async () => {
    await q("update sito_limiti set valore = 2 where chiave = 'liste_nuovi_giorno'");
    expect((await iscrizione("a@esempio.it")).ok).toBe(true);
    expect((await iscrizione("b@esempio.it")).ok).toBe(true);
    expect(await iscrizione("c@esempio.it")).toEqual({ ok: false, errore: "limite_giornaliero" });
    expect((await iscrizione("a@esempio.it")).ok).toBe(true);
    await q("update contatti_liste set iscritto_il = now() - interval '25 hours'");
    expect((await iscrizione("c@esempio.it")).ok).toBe(true);
  });
  it("email_base: la stessa casella scritta in modi diversi", async () => {
    const base = async (e: string | null) => (await q("select email_base($1) as b", [e]))[0].b;
    expect(await base(" Mario.Rossi+x@Gmail.com ")).toBe("mariorossi@gmail.com");
    expect(await base("m.a.r.i.o@googlemail.com")).toBe("mario@gmail.com");
    expect(await base("mario.rossi+x@esempio.it")).toBe("mario.rossi@esempio.it");
    expect(await base("mario.rossi@esempio.it")).toBe("mario.rossi@esempio.it");
    expect(await base("non-una-email")).toBe("non-una-email");
    expect(await base(null)).toBe("");
  });
});

describe("pagamenti", () => {
  it("al massimo 10 pagamenti avviati all'ora per indirizzo, anche cambiando impronta IP", async () => {
    for (let i = 0; i < 10; i++) expect((await pagamento("a@esempio.it", ip(i))).ok).toBe(true);
    expect(await pagamento("a@esempio.it", ip(99))).toEqual({ ok: false, errore: "troppe_richieste" });
    expect((await pagamento("b@esempio.it", ip(100))).ok).toBe(true);
  });
});

describe("firma del sito (facoltativa)", () => {
  const attiva = () => q("insert into sito_segreti (chiave, sha256) values ('firma', encode(sha256(convert_to($1, 'UTF8')), 'hex'))", [SEGRETO]);
  const firma = { "x-aoi-firma": SEGRETO };

  it("spenta (tabella vuota): tutto funziona come prima", async () => {
    expect((await richiesta("a@esempio.it")).ok).toBe(true);
    expect((await iscrizione("a@esempio.it")).ok).toBe(true);
    expect((await pagamento("a@esempio.it")).ok).toBe(true);
  });
  it("attiva: senza firma, o con una firma sbagliata, le tre funzioni rifiutano e non scrivono nulla", async () => {
    await attiva();
    for (const h of [{}, { "x-aoi-firma": "sbagliata" }, { "x-aoi-firma": "" }]) {
      expect(await richiesta("a@esempio.it", LINK, ip(1), h)).toEqual({ ok: false, errore: "non_autorizzato" });
      expect(await iscrizione("a@esempio.it", "ebook_prezzo_basso", ip(1), h)).toEqual({ ok: false, errore: "non_autorizzato" });
      expect(await pagamento("a@esempio.it", ip(1), h)).toEqual({ ok: false, errore: "non_autorizzato" });
    }
    expect((await q("select (select count(*) from richieste_annuncio) + (select count(*) from contatti_liste) + (select count(*) from pagamenti) as n"))[0].n).toBe(0);
  });
  it("attiva: con la firma giusta (quella che manda il PHP) passano", async () => {
    await attiva();
    expect((await richiesta("a@esempio.it", LINK, ip(1), firma)).ok).toBe(true);
    expect((await iscrizione("a@esempio.it", "ebook_prezzo_basso", ip(1), firma)).ok).toBe(true);
    expect((await pagamento("a@esempio.it", ip(1), firma)).ok).toBe(true);
  });
  it("attiva: il servizio sul Mac mini continua a lavorare; spegnerla è una riga cancellata", async () => {
    await attiva();
    expect((await q("select richiesta_crea($1, 'a@esempio.it', false, null) as r", [LINK]))[0].r.ok).toBe(true);
    await q("delete from sito_segreti");
    expect((await richiesta("b@esempio.it")).ok).toBe(true);
  });
  it("nel database c'è solo l'impronta del segreto, e dal sito non si legge né si prova", async () => {
    await attiva();
    expect((await q("select sha256 from sito_segreti"))[0].sha256).toBe(createHash("sha256").update(SEGRETO).digest("hex"));
    for (const sql of ["select * from sito_segreti", "select * from sito_limiti", "select sito_firma_valida()", "select sito_controllo(null)",
                       "select sito_limite('richieste_giorno', 1)", "insert into sito_segreti (chiave, sha256) values ('firma', repeat('a', 64))",
                       "update sito_limiti set valore = 999999", "delete from sito_segreti"]) {
      await db.exec("begin;" + comeUtente("anon"));
      const esito = await db.query(sql).then((r) => (r.rows.length || r.affectedRows ? "letto o scritto" : "nulla"), () => "rifiutato");
      await db.exec("rollback;");
      expect([sql, esito]).toEqual([sql, "rifiutato"]);
    }
    expect((await q("select valore from sito_limiti where chiave = 'richieste_giorno'"))[0].valore).toBe(500);
  });
});
