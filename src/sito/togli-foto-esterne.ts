/**
 * Via da Aruba le foto prese da siti diversi dal PVP (Daniele, 19/12/2026, punto 3: «i 6.511 file Fallco su Aruba
 * vengono tolti DOMANI, dopo il giro e il controllo della #111»).
 *
 * Le foto di quelle aste erano già fuori dal sito (#111: l'indice e le schede non le mostrano più), ma i file erano
 * rimasti sul server perché il giro non cancella le foto di un'asta ancora in vendita. Le copie stanno nell'archivio
 * interno (Drive, «ARCHIVIO INTERNO PORTALI – NON PUBBLICARE»), controllate una per una prima di questo lavoro.
 *
 * Per ogni asta dell'elenco: si entra in dati/foto/<id>, si cancellano i file delle foto (1.webp, 1-p.webp…), si toglie
 * la cartella vuota. Poi il manifest: l'asta esce da `foto`, `fotoN` e `file`, così se un giorno arrivano le foto del
 * PVP il giro le carica (prima la riteneva «già online»). Il manifest di prima resta in
 * dati/manifest-prima-di-togliere-foto-esterne.json.
 *
 *   tsx src/sito/togli-foto-esterne.ts --elenco elenchi/….txt            → solo conteggi (sola lettura)
 *   tsx src/sito/togli-foto-esterne.ts --elenco elenchi/….txt --togli    → cancella e riscrive il manifest
 * Il workflow che lo lancia è nello stesso gruppo della raccolta: non gira mai insieme a un giro.
 *
 * Serve anche per le planimetrie finite nelle gallerie (21/12): con l'elenco delle aste che le hanno online e
 * --copia planimetrie, si tolgono le gallerie intere; il giro dopo le rifà senza planimetrie (esporta.ts e foto.ts).
 */
import { readFile } from "node:fs/promises";
import { Readable, Writable } from "node:stream";
import { Client } from "basic-ftp";
import { leggiManifest, type Manifest } from "./pubblica.js";

/** I soli nomi che si cancellano: le foto preparate dal giro (n.webp e la miniatura n-p.webp). */
export const RX_FOTO = /^\d+(-p)?\.webp$/;

/** Gli id dell'elenco (uno per riga; righe vuote e commenti «#» ignorati). */
export function leggiElenco(testo: string): number[] {
  const ids = testo.split(/\r?\n/).map((r) => r.trim()).filter((r) => r && !r.startsWith("#"));
  for (const r of ids) if (!/^\d+$/.test(r)) throw new Error(`riga non valida nell'elenco: «${r}»`);
  return [...new Set(ids.map(Number))];
}

/**
 * Nome della copia del manifest di prima (in dati/). Senza --copia quello del 19/12; con --copia <nome> un nome nuovo,
 * così un secondo lavoro (planimetrie in galleria, 21/12) non sovrascrive la copia del primo.
 */
export function nomeCopia(valore: string | undefined, dato: boolean): string {
  if (!dato) return "manifest-prima-di-togliere-foto-esterne.json";
  if (!valore || !/^[a-z0-9-]+$/.test(valore)) throw new Error("--copia: solo lettere minuscole, cifre e trattini");
  return `manifest-prima-di-togliere-${valore}.json`;
}

/** Il manifest senza le aste date: fuori da foto, fotoN e dai file sotto dati/foto/<id>/. Il resto non cambia. */
export function manifestSenza(m: Manifest, ids: Iterable<number>): Manifest {
  const via = new Set(ids);
  const file: Record<string, string> = {};
  for (const [k, v] of Object.entries(m.file)) {
    const x = /^dati\/foto\/(\d+)\//.exec(k);
    if (x && via.has(Number(x[1]))) continue;
    file[k] = v;
  }
  const out: Manifest = { ...m, file, foto: m.foto.filter((id) => !via.has(id)) };
  if (m.fotoN) {
    out.fotoN = {};
    for (const [k, v] of Object.entries(m.fotoN)) if (!via.has(Number(k))) out.fotoN[k] = v;
  }
  return out;
}

async function main() {
  const { FTP_HOST, FTP_UTENTE, FTP_PASSWORD, FTP_CARTELLA } = process.env;
  if (!FTP_HOST || !FTP_UTENTE || !FTP_PASSWORD || !FTP_CARTELLA) throw new Error("mancano FTP_HOST, FTP_UTENTE, FTP_PASSWORD o FTP_CARTELLA");
  const cartella = FTP_CARTELLA.replace(/\/$/, "");
  const i = process.argv.indexOf("--elenco");
  if (i < 0) throw new Error("manca --elenco <file>");
  const ids = leggiElenco(await readFile(process.argv[i + 1], "utf8"));
  const togli = process.argv.includes("--togli");
  const copia = nomeCopia(process.argv[process.argv.indexOf("--copia") + 1], process.argv.includes("--copia"));
  console.log(`📋 ${ids.length} aste nell'elenco; ${togli ? "CANCELLAZIONE" : "solo conteggi (sola lettura)"} in ${cartella}`);

  const collega = async () => {
    const c = new Client(120_000);
    await c.access({ host: FTP_HOST, user: FTP_UTENTE, password: FTP_PASSWORD, secure: process.env.FTP_SICURO !== "no", secureOptions: { servername: FTP_HOST } });
    return c;
  };
  let ftp = await collega();
  const scarica = async (percorso: string): Promise<string> => {
    const pezzi: Buffer[] = [];
    await ftp.downloadTo(new Writable({ write(c, _e, cb) { pezzi.push(c); cb(); } }), percorso);
    return Buffer.concat(pezzi).toString("utf8");
  };
  const testoManifest = await scarica(`${cartella}/dati/manifest.json`);
  const manifest = leggiManifest(testoManifest); // se non si legge, ci si ferma qui: niente cancellato
  const nelManifest = ids.filter((id) => manifest.foto.includes(id)).length;
  console.log(`   manifest: ${manifest.foto.length} aste con foto online, di cui ${nelManifest} nell'elenco`);

  let trovati = 0, tolti = 0, altri = 0, errori = 0, erroriDiFila = 0, cartelleTolte = 0, assenti = 0;
  const pulite: number[] = [];
  for (const [n, id] of ids.entries()) {
    const dir = `${cartella}/dati/foto/${id}`;
    try {
      try {
        await ftp.cd(dir);
      } catch {
        assenti++; // la cartella non c'è: niente da togliere, l'asta esce comunque dal manifest
        pulite.push(id);
        continue;
      }
      const voci = (await ftp.list()).filter((v) => v.isFile);
      const foto = voci.filter((v) => RX_FOTO.test(v.name));
      trovati += foto.length;
      altri += voci.length - foto.length;
      if (togli) {
        for (const f of foto) {
          await ftp.remove(`${dir}/${f.name}`);
          tolti++;
        }
        await ftp.cd("/");
        if (voci.length === foto.length) {
          await ftp.removeEmptyDir(dir);
          cartelleTolte++;
        }
      }
      pulite.push(id);
      erroriDiFila = 0;
    } catch (err) {
      errori++;
      console.warn(`   ⚠️  asta ${id}: ${err instanceof Error ? err.message : err}`);
      if (++erroriDiFila >= 5) {
        console.error("   5 errori di fila: mi fermo (il manifest si aggiorna solo per le aste già pulite)");
        break;
      }
      try { ftp.close(); } catch { /* già chiuso */ }
      ftp = await collega();
    }
    if ((n + 1) % 200 === 0) console.log(`   ${n + 1}/${ids.length} aste (foto trovate ${trovati}, tolte ${tolti})`);
  }
  console.log(`📋 Foto trovate ${trovati} in ${ids.length - assenti} cartelle (${assenti} cartelle già assenti); altri file lasciati: ${altri}; errori: ${errori}`);
  if (togli) {
    const nuovo = manifestSenza(manifest, pulite);
    await ftp.cd("/");
    await ftp.uploadFrom(Readable.from([testoManifest]), `${cartella}/dati/${copia}`);
    await ftp.uploadFrom(Readable.from([JSON.stringify(nuovo)]), `${cartella}/dati/manifest.json`);
    console.log(`✅ Tolte ${tolti} foto e ${cartelleTolte} cartelle. Manifest: ${manifest.foto.length} → ${nuovo.foto.length} aste con foto, ${Object.keys(manifest.file).length} → ${Object.keys(nuovo.file).length} file.`);
  } else console.log("(solo conteggi: niente cancellato; per cancellare: --togli)");
  ftp.close();
  if (errori) process.exitCode = 1;
}

if (process.argv[1]?.endsWith("togli-foto-esterne.ts")) main().catch((e) => { console.error(e); process.exit(1); });
