/**
 * Caricamento del sito su Aruba via FTP (cifrato, FTPS).
 *
 * Carica solo ciò che è cambiato: sul server c'è `dati/manifest.json` con l'impronta di ogni file
 * e l'elenco delle aste di cui le foto sono già online. Toglie le schede e le foto delle aste
 * uscite dall'orizzonte. Le credenziali arrivano da variabili d'ambiente (segreti di GitHub o .env):
 *   FTP_HOST, FTP_UTENTE, FTP_PASSWORD; FTP_CARTELLA facoltativa (di default la cartella /www.<dominio> del sito, dal lancio 11/12)
 *   FTP_SICURO=no solo se l'hosting non accetta FTP cifrato.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { appendFile, readdir, readFile, stat } from "node:fs/promises";
import { join, posix, relative } from "node:path";
import { Readable, Writable } from "node:stream";
import { Client } from "basic-ftp";

/** File del sito (codice e grafica), oltre ai dati. */
const SITO = "sito";
const FILE_SITO = ["index.html", "app.js", "styles.css", "privacy.html", "richiesta.php", "analizza.php", "analisi.html", "assets",
  // liste del sito (Daniele, 11/12): «Avvisami quando esce» ed ebook «Il prezzo basso non basta»
  "libro.html", "il-prezzo-basso-non-basta.html", "liste.css", "liste.js", "iscrizione.php", "disiscrizione.php",
  // indicizzazione (Daniele, 15/12): il sito esce dal «noindex» della prova
  "robots.txt", "sitemap.xml"];

/** Ogni quanti file caricati si salva il manifest parziale (Daniele 12/12: era 1000). */
export const MANIFEST_OGNI = 200;
/** Errori FTP passeggeri: si riapre il collegamento e si riprova (12/12: «425 Rejected data connection» dopo ~4.200 file). */
const TENTATIVI = 3;
export function erroreRiprovabile(err: unknown): boolean {
  const e = err as { code?: unknown; message?: unknown };
  if (typeof e?.code === "number" && [421, 425, 426, 450, 451].includes(e.code)) return true;
  if (typeof e?.code === "string" && ["ECONNRESET", "ETIMEDOUT", "EPIPE", "ECONNREFUSED", "ECONNABORTED"].includes(e.code)) return true;
  return /closed|timeout|ECONNRESET|socket hang up/i.test(String(e?.message ?? ""));
}
/** Ordine di caricamento: prima l'indice (Daniele 12/12), poi il resto nell'ordine in cui è stato elencato. */
export function ordineCaricamento(percorsi: string[]): string[] {
  return [...percorsi.filter((p) => p === "dati/indice.json"), ...percorsi.filter((p) => p !== "dati/indice.json")];
}

export interface Manifest {
  file: Record<string, string>; // percorso relativo → impronta
  foto: number[]; // aste con le foto già online
  cartella?: string; // cartella del server per cui vale il manifest
}

/**
 * Manifest letto da una cartella diversa da quella per cui è stato scritto (es. dati/ spostata da /prova alla cartella
 * principale al lancio, Daniele 11/12): i dati/ restano validi, i file del sito no (nella cartella nuova non ci sono),
 * quindi si tolgono dal manifest e il giro li ricarica.
 */
export function adattaManifest(m: Manifest, cartella: string): Manifest {
  if (m.cartella === cartella) return m;
  const file: Record<string, string> = {};
  for (const [k, v] of Object.entries(m.file)) if (k.startsWith("dati/")) file[k] = v;
  return { file, foto: m.foto, cartella };
}

export class Pubblicazione {
  private constructor(
    private ftp: Client,
    private cartella: string,
    public manifest: Manifest,
  ) {}

  /** Collegamento FTP. Si apre due volte: all'inizio (manifest) e al caricamento, perché nel mezzo
   *  la preparazione delle foto può durare molti minuti e il server chiude le connessioni ferme. */
  private static async collega(): Promise<Client> {
    const { FTP_HOST, FTP_UTENTE, FTP_PASSWORD } = process.env;
    if (!FTP_HOST || !FTP_UTENTE || !FTP_PASSWORD)
      throw new Error("Pubblicazione: mancano FTP_HOST, FTP_UTENTE o FTP_PASSWORD (vedi README).");
    const ftp = new Client(60_000);
    await ftp.access({ host: FTP_HOST, user: FTP_UTENTE, password: FTP_PASSWORD, secure: process.env.FTP_SICURO !== "no", secureOptions: { servername: FTP_HOST } });
    return ftp;
  }

  static async apri(): Promise<Pubblicazione> {
    const { FTP_CARTELLA } = process.env;
    const ftp = await Pubblicazione.collega();
    // senza FTP_CARTELLA: la cartella del sito (su Aruba di solito /www.dominio.it); dal lancio niente più /prova
    let cartella = FTP_CARTELLA?.replace(/\/$/, "");
    if (!cartella) {
      const radice = (await ftp.list("/")).filter((x) => x.isDirectory).map((x) => x.name);
      const www = radice.find((n) => /^www\./i.test(n));
      cartella = www ? `/${www}` : "/";
      console.log(`🌐 Pubblicazione: cartelle sul server ${JSON.stringify(radice)} → uso ${cartella}`);
    }
    await ftp.ensureDir(cartella);
    let manifest: Manifest = { file: {}, foto: [], cartella };
    try {
      const pezzi: Buffer[] = [];
      await ftp.downloadTo(new Writable({ write(c, _e, cb) { pezzi.push(c); cb(); } }), `${cartella}/dati/manifest.json`);
      const letto: Manifest = JSON.parse(Buffer.concat(pezzi).toString("utf8"));
      manifest = adattaManifest(letto, cartella);
      if (manifest !== letto) console.log(`🌐 Pubblicazione: manifest di un'altra cartella (${letto.cartella ?? "senza nome"}): ricarico i file del sito in ${cartella}.`);
    } catch {
      console.log("🌐 Pubblicazione: primo caricamento (nessun manifest sul server).");
    }
    ftp.close();
    return new Pubblicazione(ftp, cartella, manifest);
  }

  /**
   * soloDati: carica solo dati/ (indice, schede, foto) e lascia com'è tutto il resto del server, anche i file del sito
   * caricati a mano. Senza, carica anche i FILE_SITO cambiati.
   */
  async carica(dirDati: string, asteVive: number[], soloDati = false) {
    const conto: ContoGiro = { inizio: Date.now(), asteFoto: 0, file: 0, fileFoto: 0, tolti: 0, erroriFtp: 0 };
    let esito = "interrotto";
    try {
      await this.caricaTutto(dirDati, asteVive, soloDati, conto);
      esito = "completato";
    } finally {
      const riga = rigaRapporto(conto, esito, Date.now());
      console.log(riga);
      // nel riepilogo del lavoro su GitHub, visibile senza aprire il log
      if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, riga + "\n").catch(() => {});
    }
  }

  private async caricaTutto(dirDati: string, asteVive: number[], soloDati: boolean, conto: ContoGiro) {
    const vive = new Set(asteVive);
    const locali = new Map<string, string>(); // percorso remoto relativo → percorso locale
    for (const f of soloDati ? [] : FILE_SITO) {
      const p = join(SITO, f);
      if (!existsSync(p)) continue;
      for (const file of await elenca(p)) locali.set(relative(SITO, file).split("\\").join("/"), file);
    }
    for (const file of await elenca(join(dirDati, "aste"))) locali.set(`dati/aste/${file.split(/[\\/]/).pop()}`, file);
    locali.set("dati/indice.json", join(dirDati, "indice.json"));
    // foto: solo le aste nuove (le foto di un annuncio non cambiano)
    const fotoNuove: number[] = [];
    const asteFotoCaricate = new Set<string>();
    const dirFoto = join(dirDati, "foto");
    if (existsSync(dirFoto)) {
      for (const id of await readdir(dirFoto)) {
        const n = Number(id);
        if (!vive.has(n) || this.manifest.foto.includes(n)) continue;
        for (const file of await elenca(join(dirFoto, id))) locali.set(`dati/foto/${id}/${file.split(/[\\/]/).pop()}`, file);
        fotoNuove.push(n);
      }
    }

    this.ftp = await Pubblicazione.collega();
    let caricati = 0;
    const nuovo: Manifest = { file: {}, foto: [], cartella: this.cartella };
    let dirCorrente = "";
    // un'operazione FTP con riconnessione e fino a TENTATIVI tentativi, pausa crescente (5 s, 10 s)
    const conRiprova = async (cosa: string, op: () => Promise<unknown>) => {
      for (let t = 1; ; t++) {
        try {
          await op();
          return;
        } catch (err) {
          conto.erroriFtp++;
          if (t >= TENTATIVI || !erroreRiprovabile(err)) throw err;
          console.warn(`   ⚠️  FTP (${cosa}), tentativo ${t}/${TENTATIVI}: ${err instanceof Error ? err.message : err}: riprovo`);
          this.ftp.close();
          await new Promise((r) => setTimeout(r, 5000 * t));
          this.ftp = await Pubblicazione.collega();
          dirCorrente = "";
        }
      }
    };
    for (const remoto of ordineCaricamento([...locali.keys()])) {
      const locale = locali.get(remoto)!;
      const impronta = createHash("sha1").update(await readFile(locale)).digest("hex").slice(0, 16);
      nuovo.file[remoto] = impronta;
      if (this.manifest.file[remoto] === impronta) continue;
      const dir = posix.dirname(`${this.cartella}/${remoto}`);
      await conRiprova(remoto, async () => {
        if (dir !== dirCorrente) {
          await this.ftp.ensureDir(dir);
          dirCorrente = dir;
        }
        await this.ftp.uploadFrom(locale, `${this.cartella}/${remoto}`);
      });
      caricati++;
      conto.file = caricati;
      if (remoto.startsWith("dati/foto/")) {
        conto.fileFoto++;
        asteFotoCaricate.add(remoto.split("/")[2]);
        conto.asteFoto = asteFotoCaricate.size;
      }
      if (remoto === "dati/indice.json") console.log(`   indice caricato (${new Date().toISOString()})`);
      if (caricati % 200 === 0) console.log(`   caricati ${caricati} file…`);
      // ogni MANIFEST_OGNI file un manifest parziale: se il caricamento si interrompe, si riparte da qui
      if (caricati % MANIFEST_OGNI === 0) {
        const parziale: Manifest = { file: { ...this.manifest.file }, foto: this.manifest.foto, cartella: this.cartella };
        for (const r of locali.keys()) if (r in nuovo.file) parziale.file[r] = nuovo.file[r];
        await conRiprova("manifest parziale", async () => {
          await this.ftp.ensureDir(`${this.cartella}/dati`);
          await this.ftp.uploadFrom(Readable.from([JSON.stringify(parziale)]), `${this.cartella}/dati/manifest.json`);
        });
        dirCorrente = "";
      }
    }
    // via le schede e le foto delle aste uscite dall'orizzonte
    let tolti = 0;
    for (const remoto of Object.keys(this.manifest.file)) {
      if (remoto in nuovo.file) continue;
      if (soloDati && !remoto.startsWith("dati/")) {
        nuovo.file[remoto] = this.manifest.file[remoto]; // file del sito: non si tocca
        continue;
      }
      if (remoto.startsWith("dati/foto/") && vive.has(Number(remoto.split("/")[2]))) {
        nuovo.file[remoto] = this.manifest.file[remoto]; // foto già online di un'asta viva
        continue;
      }
      await conRiprova(`togli ${remoto}`, () => this.ftp.remove(`${this.cartella}/${remoto}`)).catch(() => {});
      tolti++;
      conto.tolti = tolti;
    }
    nuovo.foto = [...new Set([...this.manifest.foto.filter((id) => vive.has(id)), ...fotoNuove])];
    await conRiprova("manifest", async () => {
      await this.ftp.ensureDir(`${this.cartella}/dati`);
      await this.ftp.uploadFrom(Readable.from([JSON.stringify(nuovo)]), `${this.cartella}/dati/manifest.json`);
    });
    this.ftp.close();
    console.log(`🌐 Pubblicazione su Aruba: ${caricati} file caricati, ${tolti} tolti, foto di ${fotoNuove.length} aste nuove.`);
  }
}

async function elenca(p: string): Promise<string[]> {
  if (!(await stat(p)).isDirectory()) return [p];
  const out: string[] = [];
  for (const x of await readdir(p)) out.push(...(await elenca(join(p, x))));
  return out;
}

export interface ContoGiro {
  inizio: number;
  asteFoto: number; // aste con le foto caricate in questo giro
  file: number; // file caricati (schede, indice, foto, file del sito)
  fileFoto: number; // di cui foto
  tolti: number;
  erroriFtp: number; // errori FTP, compresi quelli superati riprovando
}

/** Una riga di rapporto alla fine di ogni caricamento (anche se si interrompe). */
export function rigaRapporto(c: ContoGiro, esito: string, fine: number): string {
  const minuti = Math.round((fine - c.inizio) / 60_000);
  return `📊 Rapporto giro (${esito}): aste con foto caricate ${c.asteFoto}, file caricati ${c.file} (foto ${c.fileFoto}), ` +
    `file tolti ${c.tolti}, errori FTP ${c.erroriFtp}, durata ${minuti} min`;
}
