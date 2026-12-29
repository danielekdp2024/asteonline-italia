/**
 * Correzione automatica delle foto (regole foto di Daniele, 28/12/2026): parti senza database né Drive, provate nei test.
 * Il giro vero è in correzione-giro.ts (Mac mini, 05:15); la correzione delle immagini è negli script Python e Haiku di
 * scripts/controllo-foto/correzione/ (prova_v4.sh).
 */
import { ASTA_IN_VENDITA, TERMINE_CREDIBILE } from "../db/repo.js";
import type { StatoFoto } from "../sito/foto.js";

/** Le prime 12 foto PVP di ogni asta: una sola costante, in sito/foto.ts (serve anche all'esportazione). */
export { FOTO_DA_CONTROLLARE_PER_ASTA } from "../sito/foto.js";
import { CATEGORIE_POCHE_FOTO, fotoPerCategoria } from "../sito/foto.js";

/** Le aste con il termine delle offerte entro questi giorni non entrano in coda (Daniele, 29/12/2026 sera, punto 4). */
export const GIORNI_TERMINE = 3;
const poche = `a.categoria in (${CATEGORIE_POCHE_FOTO.map((c) => `'${c}'`).join(", ")})`;
const OBIETTIVO_SQL = `(case when ${poche} then ${fotoPerCategoria("terreni").obiettivo} else ${fotoPerCategoria(null).obiettivo} end)`;
const RISERVA_SQL = `(case when ${poche} then ${fotoPerCategoria("terreni").riserva} else ${fotoPerCategoria(null).riserva} end)`;

/** Un interruttore in pvp_config: acceso solo con il valore esatto «accesa». Assente = spento. */
export function interruttoreAcceso(valore: unknown): boolean {
  return valore === "accesa";
}

/**
 * Due lavori, due interruttori, entrambi nati spenti con la migrazione 0035 (Daniele, 29/12/2026):
 *  - A «correzione_foto_nuove»: corregge e pubblica le foto già scaricate delle aste SENZA foto online;
 *  - B «ripasso_gallerie»: corregge e rifà le gallerie GIÀ online. Le foto presenti nel sito non si toccano finché
 *    Daniele non dà un ok a parte: con acceso solo A il ripasso non parte mai.
 */
export const CHIAVI_INTERRUTTORI = { nuove: "correzione_foto_nuove", ripasso: "ripasso_gallerie" } as const;
export interface Interruttori { nuove: boolean; ripasso: boolean }
export const INTERRUTTORI_SQL = `select chiave, valore from pvp_config where chiave in ('${CHIAVI_INTERRUTTORI.nuove}', '${CHIAVI_INTERRUTTORI.ripasso}')`;
export function leggiInterruttori(righe: { chiave: string; valore: unknown }[]): Interruttori {
  const v = (k: string) => interruttoreAcceso(righe.find((r) => r.chiave === k)?.valore);
  return { nuove: v(CHIAVI_INTERRUTTORI.nuove), ripasso: v(CHIAVI_INTERRUTTORI.ripasso) };
}

/** Un'asta entra nella coda della correzione: senza foto online solo con A, con foto online solo con B. */
export function inCoda(conFotoOnline: boolean, i: Interruttori): boolean {
  return conFotoOnline ? i.ripasso : i.nuove;
}

/**
 * Le aste con foto online, dall'indice pubblico del sito (dati/indice.json: «foto» è il numero di foto online).
 * Indice illeggibile → errore: senza sapere quali aste hanno foto online la coda non si fa.
 */
export function asteConFotoOnline(indice: unknown): number[] {
  const aste = (indice as { aste?: unknown })?.aste;
  if (!Array.isArray(aste) || !aste.length) throw new Error("indice del sito senza aste: non so quali hanno foto online");
  return aste.filter((a) => Number(a?.foto) > 0).map((a) => Number(a.id));
}

/**
 * Aste da passare per prime nel RIPASSO (interruttore B, Daniele 29/12): le 57 con immagini Google o viste dall'alto
 * già online, le 6 con foto uscite online il 28/12 e le 82 della notte del 29/12 senza controllo. Sono tutte gallerie
 * già online: con acceso solo A non entrano in coda; restano qui per quando Daniele accende B.
 */
export const ELENCHI_ASTE_PRIMA = [
  "elenchi/2026-12-28_aste-con-immagini-google-online.txt",
  // le 6 aste con foto uscite online il 28/12 senza controllo (Daniele, 29/12, aggiunta al punto 0)
  "elenchi/2026-12-29_aste-foto-online-non-controllate.txt",
  // le 82 aste con foto uscite online nel giro della notte tra il 28 e il 29/12 senza controllo (Daniele, 29/12)
  "elenchi/2026-12-29_aste-foto-online-notte.txt",
];

/**
 * Coda delle foto da controllare, nell'ordine deciso da Daniele (28/12, punto 8; 29/12): con B acceso prima le aste di
 * ELENCHI_ASTE_PRIMA ($2), poi gli appartamenti con la vendita più vicina, poi il resto, terreni per ultimi.
 * $3 = aste con foto online (asteConFotoOnline), $4 = interruttore A, $5 = interruttore B (inCoda). Solo aste in vendita, con il termine
 * delle offerte oltre GIORNI_TERMINE giorni, e solo le foto PVP che servono (8 + 4 di riserva; terreni e box 3 + 1). Le foto di una stessa asta restano vicine, così la galleria si completa nello
 * stesso giro.
 */
export const CODA_SQL = `
  select i.id, i.id_annuncio, i.ordine, i.drive_file_id, coalesce(a.sigla_provincia, 'XX') provincia, a.categoria,
         to_char(a.data_ora_vendita, 'YYYY-MM-DD') vendita
    from immagini i join aste a on a.id_annuncio = i.id_annuncio
   where i.stato = 'da_controllare' and i.fonte = 'pvp' and i.drive_file_id is not null
     and ${ASTA_IN_VENDITA} and a.dettaglio_completo
     and a.categoria not in ('beni_mobili', 'crediti_societa')
     and a.data_ora_vendita >= (now() at time zone 'Europe/Rome')
     -- solo le foto che servono (fotoNecessarie in sito/foto.ts): 8 con 4 di riserva, terreni e box 3 con 1; una foto di
     -- riserva entra solo al posto di una delle prime da guardare o esclusa (Daniele, 29/12/2026 sera, punto 4)
     and (select count(*) from immagini j where j.id_annuncio = i.id_annuncio and j.fonte = 'pvp'
           and j.drive_file_id is not null and j.ordine < i.ordine)
         < ${OBIETTIVO_SQL} + least(${RISERVA_SQL}, (select count(*) from immagini j where j.id_annuncio = i.id_annuncio
           and j.fonte = 'pvp' and j.drive_file_id is not null and j.ordine < i.ordine and j.stato in ('da_guardare', 'esclusa')))
     -- niente spesa per le aste con il termine delle offerte entro ${GIORNI_TERMINE} giorni (senza termine vale la data della vendita)
     and coalesce(${TERMINE_CREDIBILE}, a.data_ora_vendita) > (now() at time zone 'Europe/Rome') + interval '${GIORNI_TERMINE} days'
     and case when a.id_annuncio = any($3::bigint[]) then $5::boolean else $4::boolean end
   order by (a.id_annuncio = any($2::bigint[]) and $5::boolean) desc,
            case a.categoria when 'residenziale' then 0 when 'terreni' then 2 else 1 end,
            a.data_ora_vendita, i.id_annuncio, i.ordine
   limit $1`;

/** Una riga di esiti.jsonl (correzione_v4.py esiti), per la parte che serve qui. */
export interface Esito {
  id: string;
  stato: "approvata" | "da_guardare" | "esclusa" | "uguale";
  stato_riusato?: string;
  uguale_a?: string;
  dopo?: string | null; // percorso relativo alla cartella del lotto
  fatto?: string[];
  problemi?: string[];
  tentativi?: number;
  figli?: { id: string; stato: string; dopo?: string | null; problemi?: string[] }[];
  /** una chiamata a Haiku non è riuscita (errore dell'API, credito finito): la foto torna «da controllare» */
  errore_api?: boolean;
}

/** Che cosa scrivere nel database per una foto, e quali file caricare su Drive. */
export interface Decisione {
  stato: StatoFoto;
  /** file da caricare come copia corretta (relativo alla cartella del lotto); "originale" = la foto era già pulita */
  copia: string | "originale" | null;
  /** pagina con più foto: un file per ritaglio approvato, in ordine */
  ritagli: string[];
}

/** Nome dei file nella cartella del lotto (stessa regola di correzione_v4.py: «/» → «_», «#» → «_r»). */
export const nomeFile = (id: string) => id.replace(/\//g, "_").replace(/#/g, "_r");

/**
 * Dall'esito della correzione allo stato nel database. Va online solo «approvata»: con la copia corretta, o con
 * l'originale se il controllo non ha trovato nulla da correggere. Una pagina di perizia entra con i soli ritagli
 * approvati; se nessuno lo è, resta «da_guardare». Le foto uguali prendono la decisione della prima.
 */
export function decisione(e: Esito, perId: Map<string, Esito>): Decisione {
  // controllo non finito per un errore dell'API (credito, conto, server): né «da guardare» né online, si rifà
  // al prossimo giro (Daniele, 29/12, punto C5)
  if (e.errore_api) return { stato: "da_controllare", copia: null, ritagli: [] };
  if (e.stato === "uguale") {
    // stessa foto di un'altra foto della STESSA asta: in galleria ne va una sola (Daniele, 29/12/2026, 4655052/01 e /03)
    const asta = (id: string) => id.split("/")[0];
    if (e.uguale_a && asta(e.uguale_a) === asta(e.id)) return { stato: "esclusa", copia: null, ritagli: [] };
    const o = e.uguale_a ? perId.get(e.uguale_a) : undefined;
    return o && o.stato !== "uguale" ? decisione(o, perId) : { stato: "da_controllare", copia: null, ritagli: [] };
  }
  if (e.stato === "esclusa") return { stato: "esclusa", copia: null, ritagli: [] };
  if (e.figli?.length) {
    const ok = e.figli.filter((f) => f.stato === "approvata").map((f) => f.dopo ?? `ritagli/${nomeFile(f.id)}.jpg`);
    return ok.length ? { stato: "approvata", copia: null, ritagli: ok } : { stato: "da_guardare", copia: null, ritagli: [] };
  }
  if (e.stato === "approvata") return { stato: "approvata", copia: e.dopo ?? "originale", ritagli: [] };
  return { stato: "da_guardare", copia: null, ritagli: [] };
}

/**
 * Il motivo per cui la correzione si è fermata (fermo.json scritto dagli script Haiku): «credito» se il conto
 * Anthropic non risponde più (credito finito, limite di spesa del conto, chiave non valida), «tetto» se è il tetto
 * di spesa del giro, null se non si è fermata.
 */
export function motivoFermo(fermo: { motivo?: string } | null): "credito" | "tetto" | null {
  if (!fermo?.motivo) return null;
  return /errore del conto/.test(fermo.motivo) ? "credito" : "tetto";
}

/** Tetti di spesa: per giorno e per mese (Daniele, 29/12/2026 sera: tetto mensile al posto di quello totale). */
export function tettoRimasto(o: { spesaOggi: number; spesaMese: number; tettoGiorno: number; tettoMese: number }): number {
  return Math.max(0, Math.min(o.tettoGiorno - o.spesaOggi, o.tettoMese - o.spesaMese));
}

/**
 * Il giro comincia alle 05:15 e non apre lotti nuovi dopo l'ora limite (ora di Roma, «HH:MM», predefinita 23:30):
 * la notte resta libera per la raccolta. Tra mezzanotte e le 05:00 si è sempre «oltre».
 */
export function oltre(oraLimite: string, adesso = new Date()): boolean {
  const hm = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(adesso);
  return hm >= oraLimite || hm < "05:00";
}
