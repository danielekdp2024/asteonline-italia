import { readFileSync } from "node:fs";

/**
 * Zone da raccogliere.
 *
 * Il PVP filtra solo per REGIONE (non per provincia): per ogni regione elencata
 * il motore scarica l'elenco e tiene solo le province indicate.
 *
 * - Per aggiungere una provincia: aggiungi la sigla nella regione giusta.
 * - Per prendere tutta una regione: province: "*".
 * - Per tutta Italia: TUTTA_ITALIA = true (le regioni sotto vengono ignorate).
 */
export const TUTTA_ITALIA = false;

export interface Zona {
  /** Nome della regione esattamente come lo usa il PVP (es. "Lazio", "Emilia-Romagna"). */
  regione: string;
  /** Nomi delle province come compaiono nel campo indirizzo.provincia del PVP, oppure "*". */
  province: string[] | "*";
  /**
   * Se le aste della regione vanno sul sito. Default: sì.
   * Una regione nuova si raccoglie con `sulSito: false` finché il primo caricamento non è completo;
   * poi si toglie e la regione compare sul sito alla raccolta successiva.
   */
  sulSito?: boolean;
}

/**
 * Avanzamento regione per regione (config/regioni.json, aggiornato dal ciclo automatico):
 * le regioni pubblicate vanno sul sito, quella in caricamento si raccoglie ma resta fuori dal sito.
 */
export interface Avanzamento {
  pubblicate: string[];
  inCaricamento: string | null;
  coda: string[];
  completata: string | null; // data in cui l'ultima regione è stata pubblicata
  ultimoControllo: string;
  nota?: string;
}
export const FILE_AVANZAMENTO = new URL("./regioni.json", import.meta.url);
export function leggiAvanzamento(): Avanzamento {
  return JSON.parse(readFileSync(FILE_AVANZAMENTO, "utf8"));
}
export function zoneDaAvanzamento(a: Avanzamento): Zona[] {
  return [
    ...a.pubblicate.map((regione) => ({ regione, province: "*" as const })),
    ...(a.inCaricamento ? [{ regione: a.inCaricamento, province: "*" as const, sulSito: false }] : []),
  ];
}

export const ZONE: Zona[] = zoneDaAvanzamento(leggiAvanzamento());

/** Tipi di lotto da raccogliere (IMMOBILI, MOBILI, CREDITI, AZIENDE, ALTRO). Vuoto = tutti. */
export const TIPI_LOTTO: string[] = ["IMMOBILI"]; // dal 03/12/2026: solo immobili (il sito mostra solo quelli)

/**
 * Orizzonte: si seguono solo le aste con la data di vendita ancora da venire.
 * Passata la data, l'esperimento non interessa più; un eventuale nuovo esperimento
 * di vendita è un annuncio nuovo e viene raccolto come asta nuova.
 *
 * Ogni notte l'elenco del PVP dice quali aste sono cambiate (prezzo, offerta minima, data):
 * di quelle si riapre la scheda. Come rete di sicurezza (documenti aggiunti, sospensioni…)
 * la scheda di ogni asta futura si riapre comunque almeno ogni GIORNI_TRA_CONTROLLI giorni.
 */
export const GIORNI_TRA_CONTROLLI = 7;
