/**
 * Turno comune verso un portale esterno (migrazione 0023): una sola richiesta alla volta in tutto il sistema
 * (giro foto:ag su GitHub e servizio delle perizie sul Mac mini), con almeno `pausaS` secondi tra due richieste.
 * Il lucchetto resta preso finché la richiesta non è finita.
 */
import type { Transazione } from "../db/repo.js";

export class PortaleSpento extends Error {
  constructor(public portale: string) {
    super(`${portale} è spento (interruttore in portali_esterni)`);
  }
}

const dormi = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function conTurno<T>(transazione: Transazione, portale: string, pausaS: number, fn: () => Promise<T>): Promise<T> {
  const esito = await transazione(async (q) => {
    await q(`set local lock_timeout = '180s'`);
    const [r] = await q<{ acceso: boolean; attesa_s: string | number }>(`select acceso, attesa_s from portale_turno($1, $2)`, [portale, pausaS]);
    if (!r?.acceso) throw new PortaleSpento(portale);
    const attesa = Number(r.attesa_s);
    if (attesa > 0) await dormi(attesa * 1000 + Math.random() * 1000);
    // l'ora dell'ultima richiesta si salva anche se la richiesta fallisce: la transazione deve chiudersi con un commit
    try {
      return { ok: true as const, valore: await fn() };
    } catch (errore) {
      return { ok: false as const, errore };
    } finally {
      await q(`select portale_fatto($1)`, [portale]);
    }
  });
  if (!esito.ok) throw esito.errore;
  return esito.valore;
}
