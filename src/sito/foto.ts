/**
 * Foto delle aste per il sito: ridotte in webp e numerate in fila (1.webp, 2.webp, 3.webp… più 1-p.webp per le card).
 * Separato da esporta.ts per poterlo provare senza database né Drive.
 */
import { existsSync, readdirSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { fotoInFila } from "./dati.js";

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
      await mkdir(dir, { recursive: true });
      const img = sharp(originale, { failOn: "none" }).rotate();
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

/** Stati del controllo di una foto (regole foto di Daniele, 28/12/2026: online va solo la foto «approvata»). */
export type StatoFoto = "da_controllare" | "corretta" | "da_guardare" | "approvata" | "esclusa";

/**
 * Le sole foto che si possono pubblicare: quelle con stato «approvata» e con il file della copia corretta.
 * L'originale (drive_file_id) non va mai online: si pubblica la copia corretta (drive_file_id_corretta).
 * Una foto senza stato vale «da_controllare» e resta fuori.
 */
export function fotoPubblicabili<T extends { stato?: StatoFoto | null; drive_file_id_corretta?: string | null }>(foto: T[]): T[] {
  return foto.filter((f) => f.stato === "approvata" && !!f.drive_file_id_corretta);
}

/** Una foto PVP dell'asta come arriva dal database: originale, stato del controllo, copia corretta. */
export interface FotoAsta {
  drive_file_id: string;
  stato?: StatoFoto | null;
  drive_file_id_corretta?: string | null;
  /** pagina di perizia con più foto: le copie corrette dei ritagli, al posto della pagina (migrazione 0035) */
  ritagli_corretti?: string[] | null;
}

/**
 * Le foto dell'asta per la galleria, nell'ordine del PVP, al massimo `quante` (8 sul sito):
 *  - `tutte`: per un'asta già online, gli stessi originali di prima, nello stesso numero, comprese escluse e foto
 *    «esclusa» (le foto presenti nel sito non si toccano, Daniele 29/12/2026: si correggono alla fine, con un ok a parte);
 *  - `daPreparare`: i file da preparare per un'asta nuova. Sono SOLO le copie corrette delle foto «approvate»
 *    (fotoPubblicabili): una foto da controllare, da guardare o esclusa non va mai online, e l'originale nemmeno.
 */
export function sceltaGalleria(foto: FotoAsta[] | null, escluse: Set<string>, quante: number): { tutte: string[]; daPreparare: string[] } {
  const buone = (foto ?? []).filter((f) => !escluse.has(f.drive_file_id) && f.stato !== "esclusa");
  return {
    // asta già online: le stesse foto di prima, senza esclusioni né stati (Daniele, 29/12: non si toccano)
    tutte: fotoGalleria((foto ?? []).map((f) => f.drive_file_id), escluse, true, quante),
    daPreparare: buone
      .filter((f) => f.stato === "approvata")
      .flatMap((f) => (f.ritagli_corretti?.length ? f.ritagli_corretti : fotoPubblicabili([f]).map((x) => x.drive_file_id_corretta as string)))
      .slice(0, quante),
  };
}

/**
 * Foto da non pubblicare mai, una per una (elenchi/foto-escluse.txt): immagini Google e viste dall'alto (Daniele,
 * 28/12/2026). Una riga per foto: il drive_file_id, poi un commento facoltativo dopo «#». Righe vuote e commenti ignorati.
 */
export function leggiFotoEscluse(testo: string): Set<string> {
  const ids = testo.split(/\r?\n/).map((r) => r.replace(/#.*$/, "").trim()).filter(Boolean);
  for (const r of ids) if (!/^[A-Za-z0-9_-]{10,}$/.test(r)) throw new Error(`riga non valida in foto-escluse: «${r}»`);
  return new Set(ids);
}

/** Le foto di un'asta senza quelle escluse, nello stesso ordine: le altre foto della galleria restano. */
export function senzaEscluse(fileIds: string[], escluse: Set<string>): string[] {
  return fileIds.filter((f) => !escluse.has(f));
}

/**
 * Le foto della galleria di un'asta, al massimo `quante`. Per un'asta già online sono le stesse di prima, nello stesso
 * numero: le foto presenti nel sito non si tolgono, non si sostituiscono e non cambia il loro numero nella scheda
 * (Daniele, 29/12/2026), anche se tra loro c'è una foto dell'elenco delle escluse; si correggono alla fine, con un ok
 * a parte. Per un'asta nuova le escluse restano fuori.
 */
export function fotoGalleria(fileIds: string[], escluse: Set<string>, online: boolean, quante: number): string[] {
  return (online ? fileIds : senzaEscluse(fileIds, escluse)).slice(0, quante);
}
