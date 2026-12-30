/**
 * Caricamento del sito su Aruba via FTP (cifrato, FTPS).
 *
 * Carica solo ciò che è cambiato: sul server c'è `dati/manifest.json` con l'impronta di ogni file
 * e l'elenco delle aste di cui le foto sono già online. Toglie le schede e le foto delle aste
 * uscite dall'orizzonte. Le credenziali arrivano da variabili d'ambiente (segreti di GitHub o .env):
 *   FTP_HOST, FTP_UTENTE, FTP_PASSWORD; FTP_CARTELLA facoltativa (di default la cartella /www.<dominio> del sito, dal lancio 11/12)
 *   FTP_SICURO=no solo se l'hosting non accetta FTP cifrato.
 */
import { sitoPronto } from "./prodotto.js";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { appendFile, readdir, readFile, stat } from "node:fs/promises";
import { join, posix, relative } from "node:path";
import { Readable, Writable } from "node:stream";
import { Client } from "basic-ftp";
import { fotoInFila } from "./dati.js";

/** File del sito (codice e grafica), oltre ai dati. */
const SITO = "sito";
/**
 * L'unico elenco dei file del sito che il giro carica su Aruba (Daniele 15/12, audit M11: prima c'era un secondo elenco
 * in carica-dati-zip.yml). Mai qui: impostazioni-*.php (chiavi, solo sul server), .htaccess e htaccess-cache.txt,
 * gestione/ (cruscotto interno). Il giro tocca solo i file del suo manifest: quelli esclusi sul server restano come sono.
 * Attenzione: un file tolto da questo elenco viene CANCELLATO dal server al giro successivo.
 */
export const FILE_SITO = ["index.html", "app.js", "funzioni-scheda.js", "styles.css", "privacy.html", "richiesta.php", "analizza.php", "analisi.html", "assets",
  // liste del sito (Daniele, 11/12): «Avvisami quando esce» ed ebook «Il prezzo basso non basta»
  "libro.html", "il-prezzo-basso-non-basta.html", "liste.css", "liste.js", "iscrizione.php", "disiscrizione.php",
  // pagamenti (Daniele 15/12, audit M11): prima si caricavano a mano
  "pagamento.php", "pagamento.html", "condizioni-di-vendita.html", "modulo-di-recesso.pdf",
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
/** Apertura del collegamento FTP: quanti tentativi e quanto si aspetta prima del secondo (poi il doppio ogni volta: 10, 20, 40 s). */
export const TENTATIVI_APERTURA = 4;
export const ATTESA_APERTURA_MS = 10_000;
/**
 * Il collegamento non si è aperto per un motivo passeggero (25/12/2026, giro #171: «Timeout (control socket)» verso Aruba):
 * tempo scaduto, connessione rifiutata o caduta, nome del server non risolto. Mai un rifiuto delle credenziali (530):
 * riprovare non serve e rischia il blocco dell'utenza.
 */
export function aperturaRiprovabile(err: unknown): boolean {
  const e = err as { code?: unknown };
  if (typeof e?.code === "number" && e.code >= 500) return false;
  if (typeof e?.code === "string" && ["ENOTFOUND", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH"].includes(e.code)) return true;
  return erroreRiprovabile(err);
}
/** Ordine di caricamento: prima l'indice (Daniele 12/12), poi il resto nell'ordine in cui è stato elencato. */
export function ordineCaricamento(percorsi: string[]): string[] {
  return [...percorsi.filter((p) => p === "dati/indice.json"), ...percorsi.filter((p) => p !== "dati/indice.json")];
}

export interface Manifest {
  file: Record<string, string>; // percorso relativo → impronta
  foto: number[]; // aste con le foto già online
  cartella?: string; // cartella del server per cui vale il manifest
  /** Quante foto ha davvero online ogni asta (1.webp, 2.webp… in fila): caricate col conteggio o verificate sul server.
   *  Un'asta in `foto` senza voce qui è stata caricata prima del 14/12/2026 e non è ancora stata verificata. */
  fotoN?: Record<string, number>;
}

/** La parte del client FTP usata qui (nei test la sostituisce un server finto in memoria). */
export interface Ftp {
  list(path?: string): Promise<{ name: string; isDirectory: boolean }[]>;
  cd(cartella: string): Promise<unknown>;
  downloadTo(destinazione: Writable, daRemoto: string): Promise<unknown>;
  uploadFrom(sorgente: Readable | string, aRemoto: string): Promise<unknown>;
  ensureDir(cartella: string): Promise<void>;
  remove(percorso: string): Promise<unknown>;
  close(): void;
}

/**
 * Il giro si ferma PRIMA di caricare o cancellare qualcosa: il sito resta com'è e Daniele riceve un avviso
 * (esporta.ts scrive avviso-sito.md, che il workflow trasforma in una segnalazione via email).
 */
export class GiroBloccato extends Error {
  constructor(
    public titolo: string,
    messaggio: string,
  ) {
    super(messaggio);
  }
}
export const TITOLO_MANIFEST = "Sito non aggiornato: manifest illeggibile sul server";
export const TITOLO_CALO = "Sito non aggiornato: l'esportazione è vuota o molto più piccola del sito";

/** Il server dice che il file o la cartella non esiste (FTP 550). */
export function fileAssente(err: unknown): boolean {
  return (err as { code?: unknown })?.code === 550;
}
/**
 * I file di una cartella del server; elenco vuoto se la cartella non c'è. Si entra nella cartella e poi si elenca
 * (come fa ricostruisci-manifest.ts): alla cartella che manca tutti i server rispondono 550 all'ingresso, mentre a un
 * elenco chiesto per percorso c'è chi risponde con un errore diverso o con un elenco vuoto.
 */
async function fileDellaCartella(ftp: Ftp, cartella: string): Promise<string[]> {
  try {
    await ftp.cd(cartella);
  } catch (err) {
    if (fileAssente(err)) return [];
    throw err;
  }
  return (await ftp.list()).filter((x) => !x.isDirectory).map((x) => x.name);
}

/** Il manifest scaricato dal server: deve essere JSON con `file` (oggetto) e `foto` (elenco di numeri). */
export function leggiManifest(testo: string): Manifest {
  const m = JSON.parse(testo) as Manifest;
  const oggetto = (x: unknown) => !!x && typeof x === "object" && !Array.isArray(x);
  if (!oggetto(m) || !oggetto(m.file) || !Array.isArray(m.foto) || !m.foto.every((n) => Number.isInteger(n)))
    throw new Error("manca «file» o «foto»");
  if (m.fotoN !== undefined && !oggetto(m.fotoN)) throw new Error("«fotoN» non valido");
  return m;
}

/** Calo massimo tollerato tra il sito e la nuova esportazione, in percento (variabile SITO_CALO_MASSIMO). */
export const CALO_MASSIMO_PREDEFINITO = 20;
/** Sotto questo numero di schede online il confronto non si fa (sito appena avviato, prove). */
export const SCHEDE_MINIME_PER_IL_CONFRONTO = 200;
export function caloMassimo(valore: string | undefined): number {
  const v = (valore ?? "").trim();
  const n = Number(v);
  return v !== "" && Number.isFinite(n) && n >= 0 && n <= 100 ? n : CALO_MASSIMO_PREDEFINITO;
}
/**
 * L'esportazione è vuota, o molto più piccola di quello che c'è online? Restituisce il motivo, o null se va bene.
 * Senza questo controllo un'esportazione sbagliata (database vuoto, filtro rotto) pubblicherebbe un indice vuoto e
 * cancellerebbe dal server schede e foto. `prima` = schede online secondo il manifest, `adesso` = schede esportate.
 */
export function esportazioneSospetta(prima: number, adesso: number, caloPercento = CALO_MASSIMO_PREDEFINITO): string | null {
  if (adesso <= 0) return "L'esportazione è vuota: nessuna asta da pubblicare.";
  if (prima >= SCHEDE_MINIME_PER_IL_CONFRONTO && adesso < prima * (1 - caloPercento / 100)) {
    const calo = Math.round((1 - adesso / prima) * 100);
    return `L'esportazione ha ${adesso} aste, sul sito ce ne sono ${prima}: ${calo}% in meno (limite ${caloPercento}%).`;
  }
  return null;
}

/** Aste verificate al massimo in un giro e tempo massimo della verifica (un elenco di cartella per asta). */
export const VERIFICA_FOTO_PREDEFINITO = 1500;
const VERIFICA_MINUTI_MASSIMI = 15;
export function limiteVerifica(valore: string | undefined): number {
  const v = (valore ?? "").trim();
  const n = Number(v);
  return v !== "" && Number.isInteger(n) && n >= 0 ? n : VERIFICA_FOTO_PREDEFINITO;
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
  return { file, foto: m.foto, cartella, ...(m.fotoN ? { fotoN: m.fotoN } : {}) };
}

export class Pubblicazione {
  private constructor(
    private ftp: Ftp,
    private cartella: string,
    public manifest: Manifest,
  ) {}

  /** Pausa prima di riprovare un'operazione FTP (sostituibile nei test). */
  static pausa = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

  /** Un solo tentativo di aprire il collegamento FTP (sostituibile nei test). Se non si apre, il socket viene chiuso. */
  static connetti: () => Promise<Ftp> = async () => {
    const { FTP_HOST, FTP_UTENTE, FTP_PASSWORD } = process.env;
    if (!FTP_HOST || !FTP_UTENTE || !FTP_PASSWORD)
      throw new Error("Pubblicazione: mancano FTP_HOST, FTP_UTENTE o FTP_PASSWORD (vedi README).");
    const ftp = new Client(60_000);
    try {
      await ftp.access({ host: FTP_HOST, user: FTP_UTENTE, password: FTP_PASSWORD, secure: process.env.FTP_SICURO !== "no", secureOptions: { servername: FTP_HOST } });
    } catch (err) {
      ftp.close();
      throw err;
    }
    return ftp;
  };

  /** Collegamento FTP. Si apre due volte: all'inizio (manifest) e al caricamento, perché nel mezzo
   *  la preparazione delle foto può durare molti minuti e il server chiude le connessioni ferme.
   *  Se non si apre per un motivo passeggero si riprova: TENTATIVI_APERTURA tentativi, con attesa di 10, 20 e 40 secondi. */
  static collega: () => Promise<Ftp> = async () => {
    for (let t = 1; ; t++) {
      try {
        return await Pubblicazione.connetti();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (t >= TENTATIVI_APERTURA || !aperturaRiprovabile(err)) {
          if (t > 1) console.warn(`   ⚠️  FTP: il collegamento non si è aperto nemmeno al tentativo ${t}/${TENTATIVI_APERTURA}: ${msg}`);
          throw err;
        }
        const attesa = ATTESA_APERTURA_MS * 2 ** (t - 1);
        console.warn(`   ⚠️  FTP: il collegamento non si apre, tentativo ${t}/${TENTATIVI_APERTURA}: ${msg}: riprovo tra ${attesa / 1000} s`);
        await Pubblicazione.pausa(attesa);
      }
    }
  };

  static async apri(): Promise<Pubblicazione> {
    const { FTP_CARTELLA } = process.env;
    let ftp = await Pubblicazione.collega();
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
    // Il manifest dice cosa c'è già online. Se non si riesce a leggerlo NON si riparte da zero (l'11/12 un errore
    // passeggero ha fatto ricaricare tutto, 20.733 foto): il giro si ferma e Daniele viene avvisato.
    const ferma = (motivo: string): never => {
      ftp.close();
      throw new GiroBloccato(
        TITOLO_MANIFEST,
        `${motivo}\n\nIl giro si è fermato prima di caricare o cancellare qualcosa: il sito è rimasto com'è.\n` +
          "Se al prossimo giro l'errore si ripete, il manifest va ricostruito con il workflow «Ricostruisci manifest» " +
          "(prima senza «scrivi», per controllare i numeri).",
      );
    };
    let testo: string | null = null;
    for (let t = 1; ; t++) {
      try {
        const pezzi: Buffer[] = [];
        await ftp.downloadTo(new Writable({ write(c, _e, cb) { pezzi.push(c); cb(); } }), `${cartella}/dati/manifest.json`);
        testo = Buffer.concat(pezzi).toString("utf8");
        break;
      } catch (err) {
        if (fileAssente(err)) break; // il file non c'è: si decide qui sotto
        const msg = err instanceof Error ? err.message : String(err);
        if (t >= TENTATIVI || !erroreRiprovabile(err)) ferma(`Non riesco a leggere dati/manifest.json dal server dopo ${t} tentativi: ${msg}`);
        console.warn(`   ⚠️  FTP (lettura del manifest), tentativo ${t}/${TENTATIVI}: ${msg}: riprovo`);
        ftp.close();
        await Pubblicazione.pausa(5000 * t);
        ftp = await Pubblicazione.collega();
      }
    }
    if (testo === null) {
      // Il manifest non c'è. È un primo caricamento solo se sul server non ci sono già le schede.
      let schede = 0;
      try {
        schede = (await fileDellaCartella(ftp, `${cartella}/dati/aste`)).length;
      } catch (err) {
        ferma(`Il manifest non c'è e non riesco a vedere se sul server ci sono già le schede: ${err instanceof Error ? err.message : err}`);
      }
      if (schede > 0) ferma(`Sul server manca dati/manifest.json ma ci sono già ${schede} schede: non è un primo caricamento.`);
      console.log("🌐 Pubblicazione: primo caricamento (sul server non ci sono né manifest né schede).");
    } else {
      let letto: Manifest;
      try {
        letto = leggiManifest(testo);
      } catch (err) {
        return ferma(`dati/manifest.json sul server non è leggibile (${testo.length} caratteri; ${err instanceof Error ? err.message : err}).`);
      }
      manifest = adattaManifest(letto, cartella);
      if (manifest !== letto) console.log(`🌐 Pubblicazione: manifest di un'altra cartella (${letto.cartella ?? "senza nome"}): ricarico i file del sito in ${cartella}.`);
    }
    ftp.close();
    return new Pubblicazione(ftp, cartella, manifest);
  }

  /**
   * Conta sul server le foto delle aste «online» di cui non si conosce ancora il numero vero (caricate prima del
   * 14/12/2026): un elenco di cartella per asta, al massimo `massimo` aste e VERIFICA_MINUTI_MASSIMI minuti per giro,
   * nell'ordine dato (prima le vendite più vicine). Sola lettura sul server.
   *  - foto in fila a partire da 1.webp → il numero va in manifest.fotoN (e da lì nell'indice e nella scheda);
   *  - nemmeno la prima foto → l'asta esce da manifest.foto: non è «online», questo giro la prepara di nuovo.
   * Un errore FTP non ferma il giro: le aste non verificate restano per il prossimo.
   */
  async verificaFoto(ids: number[], massimo: number): Promise<{ verificate: number; vuote: number }> {
    const esito = { verificate: 0, vuote: 0 };
    const lista = ids.slice(0, Math.max(0, massimo));
    if (!lista.length) return esito;
    const fotoN = (this.manifest.fotoN ??= {});
    const vuote = new Set<number>();
    const fine = Date.now() + VERIFICA_MINUTI_MASSIMI * 60_000;
    let ftp: Ftp | null = null;
    try {
      ftp = await Pubblicazione.collega();
      let erroriDiFila = 0;
      for (const id of lista) {
        if (Date.now() > fine) break;
        let nomi: string[] | null = null;
        for (let t = 1; ; t++) {
          try {
            nomi = await fileDellaCartella(ftp, `${this.cartella}/dati/foto/${id}`);
            break;
          } catch (err) {
            if (erroreRiprovabile(err) && t < TENTATIVI) {
              ftp.close();
              await Pubblicazione.pausa(5000 * t);
              ftp = await Pubblicazione.collega();
              continue;
            }
            // Questa cartella non si legge: l'asta resta com'è (non verificata) e si passa alla successiva, così una
            // sola cartella problematica non blocca la verifica di tutte le altre. Dopo 5 di fila si smette.
            if (++erroriDiFila >= 5) throw err;
            console.warn(`   ⚠️  foto dell'asta ${id} non verificabili (${err instanceof Error ? err.message : err})`);
            break;
          }
        }
        if (nomi === null) continue;
        erroriDiFila = 0;
        const n = fotoInFila(nomi);
        esito.verificate++;
        if (n > 0) fotoN[id] = n;
        else vuote.add(id);
      }
    } catch (err) {
      console.warn(`   ⚠️  verifica delle foto interrotta dopo ${esito.verificate} aste (${err instanceof Error ? err.message : err}): il resto al prossimo giro`);
    } finally {
      ftp?.close();
    }
    if (vuote.size) {
      this.manifest.foto = this.manifest.foto.filter((id) => !vuote.has(id));
      for (const id of vuote) delete fotoN[id];
    }
    esito.vuote = vuote.size;
    return esito;
  }

  /**
   * soloDati: carica solo dati/ (indice, schede, foto) e lascia com'è tutto il resto del server, anche i file del sito
   * caricati a mano. Senza, carica anche i FILE_SITO cambiati.
   */
  async carica(dirDati: string, asteVive: number[], soloDati = false, rifai: Rifacimento = { conFoto: new Set(), vuote: new Set() }): Promise<number[]> {
    const conto: ContoGiro = { inizio: Date.now(), asteFoto: 0, file: 0, fileFoto: 0, tolti: 0, erroriFtp: 0 };
    let esito = "interrotto";
    try {
      const rifatte = await this.caricaTutto(dirDati, asteVive, soloDati, conto, rifai);
      esito = "completato";
      return rifatte;
    } finally {
      const riga = rigaRapporto(conto, esito, Date.now());
      console.log(riga);
      // nel riepilogo del lavoro su GitHub, visibile senza aprire il log
      if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, riga + "\n").catch(() => {});
    }
  }

  private async caricaTutto(dirDati: string, asteVive: number[], soloDati: boolean, conto: ContoGiro, rifai: Rifacimento): Promise<number[]> {
    const vive = new Set(asteVive);
    const locali = new Map<string, string>(); // percorso remoto relativo → percorso locale
    // le pagine si caricano dalla copia pronta: nome del prodotto al posto dei segni {{…}} e ?v= ricalcolati (prodotto.ts)
    const sito = soloDati ? SITO : sitoPronto(SITO, undefined, FILE_SITO);
    for (const f of soloDati ? [] : FILE_SITO) {
      const p = join(sito, f);
      if (!existsSync(p)) continue;
      for (const file of await elenca(p)) locali.set(relative(sito, file).split("\\").join("/"), file);
    }
    for (const file of await elenca(join(dirDati, "aste"))) locali.set(`dati/aste/${file.split(/[\\/]/).pop()}`, file);
    locali.set("dati/indice.json", join(dirDati, "indice.json"));
    // foto: solo le aste nuove (le foto di un annuncio non cambiano)
    const fotoNuove: number[] = [];
    const contate: Record<string, number> = {}; // foto vere delle aste caricate in questo giro
    const giaOnline = new Set(this.manifest.foto);
    const asteFotoCaricate = new Set<string>();
    const dirFoto = join(dirDati, "foto");
    if (existsSync(dirFoto)) {
      for (const id of await readdir(dirFoto)) {
        const n = Number(id);
        // un'asta già online si ricarica solo se la sua galleria va rifatta con le copie corrette (ripasso)
        if (!vive.has(n) || (giaOnline.has(n) && !rifai.conFoto.has(n))) continue;
        const file = await elenca(join(dirFoto, id));
        const quante = fotoInFila(file.map((f) => f.split(/[\\/]/).pop()!));
        if (!quante) continue; // cartella senza la prima foto: l'asta non diventa «online», si riprova al prossimo giro
        for (const f of file) locali.set(`dati/foto/${id}/${f.split(/[\\/]/).pop()}`, f);
        fotoNuove.push(n);
        contate[n] = quante;
      }
    }

    // ripasso (Daniele, 29/12, punto C2): le foto vecchie di un'asta si tolgono solo DOPO che le copie nuove sono sul
    // server. Le nuove hanno gli stessi nomi (1.webp, 2.webp…) e le sostituiscono; dopo il caricamento si tolgono le
    // vecchie in più. Un'asta senza nessuna foto approvata (vuote) perde le vecchie e resta senza foto.
    const sostituite = new Set(fotoNuove.filter((n) => rifai.conFoto.has(n) && giaOnline.has(n)));
    const svuotate = new Set([...rifai.vuote].filter((n) => vive.has(n) && giaOnline.has(n)));
    const nonTolteDi = new Set<number>(); // aste con un file vecchio non cancellato: non contano come rifatte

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
          await Pubblicazione.pausa(5000 * t);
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
        // (con i conteggi delle foto già verificati in questo giro, che così non vanno persi)
        const parziale: Manifest = { file: { ...this.manifest.file }, foto: this.manifest.foto, cartella: this.cartella,
          ...(this.manifest.fotoN ? { fotoN: this.manifest.fotoN } : {}) };
        for (const r of locali.keys()) if (r in nuovo.file) parziale.file[r] = nuovo.file[r];
        await conRiprova("manifest parziale", async () => {
          await this.ftp.ensureDir(`${this.cartella}/dati`);
          await this.ftp.uploadFrom(Readable.from([JSON.stringify(parziale)]), `${this.cartella}/dati/manifest.json`);
        });
        dirCorrente = "";
      }
    }
    // via le schede e le foto delle aste uscite dall'orizzonte
    let tolti = 0, nonTolti = 0;
    for (const remoto of Object.keys(this.manifest.file)) {
      if (remoto in nuovo.file) continue;
      if (soloDati && !remoto.startsWith("dati/")) {
        nuovo.file[remoto] = this.manifest.file[remoto]; // file del sito: non si tocca
        continue;
      }
      const idFoto = remoto.startsWith("dati/foto/") ? Number(remoto.split("/")[2]) : null;
      if (idFoto != null && vive.has(idFoto) && !sostituite.has(idFoto) && !svuotate.has(idFoto)) {
        nuovo.file[remoto] = this.manifest.file[remoto]; // foto già online di un'asta viva
        continue;
      }
      try {
        await conRiprova(`togli ${remoto}`, () => this.ftp.remove(`${this.cartella}/${remoto}`));
        tolti++;
      } catch (err) {
        if (fileAssente(err)) tolti++; // sul server non c'era già più
        else {
          // non cancellato: resta nel manifest, così il prossimo giro riprova (prima usciva dal manifest e restava sul server)
          nuovo.file[remoto] = this.manifest.file[remoto];
          nonTolti++;
          if (idFoto != null) nonTolteDi.add(idFoto);
        }
      }
      conto.tolti = tolti;
    }
    if (nonTolti) console.warn(`   ⚠️  ${nonTolti} file non cancellati dal server per errori FTP: si riprova al prossimo giro`);
    nuovo.foto = [...new Set([...this.manifest.foto.filter((id) => vive.has(id) && !svuotate.has(id)), ...fotoNuove])];
    nuovo.fotoN = {};
    for (const id of nuovo.foto) {
      const n = contate[id] ?? this.manifest.fotoN?.[id];
      if (n != null) nuovo.fotoN[id] = n;
    }
    await conRiprova("manifest", async () => {
      await this.ftp.ensureDir(`${this.cartella}/dati`);
      await this.ftp.uploadFrom(Readable.from([JSON.stringify(nuovo)]), `${this.cartella}/dati/manifest.json`);
    });
    this.ftp.close();
    console.log(`🌐 Pubblicazione su Aruba: ${caricati} file caricati, ${tolti} tolti, foto di ${fotoNuove.length} aste nuove.`);
    // rifatte: solo a caricamento completo, manifest scritto e nessun file vecchio rimasto sul server
    const rifatte = [...sostituite, ...svuotate].filter((n) => !nonTolteDi.has(n));
    if (sostituite.size || svuotate.size)
      console.log(`🔁 Gallerie rifatte con le copie corrette: ${rifatte.length} (${sostituite.size} con foto, ${svuotate.size} rimaste senza foto)`);
    return rifatte;
  }
}

async function elenca(p: string): Promise<string[]> {
  if (!(await stat(p)).isDirectory()) return [p];
  const out: string[] = [];
  for (const x of await readdir(p)) out.push(...(await elenca(join(p, x))));
  return out;
}

/**
 * Ripasso delle gallerie già online (sito-mattino.yml): `conFoto` = aste con le copie corrette pronte in locale, da
 * mettere al posto delle vecchie; `vuote` = aste con tutte le foto controllate e nessuna approvata, che restano senza foto.
 */
export interface Rifacimento {
  conFoto: Set<number>;
  vuote: Set<number>;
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
