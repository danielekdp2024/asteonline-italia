/**
 * Seconda lettura, piccola e separata (PR 4 della Scheda Analisi, 21/12/2026): la pagina della perizia in cui sta ogni
 * punto di attenzione, e le formalità che la vendita cancella (ipoteche, pignoramenti, sequestri).
 *
 * Perché non sono due campi della scheda estesa: lo schema della scheda estesa è al limite dell'API. Il 21/12/2026 anche
 * UN solo campo di testo in più è stato rifiutato («compiled grammar is too large»). Qui lo schema è piccolo e, se questa
 * lettura fallisce, la Scheda Analisi esce comunque: senza pagine e senza cancellazioni.
 *
 * La citazione serve solo al controllo: chi chiama verifica che quelle parole stiano davvero nella pagina indicata e
 * scarta le pagine che non tornano. Non va mai stampata (può contenere nomi).
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod/v4";
import { MODELLO_PERIZIE } from "./estrazione.js";

export const ARGOMENTI = [
  "occupazione",
  "conformità catastale",
  "conformità urbanistica",
  "costi di regolarizzazione",
  "formalità che restano",
  "spese condominiali",
  "agibilità",
  "valore di stima",
] as const;

export const PagineEFormalita = z.object({
  pagine: z.array(z.object({
    argomento: z.enum(ARGOMENTI),
    file: z.number().describe("numero del file (1 se il file è uno solo)"),
    pagina: z.number().describe('il numero N del marcatore "=== pagina N ===" che precede il dato'),
    citazione: z.string().describe("da 5 a 12 parole consecutive copiate TALI E QUALI da quella pagina, nel punto in cui sta il dato"),
  })),
  formalita_da_cancellare: z.array(z.object({
    tipo: z.enum(["ipoteca volontaria", "ipoteca giudiziale", "ipoteca legale", "pignoramento", "sequestro"]),
    importo_euro: z.number().describe("per le ipoteche il totale iscritto, 0 se non indicato; 0 per pignoramenti e sequestri"),
  })),
});
export type PagineEFormalita = z.infer<typeof PagineEFormalita>;

const SISTEMA_PAGINE = `Sei un analista di aste immobiliari giudiziarie italiane. Ricevi una perizia del tribunale, divisa
in pagine da righe "=== pagina N ===", e alcuni dati già estratti da quella perizia per un lotto.
1) Per ogni dato dell'elenco trova la pagina in cui la perizia lo riporta: la pagina della risposta del perito, non quella
   dell'indice, del quesito o di un riepilogo. Se il dato è in più pagine, la prima in cui è scritto per esteso. Copia una
   breve citazione letterale da quella pagina. Se non trovi il dato, non metterlo: meglio niente che una pagina sbagliata.
2) Elenca ipoteche, pignoramenti e sequestri sul lotto che vengono cancellati con il decreto di trasferimento: solo tipo e
   importo iscritto. Una riga per formalità. Mai nomi di creditori, debitori o professionisti. Elenco vuoto se la perizia
   non le riporta.
Usa solo quello che c'è scritto. Il testo può avere errori di riconoscimento.`;

export interface FilePerizia { nome: string; testo: string }

export interface EsitoPagine {
  dati: PagineEFormalita | null;
  stop: string | null;
  tokenIngresso: number;
  tokenUscita: number;
}

export async function leggiPagine(
  client: Anthropic,
  lotto: string | null,
  file: FilePerizia[],
  datiEstratti: Record<string, string>,
): Promise<EsitoPagine> {
  const blocchi: Anthropic.ContentBlockParam[] = file.map((f, i) => ({
    type: "text" as const,
    text: `=== Perizia: file ${i + 1} di ${file.length} ===\n${f.testo}`,
  }));
  const elenco = Object.entries(datiEstratti).map(([k, v]) => `- ${k}: ${v}`).join("\n");
  blocchi.push({ type: "text", text: `Lotto: ${lotto ?? "unico"}\nDati già estratti, di cui serve la pagina:\n${elenco}` });
  const r = await client.messages.parse({
    model: MODELLO_PERIZIE,
    max_tokens: 4000,
    system: SISTEMA_PAGINE,
    messages: [{ role: "user", content: blocchi }],
    output_config: { format: zodOutputFormat(PagineEFormalita) },
  });
  return {
    dati: r.stop_reason === "end_turn" ? (r.parsed_output ?? null) : null,
    stop: r.stop_reason,
    tokenIngresso: r.usage.input_tokens,
    tokenUscita: r.usage.output_tokens,
  };
}
