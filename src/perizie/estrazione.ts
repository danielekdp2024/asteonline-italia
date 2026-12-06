/**
 * Lettura di una perizia con l'AI (Claude): compila una scheda fissa con le caratteristiche
 * dell'immobile. Una sola chiamata per asta; la perizia arriva come testo oppure, se è una
 * scansione o ha un testo illeggibile, come PDF (Claude lo legge come immagine).
 *
 * Modello: Claude Haiku 5.5, scelto per costo (prova su 50 aste di Roma, 11/11/2026).
 * Si può cambiare con la variabile MODELLO_PERIZIE.
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod/v4";

export const MODELLO_PERIZIE = process.env.MODELLO_PERIZIE || "claude-haiku-5-5";

/** Versione della scheda: se cambia, le aste lette con una versione precedente si rileggono. */
export const VERSIONE_SCHEDA = 2;

const n = z.number().nullable();
const s = z.string().nullable();

const Unita = z.object({
  tipologia: z.string().describe("appartamento, villa, villino, box, posto auto, cantina, magazzino, negozio, ufficio, terreno, altro"),
  vani_catastali: n.describe("consistenza catastale in vani"),
  camere_da_letto: n,
  bagni: n,
  locali: n.describe("vani abitabili (soggiorno, cucina, camere…), senza bagni e disimpegni"),
  mq: n.describe("superficie commerciale/convenzionale; se manca la lorda, poi la netta"),
  mq_tipo: z.enum(["commerciale", "lorda", "netta", "calpestabile"]).nullable(),
  piano: s.describe('"terra", "seminterrato", "1", "2", … oppure più livelli es. "T-1"'),
  ascensore: z.boolean().nullable(),
});

export const SchedaPerizia = z.object({
  lotto_trovato: z
    .boolean()
    .describe("false se la perizia descrive più lotti e non si riesce a capire quale corrisponde a questo annuncio"),
  nota_lotto: s.describe("come hai riconosciuto il lotto, o perché non ci sei riuscito"),
  unita: z.array(Unita).describe("le unità del lotto di QUESTO annuncio; la prima è l'abitazione principale, se c'è"),
  stato_occupazione: z.enum(["libero", "occupato dal debitore", "locato a terzi", "occupato senza titolo", "altro"]).nullable(),
  stato_occupazione_nota: s,
  abusi: z.boolean().nullable().describe("true se ci sono abusi o difformità edilizie/catastali"),
  abusi_nota: s.describe("breve: cosa, se sanabili"),
  costo_regolarizzazione_euro: n,
  spese_condominiali_insolute_euro: n,
  anno_costruzione: n,
  classe_energetica: s,
  stato_manutenzione: z.enum(["ottimo", "buono", "discreto", "scadente", "da ristrutturare"]).nullable(),
  pertinenze: z.array(z.string()).describe("balcone, terrazzo, giardino, corte, cantina, box, posto auto, soffitta…"),
  valore_stima_euro: n.describe(
    "valore di stima FINALE del lotto indicato dal perito (quello proposto come base d'asta, dopo eventuali abbattimenti); null se non c'è",
  ),
  valore_mercato_euro: n.describe("valore di mercato prima degli abbattimenti, se la perizia lo distingue"),
  riscaldamento: s.describe('breve, es. "autonomo a gas, radiatori", "stufa a pellet", "assente"'),
  piani_edificio: n.describe("numero di piani fuori terra dell'edificio"),
  descrizione: z
    .string()
    .describe(
      "4-6 frasi oggettive per il pubblico: tipo di immobile, posizione e contesto, superficie e locali, stato e dotazioni, occupazione. Se un dato manca non citarlo (mai frasi come \"non indicato\"). Niente giudizi di convenienza, niente consigli, niente nomi o dati personali di debitori o occupanti.",
    ),
  sintesi: z.string().describe("2-3 frasi per un acquirente: cos'è, dove, condizioni, punti di attenzione"),
  leggibile: z.boolean().describe("false se la perizia è quasi del tutto illeggibile"),
});
export type SchedaPerizia = z.infer<typeof SchedaPerizia>;

const SISTEMA = `Sei un analista di aste immobiliari giudiziarie italiane. Leggi la perizia del tribunale
e compila la scheda del lotto indicato. Regole:
- Usa solo quello che c'è scritto. Se un dato manca o è ambiguo, metti null: non stimare, non inventare.
- La stessa perizia può descrivere più lotti: usa i dati dell'annuncio (numero lotto, prezzo base,
  indirizzo, descrizione) per scegliere il lotto giusto. Se non ci riesci, lotto_trovato = false.
- Se il lotto ha più unità (es. appartamento + box), mettile tutte in "unita", l'abitazione per prima.
- Se una perizia è indicata come "accorciata", mancano delle pagine: se il dato non c'è, metti null.
- Numeri come numeri (es. 85.5, 3200), senza simboli. Il testo può avere errori di riconoscimento.`;

export interface DatiAnnuncio {
  id: number;
  lotto: string | null;
  prezzoBase: number | null;
  comune: string | null;
  indirizzo: string | null;
  descrizione: string | null;
}

export type Perizia = { nome: string; nota?: string } & ({ tipo: "testo"; testo: string } | { tipo: "pdf"; pdf: Buffer });

export interface EsitoLettura {
  scheda: SchedaPerizia | null;
  stop: string | null;
  tokenIngresso: number;
  tokenUscita: number;
}

/** Messaggio per Claude: le perizie (testo o PDF), i dati dell'annuncio e la richiesta finale. */
export function contenuto(
  annuncio: DatiAnnuncio,
  perizie: Perizia[],
  richiesta = "Compila la scheda del lotto di questo annuncio.",
): Anthropic.ContentBlockParam[] {
  const intestazione =
    `Annuncio ${annuncio.id}` +
    (annuncio.lotto ? ` — lotto ${annuncio.lotto}` : "") +
    (annuncio.prezzoBase != null ? ` — prezzo base € ${annuncio.prezzoBase}` : "") +
    `\nComune: ${annuncio.comune ?? "?"} — indirizzo: ${annuncio.indirizzo ?? "?"}` +
    `\nDescrizione nell'annuncio: ${annuncio.descrizione ?? "(nessuna)"}`;

  const blocchi: Anthropic.ContentBlockParam[] = [];
  for (const p of perizie) {
    const nota = p.nota ? ` (${p.nota})` : "";
    if (p.tipo === "pdf") {
      blocchi.push({
        type: "document",
        title: p.nome + nota,
        source: { type: "base64", media_type: "application/pdf", data: p.pdf.toString("base64") },
      });
    } else {
      blocchi.push({ type: "text", text: `=== Perizia: ${p.nome}${nota} ===\n${p.testo}` });
    }
  }
  blocchi.push({ type: "text", text: `${intestazione}\n\n${richiesta}` });
  return blocchi;
}

/** Token in ingresso che costerebbe la lettura (conteggio gratuito, nessuna spesa). */
export async function contaToken(client: Anthropic, annuncio: DatiAnnuncio, perizie: Perizia[]): Promise<number> {
  const r = await client.messages.countTokens({
    model: MODELLO_PERIZIE,
    system: SISTEMA,
    messages: [{ role: "user", content: contenuto(annuncio, perizie) }],
  });
  return r.input_tokens;
}

export async function leggiPerizia(client: Anthropic, annuncio: DatiAnnuncio, perizie: Perizia[]): Promise<EsitoLettura> {
  const r = await client.messages.parse({
    model: MODELLO_PERIZIE,
    max_tokens: 16000,
    system: SISTEMA,
    messages: [{ role: "user", content: contenuto(annuncio, perizie) }],
    output_config: { format: zodOutputFormat(SchedaPerizia) },
  });
  return {
    scheda: r.stop_reason === "end_turn" ? (r.parsed_output ?? null) : null,
    stop: r.stop_reason,
    tokenIngresso: r.usage.input_tokens,
    tokenUscita: r.usage.output_tokens,
  };
}

/** Unità principale: la prima abitazione, altrimenti la prima unità. */
export function unitaPrincipale(s: SchedaPerizia) {
  const abitazione = /appart|vill|casa|abitaz|attico|mansard|loft/i;
  return s.unita.find((u) => abitazione.test(u.tipologia)) ?? s.unita[0] ?? null;
}
