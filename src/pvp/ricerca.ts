/**
 * Elenco aste dal PVP: POST {ricerca}/ricerca/vendite
 *
 * Corpo catturato da una ricerca reale sul sito (09/11/2026):
 *   {"tipoLotto":"IMMOBILI","categoriaBene":[],"flagRicerca":1,
 *    "nazione":"Italia","regione":"Lazio","localita":"Viterbo","indirizzo":""}
 * flagRicerca: 0 = raggio d'azione, 1 = ricerca geografica.
 * Il PVP NON filtra per provincia né per data: si filtra per regione e poi lato nostro.
 */
import { postJson } from "./client.js";
import type { Endpoint } from "./discovery.js";
import { ElementoRicerca, PaginaRicerca, valida } from "./schemi.js";

export type Ordinamento = "dataPubblicazione,desc" | "dataVendita,desc" | "dataVendita,asc";

export interface FiltroRicerca {
  regione?: string;
  tipoLotto?: string;
}

export const DIMENSIONE_PAGINA = 100;

export interface Pagina {
  elementi: ElementoRicerca[];
  numero: number;
  totalePagine: number;
  totaleElementi: number;
  ultima: boolean;
}

export async function paginaRicerca(
  ep: Endpoint,
  filtro: FiltroRicerca,
  ordinamento: Ordinamento,
  pagina: number,
): Promise<Pagina> {
  const corpo: Record<string, unknown> = { flagRicerca: 1, categoriaBene: [] };
  if (filtro.tipoLotto) corpo.tipoLotto = filtro.tipoLotto;
  if (filtro.regione) {
    corpo.nazione = "Italia";
    corpo.regione = filtro.regione;
  }
  const sort: string[] = [ordinamento];
  if (ordinamento.startsWith("dataVendita")) sort.push(ordinamento.replace("dataVendita", "orarioVendita"));
  sort.push("id,desc"); // ordinamento stabile tra le pagine

  const raw = await ep.usa((e) => {
    const qs = new URLSearchParams({ language: "it", page: String(pagina), size: String(DIMENSIONE_PAGINA) });
    for (const s of sort) qs.append("sort", s);
    return postJson(`${e.ricerca}/ricerca/vendite?${qs}`, corpo);
  });
  const p = valida(PaginaRicerca, raw, `ricerca pagina ${pagina}`);
  const elementi = p.body.content.map((x, i) => valida(ElementoRicerca, x, `ricerca pagina ${pagina}, elemento ${i}`));
  return {
    elementi,
    numero: p.body.number,
    totalePagine: p.body.totalPages,
    totaleElementi: p.body.totalElements,
    ultima: p.body.last,
  };
}

/** Provincia dell'annuncio come la scrive il PVP nell'elenco (es. "Viterbo"). */
export function provinciaElemento(e: ElementoRicerca): string | null {
  return e.indirizzo?.provincia?.trim() || e.indirizzo?.descProvincia?.trim() || null;
}
