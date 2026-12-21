/**
 * Foto delle aste per il sito: ridotte in webp e numerate in fila (1.webp, 2.webp, 3.webp… più 1-p.webp per le card).
 * Separato da esporta.ts per poterlo provare senza database né Drive.
 */
import { existsSync, readdirSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { fotoInFila } from "./dati.js";

/** Nome di file da planimetria o mappa catastale (sul solo nome, senza cartelle): fuori dalla galleria. */
export const RX_NOME_PLANIMETRIA = "(planim|catast)";

/**
 * Disegno o pagina di documento invece di una foto (planimetria, mappa catastale, pagina di perizia): pagina quasi
 * tutta bianca, pochissimo colore, pochi grigi. Soglie provate il 21/12 su 160 planimetrie online (155 riconosciute)
 * e su 148 foto prese a caso dalle gallerie (le 6 segnalate erano davvero planimetrie o pagine di documento).
 * Planimetrie e documenti stanno solo nella Scheda Analisi (Daniele, 21/12).
 */
export async function eDisegno(img: sharp.Sharp): Promise<boolean> {
  const { data } = await img.clone().resize(256, 256, { fit: "fill" }).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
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
      if (await eDisegno(img)) {
        avvisa(`foto ${n + 1}: planimetria o pagina di documento, fuori dalla galleria`);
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
