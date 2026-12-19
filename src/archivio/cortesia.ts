/**
 * Comportamento gentile verso Aste Giudiziarie e Fallco (Daniele, 19/12/2026), dal database locale dell'archivio:
 * una richiesta alla volta, almeno `pausa_s` secondi fra due richieste allo stesso portale (8 s), tetto del giorno
 * (1.500), niente richieste nella fascia di fermo (01:00–06:30, ora di Roma), interruttore e autorizzazione.
 * Ogni richiesta conta, anche se fallisce. Nessun ritentativo: chi chiama salta il file e va avanti, o si ferma.
 */
import type { ArchivioDb, Portale } from "./db.js";

const fmt = (opz: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", ...opz });
export const giornoRoma = (ms: number) => fmt({ year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
export const oraRoma = (ms: number) => fmt({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(ms);

/** Dentro la fascia di fermo [da, a) (anche a cavallo della mezzanotte)? */
export function inFermo(da: string | null, a: string | null, ora: string): boolean {
  if (!da || !a) return false;
  return da <= a ? ora >= da && ora < a : ora >= da || ora < a;
}

export class FermoRegola extends Error {}

export class Cortesia {
  constructor(
    private db: ArchivioDb,
    private p: Portale,
    private adesso: () => number = Date.now,
    private dormi: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
    private scarto: () => number = () => Math.random() * 1500,
  ) {}

  /** Si può fare una richiesta ora? (autorizzazione, interruttore, fascia, tetto) */
  puo(): { puo: boolean; motivo: string; richieste: number; tetto: number | null } {
    const r = this.db.portale(this.p);
    const oggi = giornoRoma(this.adesso());
    const richieste = r.giorno === oggi ? r.richieste_giorno : 0;
    const out = (puo: boolean, motivo: string) => ({ puo, motivo, richieste, tetto: r.tetto_giorno });
    if (this.db.autorizzazione(this.p).stato === "negata") return out(false, "autorizzazione negata");
    if (!r.acceso) return out(false, `interruttore spento: ${r.motivo ?? ""}`);
    if (inFermo(r.fermo_da, r.fermo_a, oraRoma(this.adesso()))) return out(false, `fascia senza richieste (${r.fermo_da}–${r.fermo_a})`);
    if (r.tetto_giorno != null && richieste >= r.tetto_giorno) return out(false, `tetto del giorno raggiunto (${richieste} su ${r.tetto_giorno})`);
    return out(true, "ok");
  }

  /** Una richiesta: aspetta il suo turno, la conta, la fa. Se le regole non lo permettono: FermoRegola. */
  async richiesta<T>(fn: () => Promise<T>): Promise<T> {
    const l = this.puo();
    if (!l.puo) throw new FermoRegola(l.motivo);
    const r = this.db.portale(this.p);
    const attesa = r.ultima_richiesta_ms ? r.ultima_richiesta_ms + r.pausa_s * 1000 - this.adesso() : 0;
    if (attesa > 0) await this.dormi(attesa + this.scarto());
    const ora = this.adesso();
    const oggi = giornoRoma(ora);
    this.db.db.prepare(`update portali set ultima_richiesta_ms = ?,
                          richieste_giorno = case when giorno = ? then richieste_giorno + 1 else 1 end, giorno = ? where portale = ?`)
      .run(ora, oggi, oggi, this.p);
    return fn();
  }
}
