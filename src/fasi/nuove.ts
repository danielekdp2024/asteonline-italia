/**
 * Fase 1 — lettura dell'elenco del PVP: aste nuove e aste cambiate.
 *
 * Ci interessano solo le aste FUTURE: finché c'è tempo per partecipare. Passata la data di
 * vendita l'esperimento esce dal nostro orizzonte; se il bene torna in vendita, il PVP pubblica
 * un annuncio nuovo (nuovo id) che entra come un'asta nuova.
 *
 * Ogni notte, per ogni regione, si scorre l'elenco ordinato per data di vendita decrescente
 * (100 annunci per richiesta) fino ad arrivare a oggi. L'elenco riporta già prezzo, offerta
 * minima e data: così con poche centinaia di richieste si sa
 *   - quali aste sono nuove (non ancora nel database) → si scaricano per intero;
 *   - quali aste note sono cambiate (prezzo, offerta minima, data, esito comparso) → si riapre la scheda;
 *   - quali aste future note NON sono più nell'elenco → si riapre la scheda (rimossa, sospesa…).
 * Il PVP non ha filtri per data né per provincia: si filtra per regione e poi lato nostro.
 */
import { paginaRicerca, provinciaElemento } from "../pvp/ricerca.js";
import type { ElementoRicerca } from "../pvp/schemi.js";
import { isoLocaleRoma } from "../normalizza/stato.js";
import { TIPI_LOTTO } from "../../config/zone.js";
import { controllaTempo, firmaZone, provinciaAmmessa, tipoAmmesso, zoneAttive, type Contesto } from "./contesto.js";

const MAX_PAGINE = 2000;

export interface EsitoElenco {
  /** Annunci futuri nelle nostre zone non ancora nel database. */
  candidati: Map<number, ElementoRicerca>;
  /** Aste già note il cui prezzo, offerta minima, data o esito nell'elenco differisce dal database. */
  cambiate: number[];
  /** Tutti gli annunci futuri visti nell'elenco (per trovare quelli spariti). */
  visti: Set<number>;
  /** true se l'elenco è stato letto per intero in tutte le zone. */
  completo: boolean;
}

/** Stessa data e ora? (l'elenco usa "2026-10-22T14:00:00", il database un timestamp) */
const minuto = (s: string | null | undefined) => (s ?? "").replace(" ", "T").slice(0, 16);
const stessoNumero = (a: unknown, b: unknown) =>
  a == null || b == null ? a == null && b == null : Math.abs(Number(a) - Number(b)) < 0.005;

export function eCambiata(
  el: ElementoRicerca,
  db: { prezzo_base: unknown; offerta_minima: unknown; vendita: string | null; stato?: string | null },
): boolean {
  return (
    !stessoNumero(el.prezzoBaseAsta, db.prezzo_base) ||
    (el.offertaMinima != null && !stessoNumero(el.offertaMinima, db.offerta_minima)) ||
    minuto(el.dataOraVendita) !== minuto(db.vendita) ||
    // l'elenco riporta già un esito (SOSPE, ASDES, AGGIU…) ma da noi l'asta risulta ancora in corso
    (!!el.esito && db.stato === "in_corso")
  );
}

export async function leggiElenco(ctx: Contesto): Promise<EsitoElenco> {
  const candidati = new Map<number, ElementoRicerca>();
  const cambiate = new Set<number>();
  const visti = new Set<number>();
  let completo = true;
  const adesso = isoLocaleRoma().slice(0, 16);
  const fuoriZona = await ctx.repo.fuoriZonaNoti(firmaZone());
  let saltatiFuoriZona = 0;

  for (const zona of zoneAttive()) {
    console.log(`\n📋 ${zona.chiave || "Italia"}: aste con vendita da oggi in poi`);
    let nuoviZona = 0;
    let cambiateZona = 0;
    let finita = false;
    for (let pagina = 0; pagina < MAX_PAGINE; pagina++) {
      controllaTempo(ctx);
      const p = await paginaRicerca(
        ctx.ep,
        { regione: zona.regione || undefined, tipoLotto: TIPI_LOTTO.length === 1 ? TIPI_LOTTO[0] : undefined },
        "dataVendita,desc",
        pagina,
      );
      const future = p.elementi.filter((e) => minuto(e.dataOraVendita) >= adesso);
      const inZona = future.filter(
        (e) => tipoAmmesso(e.tipoLotto) && (provinciaAmmessa(zona, provinciaElemento(e)) || !provinciaElemento(e)),
      );
      const db = await ctx.repo.datiElenco(inZona.map((e) => e.id));
      for (const e of inZona) {
        visti.add(e.id);
        const noto = db.get(e.id);
        if (noto) {
          if (eCambiata(e, noto) && !cambiate.has(e.id)) {
            cambiate.add(e.id);
            cambiateZona++;
          }
        } else if (fuoriZona.has(e.id)) {
          saltatiFuoriZona++;
        } else if (!candidati.has(e.id)) {
          candidati.set(e.id, e);
          nuoviZona++;
        }
      }
      process.stdout.write(`\r   pagina ${pagina + 1}/${p.totalePagine} — nuove: ${nuoviZona}, cambiate: ${cambiateZona}   `);
      if (ctx.limiteNuove && candidati.size >= ctx.limiteNuove) {
        completo = false;
        finita = true;
        break;
      }
      if (p.ultima || future.length < p.elementi.length || !p.elementi.length) {
        finita = true;
        break;
      }
    }
    if (!finita) completo = false;
    console.log("");
  }
  if (saltatiFuoriZona) console.log(`   (saltati ${saltatiFuoriZona} annunci già noti come fuori zona)`);
  return { candidati, cambiate: [...cambiate], visti, completo };
}
