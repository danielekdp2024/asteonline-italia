/**
 * Consegna solo via mail (migration 0015): il codice che torna al browser non apre la scheda; la scheda si legge solo
 * con codice_scheda, che il servizio mette nella mail. Postgres reale (PGlite) con le migration 0013 e 0015.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

let db: PGlite;
const LINK = "https://www.idealista.it/immobile/34136029/";
const PAGINA = "<!doctype html><html><body>Scheda dell'asta</body></html>";
const q = async (sql: string, p: unknown[] = []) => (await db.query<{ r: any }>(sql, p)).rows[0].r;
const crea = (email = "daniele962@gmail.com") => q("select richiesta_crea($1,$2,true,'ip1') as r", [LINK, email]);
const stato = (c: string) => q("select richiesta_stato($1) as r", [c]);
const leggi = (c: string | null) => q("select scheda_leggi($1) as r", [c]);
const prendi = async () => (await db.query<any>("select * from coda_prendi('mini')")).rows[0];
const aggiorna = (id: number, s: string, esito: object | null = null) =>
  db.query("select coda_aggiorna($1,$2,$3::jsonb)", [id, s, esito ? JSON.stringify(esito) : null]);

beforeAll(async () => {
  db = new PGlite();
  await db.exec("create role anon; create role authenticated;");
  await db.exec(readFileSync("supabase/migrations/0013_richieste_annuncio.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/0015_codice_scheda_solo_mail.sql", "utf8"));
}, 60000);

beforeEach(async () => {
  await db.exec("delete from richieste_annuncio; delete from servizio_stato;");
});

describe("due chiavi", () => {
  it("richiesta_crea restituisce solo il codice di stato; il servizio legge anche codice_scheda, diverso", async () => {
    const a = await crea();
    expect(Object.keys(a).sort()).toEqual(["codice", "ok", "posizione"]);
    const r = await prendi();
    expect(r.codice).toBe(a.codice);
    expect(r.codice_scheda).toMatch(/^[a-f0-9]{32}$/);
    expect(r.codice_scheda).not.toBe(a.codice);
  });

  it("richiesta_stato non contiene mai la scheda, il suo codice o l'email in chiaro", async () => {
    const a = await crea();
    const r = await prendi();
    await aggiorna(r.id, "in_ricerca_perizia");
    expect((await stato(a.codice)).asta_trovata).toBe(true);
    await aggiorna(r.id, "pronta", { pagina: PAGINA, id_pvp: "4656012", email: { inviata_il: "2026-12-06T10:00:00+00:00" } });
    const s = await stato(a.codice);
    expect(s).toMatchObject({ ok: true, stato: "pronta", asta_trovata: true, email: "da***@gmail.com", email_inviata: true });
    const testo = JSON.stringify(s);
    for (const vietato of ["Scheda dell'asta", "pagina", "esito", "4656012", r.codice_scheda, "daniele962"])
      expect(testo).not.toContain(vietato);
  });

  it("email_inviata è falso se la mail non è partita (anteprima o errore)", async () => {
    const a = await crea();
    const r = await prendi();
    await aggiorna(r.id, "pronta", { pagina: PAGINA, email: { errore: "SMTPException" } });
    expect((await stato(a.codice)).email_inviata).toBe(false);
  });

  it("asta non trovata: asta_trovata falso, nessuna email mostrata", async () => {
    const a = await crea();
    const r = await prendi();
    await aggiorna(r.id, "non_trovata", { messaggio: "annuncio non trovato" });
    const s = await stato(a.codice);
    expect(s.asta_trovata).toBe(false);
    expect(s.email).toBeNull();
  });
});

describe("scheda_leggi", () => {
  it("con codice_scheda dà la pagina solo a richiesta pronta", async () => {
    await crea();
    const r = await prendi();
    expect(await leggi(r.codice_scheda)).toMatchObject({ ok: true, stato: "in_lettura", pagina: null });
    await aggiorna(r.id, "pronta", { pagina: PAGINA });
    expect((await leggi(r.codice_scheda)).pagina).toBe(PAGINA);
  });

  it("il codice di stato (quello del browser) non apre la scheda", async () => {
    const a = await crea();
    const r = await prendi();
    await aggiorna(r.id, "pronta", { pagina: PAGINA });
    expect(await leggi(a.codice)).toEqual({ ok: false, errore: "non_trovata" });
    expect(await leggi(null)).toEqual({ ok: false, errore: "non_trovata" });
    expect(await leggi("x' or '1'='1")).toEqual({ ok: false, errore: "non_trovata" });
  });
});

describe("email mascherata", () => {
  it("prime lettere e dominio", async () => {
    const m = async (e: string) => q("select email_mascherata($1) as r", [e]);
    expect(await m("daniele962@gmail.com")).toBe("da***@gmail.com");
    expect(await m("abc@libero.it")).toBe("a***@libero.it");
    expect(await m("x@hotmail.it")).toBe("x***@hotmail.it");
  });
});

describe("permessi", () => {
  it("anon usa richiesta_stato e scheda_leggi, non email_mascherata né le tabelle", async () => {
    const a = await crea();
    const r = await prendi();
    await db.exec("set role anon");
    try {
      expect((await stato(a.codice)).ok).toBe(true);
      expect((await leggi(r.codice_scheda)).ok).toBe(true);
      await expect(db.query("select email_mascherata('a@b.it')")).rejects.toThrow(/permission denied/);
      await expect(db.query("select codice_scheda from richieste_annuncio")).rejects.toThrow(/permission denied/);
    } finally {
      await db.exec("reset role");
    }
  });
});
