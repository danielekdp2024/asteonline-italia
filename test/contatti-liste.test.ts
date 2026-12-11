/**
 * Liste del sito (migration 0019, Daniele 11/12): «Avvisami quando esce» (lista_libro) ed ebook «Il prezzo basso non
 * basta» (ebook_prezzo_basso). Postgres reale (PGlite).
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SUPABASE_FINTO, comeUtente } from "./supabase-finto";

let db: PGlite;
const iscrivi = async (o: { nome?: string; email?: string; origine?: string; consenso?: boolean; utm?: object; ip?: string | null } = {}) =>
  (await db.query<{ r: any }>("select contatto_iscrivi($1,$2,$3,$4,$5::jsonb,$6,$7) as r", [
    o.nome ?? "Mario", o.email ?? "mario@esempio.it", o.origine ?? "lista_libro", o.consenso ?? true,
    JSON.stringify(o.utm ?? {}), "/libro.html", o.ip === undefined ? "ip1" : o.ip])).rows[0].r;
const righe = async () => (await db.query<any>("select * from contatti_liste order by id")).rows;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_FINTO);
  await db.exec(readFileSync("supabase/migrations/0019_contatti_liste.sql", "utf8"));
}, 60000);

beforeEach(async () => { await db.exec("delete from contatti_liste;"); });

describe("contatto_iscrivi", () => {
  it("salva nome, email minuscola, origine, data del consenso e campagna", async () => {
    expect(await iscrivi({ email: " Mario@Esempio.IT ", origine: "ebook_prezzo_basso",
      utm: { utm_source: "facebook", utm_campaign: "lancio", fbclid: "x", altro: "y" } })).toEqual({ ok: true, nuovo: true });
    const [r] = await righe();
    expect(r.email).toBe("mario@esempio.it");
    expect(r.origine).toBe("ebook_prezzo_basso");
    expect(r.consenso_il).toBeTruthy();
    expect(r.utm_primo).toEqual({ utm_source: "facebook", utm_campaign: "lancio" });   // solo i parametri utm_*
    expect(r.mail_da_inviare).toBe(true);
  });

  it("niente doppioni: la stessa email sulla stessa lista aggiorna la riga; su un'altra lista è un contatto diverso", async () => {
    await iscrivi({ utm: { utm_source: "google" } });
    expect(await iscrivi({ nome: "Mario Rossi", email: "MARIO@esempio.it", utm: { utm_source: "facebook" } })).toEqual({ ok: true, nuovo: false });
    await iscrivi({ origine: "ebook_prezzo_basso" });
    const r = await righe();
    expect(r.length).toBe(2);
    expect(r[0].nome).toBe("Mario Rossi");
    expect(r[0].iscrizioni).toBe(2);
    expect(r[0].utm_primo).toEqual({ utm_source: "google" });
    expect(r[0].utm_ultimo).toEqual({ utm_source: "facebook" });
  });

  it("rifiuta consenso mancante, email o nome non validi, lista sconosciuta", async () => {
    expect((await iscrivi({ consenso: false })).errore).toBe("consenso_mancante");
    expect((await iscrivi({ email: "non-una-mail" })).errore).toBe("email_non_valida");
    expect((await iscrivi({ nome: "  " })).errore).toBe("nome_non_valido");
    expect((await iscrivi({ origine: "newsletter" })).errore).toBe("origine_non_valida");
    expect(await righe()).toEqual([]);
  });

  it("al massimo 5 iscrizioni all'ora dallo stesso IP", async () => {
    for (let i = 0; i < 5; i++) expect((await iscrivi({ email: `a${i}@esempio.it` })).ok).toBe(true);
    expect((await iscrivi({ email: "a9@esempio.it" })).errore).toBe("troppe_richieste");
    expect((await iscrivi({ email: "a9@esempio.it", ip: "ip2" })).ok).toBe(true);
  });

  it("mail: una seconda iscrizione subito dopo l'invio non rimanda la mail; dopo 10 minuti sì", async () => {
    await iscrivi();
    const [{ id }] = await righe();
    await db.query("select contatto_inviato($1, null)", [id]);
    await iscrivi();
    expect((await righe())[0].mail_da_inviare).toBe(false);
    await db.query("update contatti_liste set mail_inviata_il = now() - interval '11 minutes'");
    await iscrivi();
    expect((await righe())[0].mail_da_inviare).toBe(true);
  });

  it("servizio: da inviare, inviata, in attesa (PDF mancante) resta da inviare", async () => {
    await iscrivi({ origine: "ebook_prezzo_basso" });
    const [d] = (await db.query<any>("select * from contatti_da_inviare(10)")).rows;
    expect(d.origine).toBe("ebook_prezzo_basso");
    await db.query("select contatto_inviato($1, 'attesa: PDF dell''ebook mancante')", [d.id]);
    expect((await db.query<any>("select * from contatti_da_inviare(10)")).rows.length).toBe(1);
    await db.query("select contatto_inviato($1, null)", [d.id]);
    expect((await db.query<any>("select * from contatti_da_inviare(10)")).rows.length).toBe(0);
  });

  it("dal sito (anon) solo la funzione d'iscrizione: la tabella non si legge", async () => {
    await iscrivi();
    await db.exec("begin;" + comeUtente("anon"));
    await expect(db.query("select * from contatti_liste")).rejects.toThrow();
    await db.exec("rollback;");
    await db.exec("begin;" + comeUtente("anon"));
    expect((await db.query<{ r: any }>("select contatto_iscrivi('Ada','ada@esempio.it','lista_libro',true) as r")).rows[0].r.ok).toBe(true);
    await expect(db.query("select * from contatti_da_inviare(10)")).rejects.toThrow();
    await db.exec("rollback;");
  });
});
