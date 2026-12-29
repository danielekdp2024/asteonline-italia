/**
 * Foto delle aste per il sito: ridotte in webp e numerate in fila (1.webp, 2.webp, 3.webp… più 1-p.webp per le card).
 * Separato da esporta.ts per poterlo provare senza database né Drive.
 */
import { existsSync, readdirSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { fotoDichiarate, fotoInFila } from "./dati.js";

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

/** Foto PVP di un'asta che la correzione può controllare al massimo (8 della galleria + 4 di riserva). */
export const FOTO_DA_CONTROLLARE_PER_ASTA = 12;

/**
 * Quante foto servono a un'asta e quante di riserva (Daniele, 29/12/2026 sera, punto 4 «spesa»): 8 con 4 di riserva;
 * terreni e box 3 con 1 di riserva. Una foto di riserva si controlla solo al posto di una delle prime che non è
 * approvata (da guardare o esclusa): con le prime 8 approvate le altre 4 non costano nulla.
 */
export const CATEGORIE_POCHE_FOTO: readonly string[] = ["terreni", "box"];
export interface FotoPerCategoria { obiettivo: number; riserva: number }
export function fotoPerCategoria(categoria: string | null | undefined): FotoPerCategoria {
  return categoria && CATEGORIE_POCHE_FOTO.includes(categoria) ? { obiettivo: 3, riserva: 1 } : { obiettivo: 8, riserva: 4 };
}

/** Stati che sono un esito del controllo: «da_controllare» e «corretta» (lavoro a metà) non lo sono. */
const ESITI: ReadonlySet<StatoFoto> = new Set<StatoFoto>(["approvata", "da_guardare", "esclusa"]);
/** Esiti che lasciano un posto vuoto in galleria: lo prende una foto di riserva. */
const SCARTI: ReadonlySet<StatoFoto> = new Set<StatoFoto>(["da_guardare", "esclusa"]);

/**
 * Per ogni foto dell'asta (nell'ordine del PVP): va controllata? La k-esima (da 0) serve se k < obiettivo + scartate
 * prima di lei, senza superare obiettivo + riserva. Stessa regola di CODA_SQL (foto/correzione.ts).
 */
export function fotoNecessarie(foto: FotoAsta[] | null, q: FotoPerCategoria = { obiettivo: 8, riserva: 4 }): boolean[] {
  let scartate = 0;
  return (foto ?? []).map((f, k) => {
    const serve = k < q.obiettivo + Math.min(q.riserva, scartate);
    if (serve && f.stato && SCARTI.has(f.stato)) scartate++;
    return serve;
  });
}

/**
 * Il controllo dell'asta è finito: ognuna delle foto che servono (fotoNecessarie) ha un esito. Finché non lo è,
 * l'asta nuova non si pubblica (Daniele, 29/12/2026, correzione A1): con una galleria a metà l'asta risulterebbe
 * online, uscirebbe dalla coda della fase A e le altre foto non entrerebbero più. Succede quando un lotto si ferma a
 * metà asta per il tetto di spesa, l'orario o un errore dell'API (la foto torna «da_controllare»).
 */
export function controlloFinito(foto: FotoAsta[] | null, q: FotoPerCategoria = { obiettivo: 8, riserva: 4 }): boolean {
  const serve = fotoNecessarie(foto, q);
  const daControllare = (foto ?? []).filter((_, k) => serve[k]);
  return daControllare.length > 0 && daControllare.every((f) => !!f.stato && ESITI.has(f.stato));
}
/** Le copie corrette delle foto approvate, nell'ordine del PVP, con i ritagli al posto della loro pagina. */
function copieApprovate(foto: FotoAsta[], escluse: Set<string>, quante: number): string[] {
  return foto
    .filter((f) => !escluse.has(f.drive_file_id) && f.stato === "approvata")
    .flatMap((f) => (f.ritagli_corretti?.length ? f.ritagli_corretti : fotoPubblicabili([f]).map((x) => x.drive_file_id_corretta as string)))
    .slice(0, quante);
}

/**
 * Le foto dell'asta per la galleria, nell'ordine del PVP, al massimo `quante` (8 sul sito):
 *  - `tutte`: per un'asta già online, gli stessi originali di prima, nello stesso numero, comprese escluse e foto
 *    «esclusa» (le foto presenti nel sito non si toccano, Daniele 29/12/2026: si correggono alla fine, con un ok a parte);
 *  - `daPreparare`: i file da preparare per un'asta nuova. Sono SOLO le copie corrette delle foto «approvate»
 *    (fotoPubblicabili): una foto da controllare, da guardare o esclusa non va mai online, e l'originale nemmeno.
 *    Restano vuoti finché il controllo dell'asta non è finito (controlloFinito): niente gallerie a metà;
 *  - `approvate`: quante copie approvate ha l'asta, ritagli compresi (serve al conteggio di una galleria online).
 */
export function sceltaGalleria(
  foto: FotoAsta[] | null,
  escluse: Set<string>,
  quante: number,
  categoria?: string | null,
): { tutte: string[]; daPreparare: string[]; approvate: number; finito: boolean } {
  // asta nuova: al massimo le foto che servono alla sua categoria (terreni e box 3, Daniele 29/12 sera)
  const q = fotoPerCategoria(categoria);
  const copie = copieApprovate(foto ?? [], escluse, Math.min(quante, q.obiettivo));
  const finito = controlloFinito(foto, q);
  return {
    // asta già online: le stesse foto di prima, senza esclusioni né stati (Daniele, 29/12: non si toccano)
    tutte: fotoGalleria((foto ?? []).map((f) => f.drive_file_id), escluse, true, quante),
    daPreparare: finito ? copie : [],
    approvate: copie.length,
    finito,
  };
}

/**
 * Il numero di foto da scrivere nell'indice e nella scheda (correzione A2, Daniele 29/12/2026).
 * Asta nuova: le foto preparate. Asta online: le foto contate sul server (manifest.fotoN), senza superare le foto
 * che l'asta può avere. Per una galleria pubblicata dalla fase A il tetto sono le copie approvate, ritagli compresi:
 * contando gli originali, una pagina da cui escono 3 ritagli dichiarerebbe 3 foto il primo giorno e 1 dal giorno dopo.
 * Le gallerie già online oggi non hanno copie approvate, quindi il conteggio resta quello di prima (originali).
 */
export function fotoDaDichiarare(
  scelta: { tutte: string[]; daPreparare: string[]; approvate: number },
  o: { online: boolean; manifestNoto: boolean; contate?: number | null; preparate?: number | null },
): number {
  if (!o.online) return fotoDichiarate(scelta.daPreparare.length, { ...o, contate: null });
  return fotoDichiarate(Math.max(scelta.tutte.length, scelta.approvate), { ...o, preparate: null });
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
