/**
 * Liste del sito (migration 0019, Daniele 11/12; una sola mail per casella e limiti dalla 0022, 14/12): «Avvisami quando esce» (lista_libro) ed ebook «Il prezzo basso non
 * basta» (ebook_prezzo_basso). Postgres reale (PGlite).
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SUPABASE_FINTO, comeUtente } from "./supabase-finto";

let db: PGlite;
const iscrivi = async (o: { nome?: string; email?: string; origine?: string; consenso?: boolean; utm?: object; ip?: string | null; consulenza?: boolean; telefono?: string | null } = {}) =>
  (await db.query<{ r: any }>("select contatto_iscrivi($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9) as r", [
    o.nome ?? "Mario", o.email ?? "mario@esempio.it", o.origine ?? "lista_libro", o.consenso ?? true,
    JSON.stringify(o.utm ?? {}), "/libro.html", o.ip === undefined ? "ip1" : o.ip, o.consulenza ?? false, o.telefono ?? null])).rows[0].r;
const registro = async () => (await db.query<any>("select casella, azione from contatti_consensi order by id")).rows
  .map((r) => `${r.casella}:${r.azione}`);
const righe = async () => (await db.query<any>("select * from contatti_liste order by id")).rows;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_FINTO);
  for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
  }
}, 60000);

beforeEach(async () => { await db.exec("delete from contatti_liste;"); });

describe("consensi e disiscrizione", () => {
  it("salva data e ora di ogni casella e il registro: la facoltativa solo se spuntata", async () => {
    await iscrivi({ email: "a@esempio.it" });
    await iscrivi({ email: "b@esempio.it", consulenza: true });
    const [a, b] = await righe();
    expect(a.consenso_il).toBeTruthy();
    expect([a.consenso_consulenza, a.consenso_consulenza_il]).toEqual([false, null]);
    expect(b.consenso_consulenza).toBe(true);
    expect(b.consenso_consulenza_il).toBeTruthy();
    expect(await registro()).toEqual(["lista:dato", "lista:dato", "consulenza:dato"]);
  });

  it("telefono facoltativo, formato italiano, salvato come +39…; non valido: rifiutato", async () => {
    await iscrivi({ email: "a@esempio.it", telefono: "333 123 4567" });
    await iscrivi({ email: "b@esempio.it", telefono: "+39 06 1234567" });
    await iscrivi({ email: "c@esempio.it", telefono: "0039 347-1234567" });
    await iscrivi({ email: "d@esempio.it" });
    expect((await righe()).map((r) => r.telefono)).toEqual(["+393331234567", "+39061234567", "+393471234567", null]);
    for (const t of ["12345", "+44 7700 900123", "333 12", "abc"])
      expect((await iscrivi({ email: "e@esempio.it", telefono: t })).errore).toBe("telefono_non_valido");
    // riiscrizione senza telefono: resta quello di prima
    await iscrivi({ email: "a@esempio.it" });
    expect((await righe())[0].telefono).toBe("+393331234567");
  });

  it("riiscriversi senza la casella facoltativa non revoca il consenso alla consulenza dato prima", async () => {
    await iscrivi({ consulenza: true });
    await iscrivi();
    expect((await righe())[0].consenso_consulenza).toBe(true);
  });

  it("il link della mail cancella tutte le liste di quell'email e la consulenza; niente più mail", async () => {
    await iscrivi({ consulenza: true, telefono: "333 123 4567", utm: { utm_source: "facebook" } });
    await iscrivi({ origine: "ebook_prezzo_basso" });
    await iscrivi({ email: "altro@esempio.it" });
    const [r] = await righe();
    await db.exec("begin;" + comeUtente("anon"));
    expect((await db.query<{ r: any }>("select contatto_disiscrivi($1) as r", [r.token])).rows[0].r).toEqual({ ok: true });
    await db.exec("commit;");
    const [x, y, z] = await righe();
    expect([x.disiscritto_il, y.disiscritto_il].every(Boolean)).toBe(true);
    expect(z.disiscritto_il).toBeNull();
    expect(x.consenso_consulenza).toBe(false);
    // subito via nome, telefono e campagna: restano email e registro dei consensi
    expect([x.nome, x.telefono, x.utm_primo, x.utm_ultimo, x.pagina, x.ip_hash]).toEqual([null, null, {}, {}, null, null]);
    expect(x.email).toBe("mario@esempio.it");
    expect((await db.query<any>("select email from contatti_da_inviare(10)")).rows.map((q) => q.email)).toEqual(["altro@esempio.it"]);
    expect((await registro()).slice(-3)).toEqual(["lista:revocato", "consulenza:revocato", "lista:revocato"]);
    // codici sbagliati: solo «no», senza dire altro
    for (const t of ["", "abc", "00000000-0000-0000-0000-000000000000", "x' or 1=1 --"])
      expect((await db.query<{ r: any }>("select contatto_disiscrivi($1) as r", [t])).rows[0].r).toEqual({ ok: false });
    // si riiscrive dal sito: torna attivo e, siccome la mail non era mai partita, la riceve
    await iscrivi();
    expect((await righe())[0].disiscritto_il).toBeNull();
    expect((await righe())[0].mail_da_inviare).toBe(true);
  });

  it("conservazione: cancellato 24 mesi dopo l'ultima interazione, con il suo registro", async () => {
    await iscrivi({ email: "vecchio@esempio.it" });
    await iscrivi({ email: "recente@esempio.it" });
    await db.exec("update contatti_liste set aggiornato_il = now() - interval '25 months', mail_inviata_il = now() - interval '25 months' where email = 'vecchio@esempio.it'");
    expect((await db.query<{ r: any }>("select contatti_pulizia() as r")).rows[0].r.contatti_cancellati).toBe(1);
    expect((await righe()).map((r) => r.email)).toEqual(["recente@esempio.it"]);
    expect(await registro()).toEqual(["lista:dato"]);
  });
});

describe("contatto_iscrivi", () => {
  it("salva nome, email minuscola, origine, data del consenso e campagna", async () => {
    expect(await iscrivi({ email: " Mario@Esempio.IT ", origine: "ebook_prezzo_basso",
      utm: { utm_source: "facebook", utm_campaign: "lancio", fbclid: "x", altro: "y" } })).toEqual({ ok: true });
    const [r] = await righe();
    expect(r.email).toBe("mario@esempio.it");
    expect(r.origine).toBe("ebook_prezzo_basso");
    expect(r.consenso_il).toBeTruthy();
    expect(r.utm_primo).toEqual({ utm_source: "facebook", utm_campaign: "lancio" });   // solo i parametri utm_*
    expect(r.mail_da_inviare).toBe(true);
  });

  it("niente doppioni: la stessa email sulla stessa lista aggiorna la riga; su un'altra lista è un contatto diverso", async () => {
    await iscrivi({ utm: { utm_source: "google" } });
    expect(await iscrivi({ nome: "Mario Rossi", email: "MARIO@esempio.it", utm: { utm_source: "facebook" } })).toEqual({ ok: true });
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

  it("mail: una sola per indirizzo e per lista; una seconda iscrizione non la rimanda, nemmeno dopo giorni (0022)", async () => {
    await iscrivi();
    const [{ id }] = await righe();
    await db.query("select contatto_inviato($1, null)", [id]);
    await iscrivi();
    expect((await righe())[0].mail_da_inviare).toBe(false);
    await db.query("update contatti_liste set mail_inviata_il = now() - interval '11 minutes'");
    await iscrivi();
    expect((await righe())[0].mail_da_inviare).toBe(false);
    await db.query("update contatti_liste set mail_inviata_il = now() - interval '30 days'");
    await iscrivi();
    expect((await righe())[0].mail_da_inviare).toBe(false);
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
    expect((await db.query<{ r: any }>("select contatto_iscrivi('Ada','ada@esempio.it','lista_libro',true,'{}'::jsonb,null,repeat('a',64)) as r")).rows[0].r.ok).toBe(true);
    // senza l'impronta IP che manda il PHP, dal sito non si entra (0022)
    expect((await db.query<{ r: any }>("select contatto_iscrivi('Ada','ada2@esempio.it','lista_libro',true) as r")).rows[0].r).toEqual({ ok: false, errore: "richiesta_non_valida" });
    await expect(db.query("select * from contatti_da_inviare(10)")).rejects.toThrow();
    await db.exec("rollback;");
  });
});
