/**
 * Quali perizie legge l'AI in automatico ogni notte (decisione del 12/11/2026).
 *
 * Automatico: abitazioni (anche con pertinenze nello stesso lotto: box, cantina, magazzino),
 * negozi e uffici. Ogni lotto si valuta da solo.
 * A richiesta (comando --leggi-aste, poi pulsante sul sito): box/posti auto/cantine/magazzini
 * da soli, capannoni e industriale, terreni (anche edificabili), alberghi e il resto, e i negozi/uffici
 * di procedure con PIÙ di SOGLIA_LOTTI_COMMERCIALI lotti commerciali (es. centri commerciali).
 */
import { PER_TIPOLOGIA } from "./tassonomia.js";

/** Tipologie PVP di abitazione: un lotto che ne contiene una si legge sempre. */
export const TIPOLOGIE_ABITAZIONE = Object.entries(PER_TIPOLOGIA)
  .filter(([, c]) => c === "residenziale")
  .map(([t]) => t);

/** Negozi e uffici: si leggono, salvo procedure con troppi lotti commerciali. */
export const TIPOLOGIE_NEGOZI_UFFICI = ["NEGOZIO", "NEGOZI_BOTTEGHE", "UFFICIO", "UFFICI_E_STUDI"];

/** Oltre questo numero di lotti di negozi/uffici nella stessa procedura, lettura solo a richiesta. */
export const SOGLIA_LOTTI_COMMERCIALI = 5;

/**
 * Per gli annunci senza tipologia chiara (categoria "altro"): parole della descrizione che indicano
 * un'abitazione o un negozio/ufficio (espressione regolare di Postgres, senza distinzione maiuscole).
 */
export const PAROLE_DA_LEGGERE =
  "\\m(appartament|abitazion|villa|villin|attico|mansard|negozi|locale commerciale|ufficio|uffici)";

/**
 * Tetto di lunghezza per asta: oltre ~100.000 token il prezzo del modello quintuplica.
 * Le perizie più lunghe si accorciano (prime pagine + pagine che citano il lotto).
 */
export const MAX_TOKEN_PERIZIA = 90_000;
