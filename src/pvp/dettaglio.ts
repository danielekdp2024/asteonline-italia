/**
 * Scheda di dettaglio, storico del lotto e download degli allegati.
 *   GET {vendite}/vendite/{idAnnuncio}
 *   GET {vendite}/vendite/lotti/{idLotto}/vendite-precedenti
 *   GET {bucketsHost}{linkAllegato}
 */
import { ErroreNonTrovato, getBinario, getJson } from "./client.js";
import type { Endpoint } from "./discovery.js";
import { Dettaglio, RispostaDettaglio, RispostaStorico, valida } from "./schemi.js";

export interface SchedaPvp {
  dettaglio: Dettaglio;
  raw: unknown;
}

/** Restituisce null se l'annuncio non esiste più sul PVP. */
export async function scaricaDettaglio(ep: Endpoint, idAnnuncio: number): Promise<SchedaPvp | null> {
  let raw: unknown;
  try {
    raw = await ep.usa((e) => getJson(`${e.vendite}/vendite/${idAnnuncio}`));
  } catch (err) {
    if (err instanceof ErroreNonTrovato) return null;
    throw err;
  }
  const r = valida(RispostaDettaglio, raw, `dettaglio ${idAnnuncio}`);
  if (r.body == null) return null;
  return { dettaglio: valida(Dettaglio, r.body, `dettaglio ${idAnnuncio}`), raw: r.body };
}

export async function scaricaStorico(ep: Endpoint, idLotto: number): Promise<Dettaglio[]> {
  let raw: unknown;
  try {
    raw = await ep.usa((e) => getJson(`${e.vendite}/vendite/lotti/${idLotto}/vendite-precedenti`));
  } catch (err) {
    if (err instanceof ErroreNonTrovato) return [];
    throw err;
  }
  const r = valida(RispostaStorico, raw, `storico lotto ${idLotto}`);
  return (r.body ?? []).map((x, i) => valida(Dettaglio, x, `storico lotto ${idLotto}, voce ${i}`));
}

/** URL pubblico di un allegato (lo spazio nel nome file va codificato). */
export function urlAllegato(bucketsHost: string, linkAllegato: string): string {
  const [percorso, query] = linkAllegato.split("?");
  const codificato = percorso
    .split("/")
    .map((seg) => encodeURIComponent(decodificaSicura(seg)))
    .join("/");
  return `${bucketsHost.replace(/\/$/, "")}${codificato}${query ? `?${query}` : ""}`;
}

/** Un nome file può contenere un "%" letterale (es. "sconto 20%.pdf"): in quel caso resta com'è. */
function decodificaSicura(seg: string): string {
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

export async function scaricaAllegato(ep: Endpoint, linkAllegato: string): Promise<Buffer> {
  const e = await ep.ottieni();
  return getBinario(urlAllegato(e.bucketsHost, linkAllegato));
}
