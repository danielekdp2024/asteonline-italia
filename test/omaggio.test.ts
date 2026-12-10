/**
 * Codice omaggio CLUB2026 (migration 0018): crediti «omaggio» che scadono il 31/12/2026, pagamento segnato,
 * pagamento_stato con codice, schede e scadenza per la pagina di ringraziamento.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { SUPABASE_FINTO } from "./supabase-finto.js";

let db: PGlite;
const q = async <T = any>(sql: string, params?: unknown[]) => (await db.query<T>(sql, params as any[])).rows as T[];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_FINTO);
  for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
  }
  await db.exec(`insert into listino (prodotto, nome, prezzo_cent, schede, mesi_validita, ricorrente, attivo)
                 values ('10', 'Pacchetto da 10 schede', 1900, 10, 12, false, true) on conflict do nothing`);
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
