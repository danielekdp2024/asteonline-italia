/**
 * Codice omaggio CLUB2026 (migration 0018): crediti «omaggio» che scadono il 31/12/2026, pagamento segnato,
 * pagamento_stato con codice, schede e scadenza per la pagina di ringraziamento.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { SUPABASE_FINTO } from "./supabase-finto.js";

let db: PGlite;
let n = 0;
let scadenzaVera = "";
const q = async <T = any>(sql: string, params?: unknown[]) => (await db.query<T>(sql, params as any[])).rows as T[];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_FINTO);
  for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
  }
  await db.exec(`insert into listino (prodotto, nome, prezzo_cent, schede, mesi_validita, ricorrente, attivo)
                 values ('10', 'Pacchetto da 10 schede', 1900, 10, 12, false, true) on conflict do nothing`);
  // La scadenza vera del codice è quella delle migrazioni; poi qui la si sposta avanti, altrimenti dal 1° gennaio 2027
  // queste prove (che usano l'orologio vero) fallirebbero tutte e nessuna PR passerebbe più i test.
  const [vera] = await q<{ scade_il: string }>("select scade_il from omaggi where codice = 'CLUB2026'");
  scadenzaVera = new Date(vera.scade_il).toISOString();
  await db.exec("update omaggi set scade_il = '2099-12-31T23:59:00+01:00' where codice = 'CLUB2026'");
}, 60000);

async function pagamento(email: string, omaggio: string | null, scade: string) {
  const [p] = await q<{ id: number; codice: string }>(
    `insert into pagamenti (email, prodotto, importo_cent, fatturazione, consenso_recesso_il, stato, omaggio, pagato_il)
     values ($1, '10', 1900, '{"tipo":"privato"}', now(), 'pagato', $2, now()) returning id, codice`, [email, omaggio]);
  await q(`insert into crediti (email, origine, pagamento_id, schede, valido_dal, scade_il)
           values ($1, $2, $3, 10, now() - interval '1 day', $4::timestamptz)`, [email, omaggio ? "omaggio" : "pacchetto", p.id, scade]);
  return p;
}

describe("CLUB2026", () => {
  it("pagamento_stato riporta codice, schede e scadenza dell'omaggio", async () => {
    const p = await pagamento("amico@libero.it", "CLUB2026", "2099-12-31T23:59:00+01:00");
    const [r] = await q<{ s: any }>("select pagamento_stato($1) s", [p.codice]);
    expect(r.s.stato).toBe("pagato");
    expect(r.s.saldo).toBe(10);
    expect(r.s.omaggio.codice).toBe("CLUB2026");
    expect(r.s.omaggio.schede).toBe(10);
    expect(new Date(r.s.omaggio.scade_il).toISOString()).toBe("2099-12-31T22:59:00.000Z");
  });

  it("le schede omaggio scadute spariscono dal saldo, quelle pagate restano", async () => {
    await pagamento("misto@libero.it", "CLUB2026", "2020-12-31T23:59:00+01:00");
    const p = await pagamento("misto@libero.it", null, "2099-01-01T00:00:00+01:00");
    const [r] = await q<{ s: any }>("select pagamento_stato($1) s", [p.codice]);
    expect(r.s.saldo).toBe(10);
    expect(r.s.omaggio).toBeNull();
  });

  it("l'origine 'omaggio' è ammessa, un'origine sconosciuta no", async () => {
    await expect(q(`insert into crediti (email, origine, schede) values ('x@y.it', 'regalo', 1)`)).rejects.toThrow();
  });
});

// Codice scritto nel modulo del sito (migration 0020, 11/12): Stripe rifiuta i Checkout a 0 €, il servizio chiude l'omaggio
describe("codice promozionale dal modulo", () => {
  const fattura = { tipo: "privato", nome: "Prova", cognome: "Prova", codice_fiscale: "RSSMRA80A01H501U",
                    indirizzo: "Via Roma 1", cap: "00100", comune: "Roma", provincia: "RM", nazione: "IT" };
  const crea = async (promo: string | null, prodotto = "10") =>
    (await q<{ r: any }>("select pagamento_crea($1, $2, $3::jsonb, true, null, null, $4) r",
      [`promo${++n}@libero.it`, prodotto, JSON.stringify(fattura), promo]))[0].r; // un indirizzo per ordine: il codice vale una volta sola per indirizzo (migrazione 0025)

  it("salva il codice normalizzato nel pagamento", async () => {
    const r = await crea(" club2026 ");
    expect(r.ok).toBe(true);
    const [p] = await q<{ codice_promo: string }>("select codice_promo from pagamenti where codice = $1", [r.codice]);
    expect(p.codice_promo).toBe("CLUB2026");
    const senza = await crea(null);
    const [p2] = await q<{ codice_promo: string | null }>("select codice_promo from pagamenti where codice = $1", [senza.codice]);
    expect(p2.codice_promo).toBeNull();
  });

  it("rifiuta codici malformati e codici sull'abbonamento", async () => {
    expect((await crea("CLUB-2026!")).errore).toBe("codice_non_valido");
    await db.exec(`insert into listino (prodotto, nome, prezzo_cent, schede, mesi_validita, ricorrente, attivo)
                   values ('abb', 'Abbonamento', 2900, 10, 1, true, true) on conflict do nothing`);
    expect((await crea("CLUB2026", "abb")).errore).toBe("codice_solo_pacchetti");
  });

  it("pagamento_stato riporta il motivo solo per i codici rifiutati", async () => {
    const r = await crea("CLUB2026");
    await q("update pagamenti set stato = 'errore', errore = 'codice_gia_usato' where codice = $1", [r.codice]);
    expect((await q<{ s: any }>("select pagamento_stato($1) s", [r.codice]))[0].s.motivo).toBe("codice_gia_usato");
    await q("update pagamenti set errore = 'Stripe 400: dettaglio interno' where codice = $1", [r.codice]);
    expect((await q<{ s: any }>("select pagamento_stato($1) s", [r.codice]))[0].s.motivo).toBeNull();
  });
});


// Migration 0021 (11/12): codici nella tabella omaggi, al massimo 3 schede, niente fatturazione con un codice valido
describe("omaggio senza fatturazione", () => {
  const crea = async (promo: string | null, fatturazione: object, prodotto = "10") =>
    (await q<{ r: any }>("select pagamento_crea($1, $2, $3::jsonb, true, null, null, $4) r",
      [`senzafattura${++n}@libero.it`, prodotto, JSON.stringify(fatturazione), promo]))[0].r;

  it("omaggio_info: valido con schede e scadenza, poi non valido se sconosciuto o scaduto", async () => {
    const [a] = await q<{ r: any }>("select omaggio_info('club2026') r");
    expect(a.r).toMatchObject({ ok: true, valido: true, codice: "CLUB2026", schede: 3 });
    expect(scadenzaVera).toBe("2026-12-31T22:59:00.000Z"); // la scadenza scritta dalle migrazioni: nessuna la cambia
    expect(new Date(a.r.scade_il).toISOString()).toBe("2099-12-31T22:59:00.000Z");
    expect((await q<{ r: any }>("select omaggio_info('NONESISTE') r"))[0].r).toEqual({ ok: true, valido: false });
    await q("insert into omaggi (codice, schede, scade_il) values ('VECCHIO', 3, now() - interval '1 day')");
    expect((await q<{ r: any }>("select omaggio_info('VECCHIO') r"))[0].r.valido).toBe(false);
  });

  it("con codice valido niente dati di fattura: importo 0 e fatturazione vuota", async () => {
    const r = await crea("CLUB2026", {});
    expect(r.ok).toBe(true);
    const [p] = await q<{ importo_cent: number; fatturazione: object }>("select importo_cent, fatturazione from pagamenti where codice = $1", [r.codice]);
    expect(p.importo_cent).toBe(0);
    expect(p.fatturazione).toEqual({});
    const conDati = await crea("CLUB2026", { tipo: "privato", nome: "Mario" });
    const [p2] = await q<{ fatturazione: object }>("select fatturazione from pagamenti where codice = $1", [conDati.codice]);
    expect(p2.fatturazione).toEqual({});
  });

  it("senza codice o con codice non valido la fatturazione resta obbligatoria", async () => {
    expect((await crea(null, {})).ok).toBe(false);
    expect((await crea("VECCHIO", {})).errore).toBe("codice_non_valido");
    expect((await crea("SCONOSCIUTO", {})).errore).toBe("codice_non_valido");
  });
});
