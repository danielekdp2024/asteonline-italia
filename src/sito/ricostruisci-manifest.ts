/**
 * Ricostruzione del manifest della cartella principale (Daniele, 12/12/2026).
 * Dopo lo spostamento di dati/ e il caricamento con lo zip, sul server non c'era più un manifest coerente: il giro
 * ripartiva da zero (≈42.000 file, foto comprese) e non finiva. Qui:
 *   1. censimento in sola lettura via FTP di dati/aste/ (schede) e dati/foto/ (cartelle delle foto);
 *   2. impronta di ogni scheda presente: dal manifest parziale del server (file caricati per ultimi, il giro dell'11/12)
 *      oppure dallo zip della release (stesso calcolo: sha1, 16 caratteri); se non si sa, la scheda si ricarica;
 *   3. foto: le aste con una cartella in dati/foto/ risultano già online (non si rigenerano né si ricaricano);
 *   4. i file del sito restano fuori: il giro li ricarica da main (sono poche decine).
 *   tsx src/sito/ricostruisci-manifest.ts --zip rel/schede          → solo conteggi
 *   tsx src/sito/ricostruisci-manifest.ts --zip rel/schede --scrivi → salva il vecchio manifest e scrive il nuovo
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import { Client } from "basic-ftp";
import type { Manifest } from "./pubblica.js";

export interface Censimento {
  schede: string[]; // nomi dei file in dati/aste/ (es. 4644423.json)
  foto: number[]; // aste con la cartella in dati/foto/
}

export function ricostruisci(c: Censimento, parziale: Manifest | null, impronteZip: Record<string, string>, cartella: string) {
  const file: Record<string, string> = {};
  let daParziale = 0, daZip = 0, ignote = 0;
  for (const nome of c.schede) {
    const k = `dati/aste/${nome}`;
    const h = parziale?.file[k] ?? impronteZip[k];
    if (!h) { ignote++; continue; }
    if (parziale?.file[k]) daParziale++; else daZip++;
    file[k] = h;
  }
  const manifest: Manifest = { file, foto: [...new Set(c.foto)].sort((a, b) => a - b), cartella };
  return { manifest, conteggi: { schede: c.schede.length, daParziale, daZip, ignote, foto: manifest.foto.length } };
}

/** Pure-FTPd di Aruba: niente percorso come argomento di LIST («550 Can't check for file existence») e al massimo
 *  10.000 voci per elenco. Si entra nella cartella e si elenca per prefisso (es. «464*»), scendendo di una cifra
 *  quando un elenco arriva vicino al limite. */
export const LIMITE_ELENCO = 9000;
export async function elencoPerPrefissi(elenca: (schema: string) => Promise<string[]>, prefisso = ""): Promise<string[]> {
  const out: string[] = [];
  for (let d = prefisso ? 0 : 1; d <= 9; d++) {
    const p = prefisso + d;
    const nomi = await elenca(`${p}*`);
    if (nomi.length >= LIMITE_ELENCO && p.length < 7) out.push(...(await elencoPerPrefissi(elenca, p)));
    else out.push(...nomi);
  }
  return [...new Set(out)];
}

async function impronteDaCartella(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const aste = existsSync(join(dir, "aste")) ? join(dir, "aste") : dir;
  for (const f of await readdir(aste)) {
    if (!/^\d+\.json$/.test(f)) continue;
    out[`dati/aste/${f}`] = createHash("sha1").update(await readFile(join(aste, f))).digest("hex").slice(0, 16);
  }
  return out;
}

async function main() {
  const { FTP_HOST, FTP_UTENTE, FTP_PASSWORD, FTP_CARTELLA } = process.env;
  if (!FTP_HOST || !FTP_UTENTE || !FTP_PASSWORD || !FTP_CARTELLA) throw new Error("mancano FTP_HOST, FTP_UTENTE, FTP_PASSWORD o FTP_CARTELLA");
  const cartella = FTP_CARTELLA.replace(/\/$/, "");
  const i = process.argv.indexOf("--zip");
  const impronteZip = i > 0 ? await impronteDaCartella(process.argv[i + 1]) : {};
  const scrivi = process.argv.includes("--scrivi");
  const ftp = new Client(120_000);
  await ftp.access({ host: FTP_HOST, user: FTP_UTENTE, password: FTP_PASSWORD, secure: process.env.FTP_SICURO !== "no", secureOptions: { servername: FTP_HOST } });
  await ftp.cd(`${cartella}/dati/aste`);
  const schede = (await elencoPerPrefissi(async (sc) => (await ftp.list(sc).catch(() => [])).filter((x) => x.isFile).map((x) => x.name)))
    .filter((n) => /^\d+\.json$/.test(n));
  await ftp.cd(`${cartella}/dati/foto`);
  const foto = (await elencoPerPrefissi(async (sc) => (await ftp.list(sc).catch(() => [])).filter((x) => x.isDirectory).map((x) => x.name)))
    .filter((n) => /^\d+$/.test(n)).map(Number);
  await ftp.cd("/");
  let parziale: Manifest | null = null, testoParziale = "";
  try {
    const pezzi: Buffer[] = [];
    await ftp.downloadTo(new Writable({ write(c, _e, cb) { pezzi.push(c); cb(); } }), `${cartella}/dati/manifest.json`);
    testoParziale = Buffer.concat(pezzi).toString("utf8");
    parziale = JSON.parse(testoParziale);
  } catch { /* nessun manifest */ }
  const { manifest, conteggi } = ricostruisci({ schede, foto }, parziale, impronteZip, cartella);
  console.log(`📋 Censimento ${cartella}: ${conteggi.schede} schede (impronta dal manifest parziale ${conteggi.daParziale}, dallo zip ${conteggi.daZip}, ignote ${conteggi.ignote}: si ricaricano), cartelle foto ${conteggi.foto}; manifest parziale sul server: ${parziale ? Object.keys(parziale.file).length + " file" : "assente"}; impronte nello zip: ${Object.keys(impronteZip).length}`);
  if (scrivi) {
    if (testoParziale) await ftp.uploadFrom(Readable.from([testoParziale]), `${cartella}/dati/manifest-prima-della-ricostruzione.json`);
    await ftp.uploadFrom(Readable.from([JSON.stringify(manifest)]), `${cartella}/dati/manifest.json`);
    console.log(`✅ Manifest scritto: ${Object.keys(manifest.file).length} schede, ${manifest.foto.length} aste con foto online.`);
  } else console.log("(solo conteggi: niente scritto; per scrivere: --scrivi)");
  ftp.close();
}

if (process.argv[1]?.endsWith("ricostruisci-manifest.ts")) main().catch((e) => { console.error(e); process.exit(1); });
