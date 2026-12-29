/**
 * Seconda lettura, piccola e separata: la pagina della perizia in cui sta ogni punto di attenzione della Scheda Analisi
 * (Daniele, 21/12/2026). FUNZIONE SPENTA finché il servizio non la accende (asteonline-abbinamento, servizio/pagine_perizia.py).
 *
 * Perché non è un campo della scheda estesa: quello schema è al limite dell'API. Il 21/12/2026 anche UN solo campo di
 * testo in più è stato rifiutato («compiled grammar is too large»). Qui lo schema è piccolo e, se questa lettura fallisce,
 * la Scheda Analisi esce comunque, senza pagine.
 *
 * La citazione serve solo al controllo e NON ESCE DA QUESTO FILE: `pagineVerificate` tiene una pagina solo se quelle
 * parole stanno davvero nella pagina indicata, e restituisce argomento, file e pagina. La citazione può contenere nomi:
 * non va nel PDF, nei registri, nel database né nella risposta al servizio.
 *
 * La pagina è quella del FILE (la N-esima pagina del PDF), non il numero stampato sul foglio: nel PDF della Scheda si
 * scrive «pag. N del file della perizia».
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
] as const;
export type Argomento = (typeof ARGOMENTI)[number];

export const PaginePerizia = z.object({
  pagine: z.array(z.object({
    argomento: z.enum(ARGOMENTI),
    file: z.number().describe("numero del file (1 se il file è uno solo)"),
    pagina: z.number().describe('il numero N del marcatore "=== pagina N ===" che precede il dato'),
    citazione: z.string().describe("da 5 a 12 parole consecutive copiate TALI E QUALI da quella pagina, nel punto in cui sta il dato"),
  })),
});
export type PaginePerizia = z.infer<typeof PaginePerizia>;

const SISTEMA_PAGINE = `Sei un analista di aste immobiliari giudiziarie italiane. Ricevi una perizia del tribunale, divisa
in pagine da righe "=== pagina N ===", e alcuni dati già estratti da quella perizia per un lotto.
Per ogni dato dell'elenco trova la pagina in cui la perizia lo riporta: la pagina della risposta del perito, non quella
dell'indice, del quesito o di un riepilogo. Se il dato è in più pagine, la prima in cui è scritto per esteso. Copia una
breve citazione letterale da quella pagina. Se non trovi il dato, non metterlo: meglio niente che una pagina sbagliata.
Usa solo quello che c'è scritto. Il testo può avere errori di riconoscimento.`;

/** Una pagina del file: `n` è il numero della pagina nel PDF (la prima è 1), anche quando se ne manda solo una parte. */
export interface PaginaFile { n: number; testo: string }
export interface FilePerizia { pagine: PaginaFile[] }
export interface PaginaTrovata { argomento: Argomento; file: number; pagina: number }

export interface EsitoPagine {
  pagine: PaginaTrovata[];
  /** pagine indicate dal modello e scartate perché la citazione non sta nella pagina indicata */
  scartate: number;
  stop: string | null;
  tokenIngresso: number;
  tokenUscita: number;
}

export const TETTO_TOKEN = 6000;

export const testoConPagine = (f: FilePerizia): string => f.pagine.map((p) => `=== pagina ${p.n} ===\n${p.testo}`).join("\n");

/** Confronto senza maiuscole, accenti, punteggiatura e a capo: così un a capo o un accento letto male non scarta la pagina. */
export function normalizza(t: string): string {
  return t.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
}

/** Tiene solo le pagine la cui citazione (almeno 4 parole) sta davvero nella pagina indicata. Una pagina per argomento. */
export function pagineVerificate(risposta: PaginePerizia, file: FilePerizia[]): { pagine: PaginaTrovata[]; scartate: number } {
  const viste = new Set<string>();
  const pagine: PaginaTrovata[] = [];
  let scartate = 0;
  for (const x of risposta.pagine) {
    const pagina = file[x.file - 1]?.pagine.find((p) => p.n === x.pagina);
    const citazione = normalizza(x.citazione ?? "");
    const buona = !!pagina && citazione.split(" ").length >= 4 && normalizza(pagina.testo).includes(citazione);
    if (!buona || viste.has(x.argomento)) {
      if (!buona) scartate++;
      continue;
    }
    viste.add(x.argomento);
    pagine.push({ argomento: x.argomento, file: x.file, pagina: x.pagina });
  }
  return { pagine, scartate };
}

export async function leggiPagine(
  client: Anthropic,
  lotto: string | null,
  file: FilePerizia[],
  datiEstratti: Partial<Record<Argomento, string>>,
): Promise<EsitoPagine> {
  const chiesti = Object.entries(datiEstratti).filter(([k, v]) => (ARGOMENTI as readonly string[]).includes(k) && typeof v === "string" && v.trim());
  const vuoto = { pagine: [], scartate: 0, stop: null, tokenIngresso: 0, tokenUscita: 0 };
  if (!chiesti.length || !file.some((f) => f.pagine.length)) return vuoto;
  const blocchi: Anthropic.ContentBlockParam[] = file.map((f, i) => ({
    type: "text" as const,
    text: `=== Perizia: file ${i + 1} di ${file.length} ===\n${testoConPagine(f)}`,
  }));
  const elenco = chiesti.map(([k, v]) => `- ${k}: ${v}`).join("\n");
  blocchi.push({ type: "text", text: `Lotto: ${lotto ?? "unico"}\nDati già estratti, di cui serve la pagina:\n${elenco}` });
  const r = await client.messages.parse({
    model: MODELLO_PERIZIE,
    // il modello ragiona prima di rispondere e il ragionamento conta nel tetto: con 2000 la risposta veniva troncata
    // (prova del 21/12/2026). Se resta troncata lo stesso, stop non è «end_turn» e non si tiene nessuna pagina.
    max_tokens: TETTO_TOKEN,
    system: SISTEMA_PAGINE,
    messages: [{ role: "user", content: blocchi }],
    output_config: { format: zodOutputFormat(PaginePerizia) },
  });
  const letto = r.stop_reason === "end_turn" ? (r.parsed_output ?? null) : null;
  const v = letto ? pagineVerificate(letto, file) : { pagine: [], scartate: 0 };
  return { ...v, stop: r.stop_reason, tokenIngresso: r.usage.input_tokens, tokenUscita: r.usage.output_tokens };
}
