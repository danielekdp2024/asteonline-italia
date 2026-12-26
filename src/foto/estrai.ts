/**
 * Foto vere da un allegato PVP: PDF fotografici, perizie, PNG animati, pagine scansionate.
 * Restituisce ogni foto alla risoluzione originale, ritagliata una a una, con il motivo se va scartata
 * (disegno o planimetria, pagina bianca, troppo piccola). Non decide su persone, targhe, documenti, mappe e viste
 * aeree: quello è il passo «controlla» della catena, che guarda ogni foto prima della pubblicazione.
 */
import sharp from "sharp";
import { eApng, fotogrammiApng } from "./apng.js";
import { immaginiPdf } from "./pdf.js";
import { type Grezza, jpeg, riquadriFoto, ritaglia, sembraDisegno } from "./ritaglio.js";

export interface FotoEstratta {
  /** Pagina del PDF o fotogramma dell'APNG (da 1). */
  pagina: number;
  /** Posizione nella pagina, da 1. */
  posizione: number;
  origine: "pdf-immagine" | "pdf-pagina" | "apng" | "immagine";
  larghezza: number;
  altezza: number;
  jpeg: Buffer;
  /** Se c'è, la foto non va in galleria. */
  scarto?: string;
}

/**
 * La pagina parla di altri immobili? Nelle perizie le «indagini di mercato» mostrano case di confronto (comparabili,
 * annunci dei portali, quotazioni): quelle foto NON sono l'immobile in asta e vanno scartate, mai ripulite.
 * Stessa gravità di persone e targhe. Una filigrana di portale immobiliare dentro una perizia è lo stesso segnale.
 * (26/12: la 4659864 a pagina 45 aveva la cucina di un'altra casa, «Indagine di Mercato - Riferimento n.2».)
 */
export const RX_CONFRONTO =
  /indagin[ei] di mercato|ricerca di mercato|comparabil|immobil[ei] (simil[ei]|di confronto|di riferimento)|riferimento n\.?\s*\d|annunc[io]|offert[ae] (in vendita|immobiliar)|quotazion[ei]|borsino|osservatorio (del mercato|immobiliare)|prezzi? (richiest|di offerta)|prezzo\s*€\s*\/\s*mq|saggio (annuo|di capitalizzazione)|stimatrix|immobiliare\.it|idealista|casa\.it|subito\.it|tecnocasa|gabetti|tempocasa/i;

export function paginaDiConfronto(testo: string | undefined): string | null {
  const m = testo?.match(RX_CONFRONTO);
  return m ? `casa di confronto: la pagina parla di «${m[0]}», non è l'immobile in asta` : null;
}

const LATO_MIN = 200; // sotto questa misura (lato corto, in pixel) sono loghi, timbri, firme, icone

/**
 * L'allegato è una fonte da cui estrarre foto? PNG animato, PDF di foto (dal nome) o perizia; altrimenti null.
 * I JPG e i PNG semplici restano foto come prima; mappe, planimetrie, visure e simili non sono fonti.
 */
export function genereFonteFoto(nome: string, tipo: string | null, contenuto: Buffer): "pdf-foto" | "pdf-altro" | "perizia" | "apng" | null {
  const n = nome.split("?")[0];
  if (/\.png$/i.test(n) || contenuto.subarray(1, 4).toString("latin1") === "PNG") return eApng(contenuto) ? "apng" : null;
  if (!/\.pdf$/i.test(n) && contenuto.subarray(0, 5).toString("latin1") !== "%PDF-") return null;
  if (tipo === "PERIZ" || tipo === "STIMA") return "perizia";
  if (tipo === "ORDIN" || tipo === "AVEND" || tipo === "PROVV") return null;
  if (/mappa|planim|frazionament|visur|estratto|catast|aerofotogramm|ordinanz|avviso/i.test(n) && !/foto/i.test(n)) return null;
  // un PDF senza nome chiaro (es. «lotto 03 (sub 125).pdf») può essere tutto foto: lo guarda l'estrazione
  return nomeDaFoto(n) ? "pdf-foto" : "pdf-altro";
}

/** Il nome dice che è un PDF di foto? (gli altri PDF, es. le perizie, si guardano comunque ma dopo) */
export function nomeDaFoto(nome: string): boolean {
  return /foto|fotograf|immagin|rilievo|sopralluog/i.test(nome);
}

async function daPagina(g: Grezza, pagina: number, origine: FotoEstratta["origine"], out: FotoEstratta[]) {
  const riq = await riquadriFoto(g);
  let pos = 0;
  for (const r of riq) {
    const c = await ritaglia(g, r);
    await aggiungi(c, pagina, ++pos, origine, out);
  }
}

async function aggiungi(c: Grezza, pagina: number, posizione: number, origine: FotoEstratta["origine"], out: FotoEstratta[]) {
  let scarto: string | undefined;
  if (Math.min(c.larghezza, c.altezza) < LATO_MIN) scarto = "troppo piccola";
  else if ((await sembraDisegno(c)).disegno) scarto = "disegno, testo o pagina bianca";
  out.push({ pagina, posizione, origine, larghezza: c.larghezza, altezza: c.altezza, jpeg: await jpeg(c), scarto });
}

async function ruota(g: Grezza, gradi: number): Promise<Grezza> {
  const { data, info } = await sharp(g.dati, { raw: { width: g.larghezza, height: g.altezza, channels: g.canali } })
    .rotate(gradi)
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { larghezza: info.width, altezza: info.height, canali: info.channels as 3 | 4, dati: data };
}

export async function estraiFoto(nome: string, contenuto: Buffer, avvisa: (t: string) => void = () => {}): Promise<FotoEstratta[]> {
  const out: FotoEstratta[] = [];
  if (/\.png$/i.test(nome) || contenuto.subarray(1, 4).toString("latin1") === "PNG") {
    const fot = eApng(contenuto) ? await fotogrammiApng(contenuto) : null;
    if (fot) {
      for (let i = 0; i < fot.length; i++)
        await daPagina({ larghezza: fot[i].larghezza, altezza: fot[i].altezza, canali: 4, dati: fot[i].rgba }, i + 1, "apng", out);
      return out;
    }
    const { data, info } = await sharp(contenuto).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    await daPagina({ larghezza: info.width, altezza: info.height, canali: 4, dati: data }, 1, "immagine", out);
    return out;
  }
  if (contenuto.subarray(0, 5).toString("latin1") !== "%PDF-") {
    avvisa(`${nome}: né PDF né PNG`);
    return out;
  }
  const { immagini, testi } = await immaginiPdf(contenuto, { avvisa });
  const perPagina = new Map<number, number>();
  for (const im0 of immagini) {
    const im = im0.rotazione ? { ...im0, ...(await ruota(im0, im0.rotazione)) } : im0;
    const pos = (perPagina.get(im.pagina) ?? 0) + 1;
    if (im.w * im.h >= 0.6) {
      // l'immagine occupa quasi tutta la pagina: è una scansione, dentro ci possono essere più foto e le intestazioni
      const prima = out.length;
      await daPagina(im, im.pagina, "pdf-pagina", out);
      for (let k = prima; k < out.length; k++) out[k].posizione = pos + (k - prima);
      perPagina.set(im.pagina, pos + Math.max(0, out.length - prima - 1));
    } else {
      perPagina.set(im.pagina, pos);
      await aggiungi(im, im.pagina, pos, "pdf-immagine", out);
    }
  }
  for (const f of out) {
    const confronto = paginaDiConfronto(testi.get(f.pagina));
    if (confronto) f.scarto = confronto; // vale più di ogni altro motivo: non è la casa giusta
  }
  return out;
}
