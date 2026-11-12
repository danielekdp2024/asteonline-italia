/**
 * Testo delle perizie (PDF) senza programmi esterni: funziona uguale sul Mac e su GitHub.
 *
 * Molte perizie sono scansioni (nessun testo) o hanno uno strato di testo "spazzatura"
 * (simboli al posto delle lettere, per un problema di caratteri del PDF). Per capirlo si guarda
 * quante lettere vere ha ogni pagina: se troppe pagine non sono leggibili, la perizia si manda
 * all'AI come PDF (che la legge come immagine) invece che come testo.
 */
import { extractText, getDocumentProxy } from "unpdf";

export interface TestoPdf {
  pagine: string[];
  /** Pagine con testo leggibile (lettere vere). */
  leggibili: number;
}

/** Una pagina è leggibile se ha almeno 150 caratteri e almeno il 60% sono lettere o cifre "normali". */
export function paginaLeggibile(p: string): boolean {
  const pieni = p.replace(/\s+/g, "");
  if (pieni.length < 150) return false;
  const normali = (pieni.match(/[A-Za-zÀ-ÿ0-9.,;:'"()€%/\-]/g) ?? []).length;
  return normali / pieni.length >= 0.6;
}

export async function testoPdf(contenuto: Buffer): Promise<TestoPdf> {
  const pdf = await getDocumentProxy(new Uint8Array(contenuto));
  try {
    const { text } = await extractText(pdf, { mergePages: false });
    const pagine = (Array.isArray(text) ? text : [text]).map((p) => p.replace(/[ \t]+/g, " "));
    return { pagine, leggibili: pagine.filter(paginaLeggibile).length };
  } finally {
    await pdf.cleanup?.();
  }
}

/** Il testo basta (almeno l'85% delle pagine leggibili), o serve far leggere il PDF? */
export function bastaIlTesto(t: TestoPdf): boolean {
  return t.pagine.length > 0 && t.leggibili / t.pagine.length >= 0.85;
}

/**
 * Pagine da tenere quando una perizia è troppo lunga: le prime (descrizione, risposte ai quesiti),
 * poi quelle che citano il lotto dell'annuncio (perizie con molti lotti), in ordine di pagina.
 */
export function scegliPagine(pagine: string[], totale: number, lotto: string | null, massimo: number): number[] {
  if (totale <= massimo) return Array.from({ length: totale }, (_, i) => i);
  const scelte = new Set<number>();
  const numero = lotto?.replace(/^0+/, "").trim();
  if (numero && /^\d+$/.test(numero)) {
    // "lotto 3", "lotto n. 3", "lotto n° 3", "lotto numero 3"
    const re = new RegExp(`lott[oi]\\s*(n(umero|\\.|°|º)?\\s*)?0*${numero}(?!\\d)`, "i");
    const citano = pagine.map((p, i) => (re.test(p) ? i : -1)).filter((i) => i >= 0);
    // metà del posto alle prime pagine, metà a quelle del lotto
    for (let i = 0; i < Math.ceil(massimo / 2) && i < totale; i++) scelte.add(i);
    for (const i of citano) {
      if (scelte.size >= massimo) break;
      scelte.add(i);
      if (scelte.size < massimo && i + 1 < totale) scelte.add(i + 1);
    }
  }
  for (let i = 0; scelte.size < massimo && i < totale; i++) scelte.add(i);
  return [...scelte].sort((a, b) => a - b);
}

/** Nuovo PDF con le sole pagine indicate (numerate da 0). */
export async function soloPagine(contenuto: Buffer, indici: number[]): Promise<Buffer> {
  const { PDFDocument } = await import("pdf-lib");
  const sorgente = await PDFDocument.load(contenuto, { ignoreEncryption: true });
  const nuovo = await PDFDocument.create();
  const copiate = await nuovo.copyPages(sorgente, indici);
  for (const p of copiate) nuovo.addPage(p);
  return Buffer.from(await nuovo.save());
}

/** Numero di pagine di un PDF (anche quando il testo non si riesce a estrarre). */
export async function contaPagine(contenuto: Buffer): Promise<number> {
  const { PDFDocument } = await import("pdf-lib");
  return (await PDFDocument.load(contenuto, { ignoreEncryption: true })).getPageCount();
}
