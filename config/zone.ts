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

export const ZONE: Zona[] = [
  { regione: "Lazio", province: ["Viterbo", "Roma", "Rieti", "Latina", "Frosinone"] },
  { regione: "Lombardia", province: "*", sulSito: false }, // in caricamento dal 02/12/2026
];

/** Tipi di lotto da raccogliere (IMMOBILI, MOBILI, CREDITI, AZIENDE, ALTRO). Vuoto = tutti. */
export const TIPI_LOTTO: string[] = [];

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
