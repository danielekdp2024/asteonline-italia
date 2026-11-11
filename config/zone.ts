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
}

export const ZONE: Zona[] = [
  { regione: "Lazio", province: ["Viterbo", "Roma", "Rieti", "Latina", "Frosinone"] },
];

/** Tipi di lotto da raccogliere (IMMOBILI, MOBILI, CREDITI, AZIENDE, ALTRO). Vuoto = tutti. */
export const TIPI_LOTTO: string[] = [];

/** Giorni dopo la data di vendita in cui un'asta resta "da ricontrollare". */
export const GIORNI_DOPO_VENDITA = 30;

/** Ricontrollo "smart": entro questa finestra (± giorni dalla vendita) ogni notte, altrimenti settimanale. */
export const FINESTRA_CONTROLLO_GIORNALIERO = 30;
export const GIORNI_TRA_CONTROLLI_LONTANI = 7;
