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
  if (process.argv.includes("--esplora")) {
    // sola lettura: le cartelle del server fino a 3 livelli, con il numero di voci (aste/ e foto/ non si aprono)
    const ftpE = new Client(120_000);
    await ftpE.access({ host: FTP_HOST, user: FTP_UTENTE, password: FTP_PASSWORD, secure: process.env.FTP_SICURO !== "no", secureOptions: { servername: FTP_HOST } });
    const giro = async (dir: string, livello: number): Promise<void> => {
      let voci: { name: string; isDirectory: boolean }[] = [];
      try { await ftpE.cd(dir); voci = await ftpE.list(); } catch (e) { console.log(`${"  ".repeat(livello)}${dir} (non leggibile: ${e instanceof Error ? e.message : e})`); return; }
      const cartelle = voci.filter((v) => v.isDirectory && v.name !== "." && v.name !== "..");
      console.log(`${"  ".repeat(livello)}${dir}  [${voci.length} voci, ${cartelle.length} cartelle]`);
      if (livello >= 3) return;
      for (const c of cartelle) {
        const sotto = `${dir === "/" ? "" : dir}/${c.name}`;
        if (/^(aste|foto|node_modules|assets)$/.test(c.name)) {
          try { await ftpE.cd(sotto); const n = (await ftpE.list()).length; console.log(`${"  ".repeat(livello + 1)}${sotto}  [${n} voci, non aperta]`); } catch { console.log(`${"  ".repeat(livello + 1)}${sotto}  [non leggibile]`); }
          continue;
        }
        await giro(sotto, livello + 1);
      }
    };
    const da = process.argv.indexOf("--da");
    await giro(da > 0 ? process.argv[da + 1] : "/", da > 0 ? 2 : 0);
    ftpE.close();
    return;
  }
  const i = process.argv.indexOf("--zip");
  const impronteZip = i > 0 ? await impronteDaCartella(process.argv[i + 1]) : {};
  const scrivi = process.argv.includes("--scrivi");
  const ftp = new Client(120_000);
  await ftp.access({ host: FTP_HOST, user: FTP_UTENTE, password: FTP_PASSWORD, secure: process.env.FTP_SICURO !== "no", secureOptions: { servername: FTP_HOST } });
  // elenco semplice della cartella: su Aruba restituisce tutte le voci (12/12: 17.115); gli schemi «1*» invece danno 550
  await ftp.cd(`${cartella}/dati/aste`);
  const schede = (await ftp.list()).filter((x) => x.isFile && /^\d+\.json$/.test(x.name)).map((x) => x.name);
  // dati/foto/ può mancare (12/12: le foto sono solo nel backup settimanale di Aruba): nessuna foto online
  let foto: number[] = [];
  try {
    await ftp.cd(`${cartella}/dati/foto`);
    foto = (await ftp.list()).filter((x) => x.isDirectory && /^\d+$/.test(x.name)).map((x) => Number(x.name));
  } catch { console.log("📋 dati/foto/ assente sul server: nessuna foto risulta online"); }
  await ftp.cd("/");
  const scarica = async (percorso: string): Promise<string> => {
    const pezzi: Buffer[] = [];
    await ftp.downloadTo(new Writable({ write(c, _e, cb) { pezzi.push(c); cb(); } }), percorso);
    return Buffer.concat(pezzi).toString("utf8");
  };
  // impronte: dal manifest attuale e da quello salvato prima della prima ricostruzione (che non si sovrascrive mai)
  let parziale: Manifest | null = null, testoParziale = "", haCopia = false;
  try { testoParziale = await scarica(`${cartella}/dati/manifest.json`); parziale = JSON.parse(testoParziale); } catch { /* nessun manifest */ }
  try {
    const prima: Manifest = JSON.parse(await scarica(`${cartella}/dati/manifest-prima-della-ricostruzione.json`));
    haCopia = true;
    parziale = { file: { ...prima.file, ...(parziale?.file ?? {}) }, foto: parziale?.foto ?? prima.foto, cartella };
  } catch { /* nessuna copia */ }
  const { manifest, conteggi } = ricostruisci({ schede, foto }, parziale, impronteZip, cartella);
  if (scrivi && schede.length < 1000) throw new Error(`solo ${schede.length} schede elencate: elenco incompleto, niente scritto`);
  console.log(`📋 Censimento ${cartella}: ${conteggi.schede} schede (impronta dal manifest parziale ${conteggi.daParziale}, dallo zip ${conteggi.daZip}, ignote ${conteggi.ignote}: si ricaricano), cartelle foto ${conteggi.foto}; manifest parziale sul server: ${parziale ? Object.keys(parziale.file).length + " file" : "assente"}; impronte nello zip: ${Object.keys(impronteZip).length}`);
  if (scrivi) {
    if (testoParziale && !haCopia) await ftp.uploadFrom(Readable.from([testoParziale]), `${cartella}/dati/manifest-prima-della-ricostruzione.json`);
    await ftp.uploadFrom(Readable.from([JSON.stringify(manifest)]), `${cartella}/dati/manifest.json`);
    console.log(`✅ Manifest scritto: ${Object.keys(manifest.file).length} schede, ${manifest.foto.length} aste con foto online.`);
  } else console.log("(solo conteggi: niente scritto; per scrivere: --scrivi)");
  ftp.close();
}

if (process.argv[1]?.endsWith("ricostruisci-manifest.ts")) main().catch((e) => { console.error(e); process.exit(1); });
