/**
 * Bozza dell'analisi della perizia per lo staff (area clienti, migrazione 0007).
 *
 * Quando un cliente registrato chiede l'analisi di una perizia, il motore rilegge la perizia con
 * una domanda apposta e prepara le quattro parti concordate. È una BOZZA: la vede solo lo staff,
 * che la corregge e decide se renderla pronta per il cliente. Il cliente non vede mai questo testo.
 *
 * Regole del testo: solo ciò che dicono i documenti, con il rimando alla pagina; nessun consiglio,
 * nessun giudizio di convenienza, nessun nome di debitori, occupanti o creditori.
 *
 * Modello: Claude Opus 5.5 (poche letture a notte, conta la precisione). Si cambia con MODELLO_ANALISI.
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod/v4";
import { contenuto, type DatiAnnuncio, type Perizia } from "./estrazione.js";

export const MODELLO_ANALISI = process.env.MODELLO_ANALISI || "claude-opus-5-5";

/** Versione della bozza: cambia se cambiano le parti o le regole. */
export const VERSIONE_BOZZA = 1;

const parte = (cosa: string) =>
  z
    .string()
    .describe(
      `${cosa} Elenco puntato: una riga per punto, ogni riga inizia con "- " e finisce con il rimando tra parentesi, ` +
        `es. "(perizia, pagina 8)" o "(integrazione, pagina 2)". Se i documenti non dicono nulla su questa parte: ` +
        `una sola riga "- I documenti non riportano informazioni su questo punto."`,
    );

export const BozzaAnalisi = z.object({
  lotto_trovato: z.boolean().describe("false se i documenti descrivono più lotti e non si capisce quale corrisponde a questo annuncio"),
  leggibile: z.boolean().describe("false se i documenti sono quasi del tutto illeggibili"),
  occupazione: parte("Chi occupa l'immobile e con quale titolo (contratti, date, opponibilità), se il perito è entrato."),
  difformita: parte(
    "Difformità edilizie e catastali, abusi, sanabilità dichiarata dal perito, costi indicati, agibilità, conformità degli impianti, ordinanze.",
  ),
  stima: parte(
    "Come il perito è arrivato al valore: metodo, fonti e valori unitari, superfici, detrazioni e abbattimenti, valore finale. " +
      "Se più documenti danno valori diversi (es. perizia e integrazione), riportali tutti con data e motivo.",
  ),
  vincoli_spese: parte(
    "Formalità pregiudizievoli (ipoteche, pignoramenti) e costi di cancellazione indicati, servitù, vincoli, usi civici, " +
      "convenzioni, spese condominiali insolute, parti comuni, quota e diritto in vendita, cosa resta fuori dal lotto.",
  ),
  da_verificare: z
    .array(z.string())
    .describe(
      "Note per lo staff, non per il cliente: incongruenze tra annuncio e documenti (es. dati catastali diversi), " +
        "documenti datati, allegati citati ma non presenti, pagine mancanti o illeggibili, punti ambigui.",
    ),
});
export type BozzaAnalisi = z.infer<typeof BozzaAnalisi>;

const SISTEMA = `Sei un analista di aste immobiliari giudiziarie italiane. Leggi la perizia del tribunale (e le
eventuali integrazioni) e prepara, per il lotto indicato, una bozza in quattro parti che una persona
dello staff rivedrà prima di mostrarla a un cliente. Regole:
- Riporta solo ciò che i documenti dichiarano. Se un dato manca o è ambiguo non stimarlo e non
  dedurlo: scrivi che i documenti non lo riportano, oppure segnalalo in "da_verificare".
- Ogni punto ha il rimando al documento e alla pagina da cui viene.
- Nessun consiglio e nessun giudizio: non dire se conviene, se è un rischio, cosa fare o non fare.
  Niente aggettivi di valutazione ("grave", "ottimo affare", "preoccupante").
- Nessun nome di persone: debitori, occupanti, creditori, familiari. Scrivi "l'esecutato",
  "un terzo", "il creditore". Il nome del perito non serve.
- La stessa perizia può descrivere più lotti: usa i dati dell'annuncio (numero lotto, prezzo base,
  indirizzo, descrizione) per scegliere il lotto giusto. Se non ci riesci, lotto_trovato = false.
- Se un documento è indicato come "accorciato" mancano delle pagine: dillo in "da_verificare".
- Importi in euro come nei documenti. Italiano semplice, frasi brevi. Il testo può avere errori
  di riconoscimento dei caratteri.`;

const RICHIESTA = "Prepara la bozza di analisi della perizia per il lotto di questo annuncio.";

const messaggi = (annuncio: DatiAnnuncio, perizie: Perizia[]): Anthropic.MessageParam[] => [
  { role: "user", content: contenuto(annuncio, perizie, RICHIESTA) },
];

/** Token in ingresso che costerebbe la bozza (conteggio gratuito, nessuna spesa). */
export async function contaTokenAnalisi(client: Anthropic, annuncio: DatiAnnuncio, perizie: Perizia[]): Promise<number> {
  const r = await client.messages.countTokens({ model: MODELLO_ANALISI, system: SISTEMA, messages: messaggi(annuncio, perizie) });
  return r.input_tokens;
}

export interface EsitoBozza {
  bozza: BozzaAnalisi | null;
  /** Perché la risposta si è fermata: "end_turn" se è completa, altrimenti es. "max_tokens" o "refusal". */
  stop: string | null;
  tokenIngresso: number;
  tokenUscita: number;
}

export async function scriviBozza(client: Anthropic, annuncio: DatiAnnuncio, perizie: Perizia[]): Promise<EsitoBozza> {
  const r = await client.messages.parse({
    model: MODELLO_ANALISI,
    max_tokens: 16000,
    system: SISTEMA,
    messages: messaggi(annuncio, perizie),
    output_config: { effort: "high", format: zodOutputFormat(BozzaAnalisi) },
  });
  return {
    bozza: r.stop_reason === "end_turn" ? (r.parsed_output ?? null) : null,
    stop: r.stop_reason,
    tokenIngresso: r.usage.input_tokens,
    tokenUscita: r.usage.output_tokens,
  };
}
