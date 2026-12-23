/**
 * Foto delle aste per il sito: ridotte in webp e numerate in fila (1.webp, 2.webp, 3.webp… più 1-p.webp per le card).
 * Separato da esporta.ts per poterlo provare senza database né Drive.
 */
import { existsSync, readdirSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { fotoInFila } from "./dati.js";

/**
 * Pagina SENZA foto dell'immobile, da tenere fuori dalla galleria: planimetrie, mappe, estratti catastali e pagine di
 * solo testo (Daniele, 21/12 sera). Una pagina con almeno una foto resta, anche se mista (foto più pianta) o con
 * didascalie: nel dubbio resta. Sono due prove, entrambe sui pixel e non sul nome del file:
 *   1. eDisegno: pagina quasi tutta bianca, poco colore, pochi grigi;
 *   2. contieneFoto: c'è almeno una zona fotografica (blocchi con mezzitoni e grana) abbastanza grande.
 * Soglie provate il 21/12 sui due campioni che Daniele ha guardato (96 immagini delle gallerie): nessuna foto persa;
 * qualche pianta resta dentro, come vuole la regola «nel dubbio resta». Stesse soglie nell'elenco delle gallerie.
 */
export async function senzaFoto(img: sharp.Sharp): Promise<boolean> {
  const { data } = await img.clone().resize(256, 256, { fit: "fill" }).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  return eDisegnoPixel(data) && !contieneFotoPixel(data);
}

/** Pagina quasi tutta bianca, con pochissimo colore e pochi grigi (planimetria, mappa, documento… o foto su una pagina). */
export async function eDisegno(img: sharp.Sharp): Promise<boolean> {
  const { data } = await img.clone().resize(256, 256, { fit: "fill" }).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  return eDisegnoPixel(data);
}

function eDisegnoPixel(data: Buffer): boolean {
  let bianco = 0, colore = 0, medi = 0;
  const n = data.length / 3;
  for (let i = 0; i < data.length; i += 3) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const grigio = (r + g + b) / 3;
    if (grigio > 225) bianco++;
    else if (grigio >= 100) medi++;
    if (Math.max(r, g, b) - Math.min(r, g, b) > 40) colore++;
  }
  return bianco / n > 0.55 && colore / n < 0.12 && medi / n < 0.3;
}

const BLOCCO = 8, LATO = 256 / BLOCCO, AREA_FOTO = 12;

/**
 * C'è una foto nella pagina (immagine 256×256 RGB): blocchi 8×8 «fotografici» (deviazione > 6 e più del 55% di pixel a
 * mezzitono, fra 35 e 220) uniti fra loro; basta un gruppo di almeno 12 blocchi, largo e alto almeno 3.
 */
function contieneFotoPixel(data: Buffer): boolean {
  const m = new Uint8Array(LATO * LATO);
  for (let by = 0; by < LATO; by++)
    for (let bx = 0; bx < LATO; bx++) {
      let s = 0, s2 = 0, mid = 0;
      for (let y = 0; y < BLOCCO; y++)
        for (let x = 0; x < BLOCCO; x++) {
          const i = ((by * BLOCCO + y) * 256 + bx * BLOCCO + x) * 3;
          const g = (data[i] + data[i + 1] + data[i + 2]) / 3;
          s += g; s2 += g * g;
          if (g > 35 && g < 220) mid++;
        }
      const k = BLOCCO * BLOCCO, media = s / k;
      m[by * LATO + bx] = Math.sqrt(Math.max(0, s2 / k - media * media)) > 6 && mid / k > 0.55 ? 1 : 0;
    }
  const visto = new Uint8Array(LATO * LATO);
  for (let p = 0; p < m.length; p++) {
    if (!m[p] || visto[p]) continue;
    let area = 0, x0 = LATO, x1 = -1, y0 = LATO, y1 = -1;
    const pila = [p];
    visto[p] = 1;
    while (pila.length) {
      const q = pila.pop()!, x = q % LATO, y = (q - x) / LATO;
      area++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (nx < 0 || ny < 0 || nx >= LATO || ny >= LATO) continue;
        const r = ny * LATO + nx;
        if (m[r] && !visto[r]) { visto[r] = 1; pila.push(r); }
      }
    }
    if (area >= AREA_FOTO && x1 - x0 + 1 >= 3 && y1 - y0 + 1 >= 3) return true;
  }
  return false;
}

/** Foto in fila già presenti in una cartella (null se la cartella non c'è). */
export function fotoLocali(dir: string): number | null {
  return existsSync(dir) ? fotoInFila(readdirSync(dir)) : null;
}

/**
 * Prepara le foto di un'asta nella cartella `dir`, contando solo quelle riuscite: una foto che non si legge o non si
 * converte non lascia un buco nella galleria (prima i file prendevano il numero della posizione d'origine, e la scheda
 * dichiarava anche le foto mancanti). La cartella nasce solo con la prima foto riuscita.
 * `leggi` restituisce l'originale (da Drive). Ritorna quante ne ha generate adesso e quante ce ne sono in tutto.
 */
export async function preparaFoto(
  leggi: (fileId: string) => Promise<Buffer>,
  dir: string,
  fileIds: string[],
  avvisa: (testo: string) => void = () => {},
): Promise<{ nuove: number; totale: number }> {
  const gia = fotoLocali(dir) ?? 0;
  if (gia) return { nuove: 0, totale: gia }; // già preparate da un'esportazione precedente (succede solo in locale)
  let fatte = 0;
  for (let n = 0; n < fileIds.length; n++) {
    const grande = join(dir, `${fatte + 1}.webp`);
    try {
      const originale = await leggi(fileIds[n]);
      const img = sharp(originale, { failOn: "none" }).rotate();
      if (await senzaFoto(img)) {
        avvisa(`foto ${n + 1}: planimetria, mappa o pagina di solo testo, fuori dalla galleria`);
        continue;
      }
      await mkdir(dir, { recursive: true });
      await img.clone().resize({ width: 1200, withoutEnlargement: true }).webp({ quality: 72 }).toFile(grande);
      if (fatte === 0) await img.clone().resize({ width: 480, height: 320, fit: "cover" }).webp({ quality: 68 }).toFile(join(dir, "1-p.webp"));
      fatte++;
    } catch (err) {
      await rm(grande, { force: true }); // niente file a metà: il numero passa alla foto successiva
      avvisa(`foto ${n + 1}: ${err instanceof Error ? err.message : err}`);
    }
  }
  return { nuove: fatte, totale: fatte };
}
