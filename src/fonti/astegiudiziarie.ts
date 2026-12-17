/**
 * Foto dell'immobile dalla scheda pubblica di astegiudiziarie.it, indicata dal PVP come sito di pubblicità
 * (campo urlInserizione). Decisione di Daniele del 17/12/2026, sentito il legale: si usano le informazioni
 * in base al silenzio-assenso dopo la PEC ad Aste Giudiziarie; se rispondono di no, si spegne.
 *
 * Solo le foto della galleria «galleryFoto» del lotto indicato dal PVP: niente planimetrie, niente PDF,
 * niente pulsante «scarica tutto» (protetto da reCAPTCHA, che non si tocca).
 */
export const SITO_AG = "astegiudiziarie";
export const HOST_AG = "www.astegiudiziarie.it";

export interface FotoAg {
  n: number; // numero della foto nella galleria (…-3.jpg → 3)
  url: string;
}

/** Solo schede di www.astegiudiziarie.it (non rivistaastegiudiziarie.it né altri siti del gruppo). */
export function eUrlAg(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && (u.hostname === HOST_AG || u.hostname === "astegiudiziarie.it");
  } catch {
    return false;
  }
}

/** Numero del lotto nell'indirizzo della scheda: …-l2345317-p1321772 → 2345317. */
export function lottoAg(url: string): number | null {
  const m = new URL(url).pathname.match(/-l(\d+)-p\d+\/?$/i);
  return m ? Number(m[1]) : null;
}

/** Foto della galleria del lotto, in ordine e senza doppioni. */
export function leggiFotoAg(html: string, lotto: number): FotoAg[] {
  const foto = new Map<number, string>();
  const re = /<a\b[^>]*data-fslightbox="galleryFoto"[^>]*href="(\/allegato\/foto-[^"]*?-(\d+)\.(?:jpe?g|png|webp)\/(\d+))"/gi;
  for (const m of html.matchAll(re)) {
    if (Number(m[3]) !== lotto) continue;
    const n = Number(m[2]);
    if (!foto.has(n)) foto.set(n, `https://${HOST_AG}${m[1]}`);
  }
  return [...foto].sort((a, b) => a[0] - b[0]).map(([n, url]) => ({ n, url }));
}

/** Pagina di verifica, captcha o blocco al posto della scheda o della foto. */
export const RX_VERIFICA_AG = /captcha-delivery|cf-challenge|challenge-platform|access denied|accesso negato|too many requests|verifica di non essere un robot/i;

export function eImmagineVera(b: Buffer): boolean {
  if (b.length < 12) return false;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return true; // jpeg
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return true; // png
  return b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP";
}

/**
 * Numero d'ordine in `immagini` (integer): lontano da quelli del PVP (< 2·10^7) e di Fallco (~1,8·10^8).
 * 10^9 + (lotto mod 10^7)·100 + n, con n < 100 → al massimo ~2·10^9, sotto il limite dell'intero.
 */
export const ordineFotoAg = (lotto: number, n: number) => 1_000_000_000 + (lotto % 10_000_000) * 100 + Math.min(n, 99);

/** Fascia senza richieste ad Aste Giudiziarie (regola di Daniele), ora di Roma. */
export function inFasciaNotturna(d = new Date()): boolean {
  const [h, m] = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(d)
    .split(":")
    .map(Number);
  const minuti = h * 60 + m;
  return minuti >= 60 && minuti < 6 * 60 + 30;
}
