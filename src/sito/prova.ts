/**
 * Sito di PROVA (aoi-prova.it, Daniele 17/12/2026): un hosting separato dove provare il sito prima di pubblicarlo.
 *
 * Regole, tutte controllate qui prima di caricare qualcosa:
 *   · si pubblica solo dal ramo «prova», nell'ambiente «prova» di GitHub, mai da main;
 *   · ogni valore deve esserci: se ne manca uno il lavoro si ferma con il suo nome. Nessun valore di ripiego;
 *   · nessun valore può essere quello di produzione. GitHub, se nell'ambiente «prova» manca un segreto o una variabile,
 *     passa in silenzio quello con lo stesso nome a livello di repository: per questo si controlla anche la destinazione
 *     (lo spazio FTP non deve contenere la cartella del sito vero);
 *   · il sito di prova è chiuso da una password (.htaccess) e fuori dai motori di ricerca (intestazione e meta noindex);
 *   · la protezione si carica PER PRIMA e si verifica (il sito deve rispondere 401) prima di caricare le pagine.
 */
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { Ftp } from "./pubblica.js";

/** Ciò che identifica la produzione: nessun valore dell'ambiente di prova può contenerlo. */
export const SEGNI_PRODUZIONE = ["asteonlineitalia"];
const diProduzione = (valore: string) => SEGNI_PRODUZIONE.some((s) => valore.toLowerCase().includes(s));

/** File di sito/ che non vanno sul sito di prova: dati (li carica l'esportazione), esempi, appunti, pagine di gestione. */
const ESCLUSI = [/^dati(\/|$)/, /^gestione(\/|$)/, /\.esempio\.php$/, /\.md$/i, /^htaccess-cache\.txt$/, /(^|\/)\./];

export type Valori = Record<string, string | undefined>;
const SEGRETI = ["FTP_HOST", "FTP_UTENTE", "FTP_PASSWORD", "PROVA_PASSWORD"];
const VARIABILI = ["FTP_CARTELLA", "SITO_URL", "PROVA_UTENTE", "HTPASSWD_PERCORSO"];

/** Gli errori che impediscono di pubblicare il sito di prova (elenco vuoto: si può). Mai il valore di un segreto. */
export function erroriProva(v: Valori): string[] {
  const e: string[] = [];
  if (v.AMBIENTE !== "prova") e.push(`la variabile AMBIENTE vale «${v.AMBIENTE ?? ""}»: il sito di prova si pubblica solo nell'ambiente «prova» (AMBIENTE=prova)`);
  if (v.RAMO !== "prova") e.push(`il ramo è «${v.RAMO ?? ""}»: il sito di prova si pubblica solo dal ramo «prova», mai da main`);
  for (const n of SEGRETI) if (!v[n]) e.push(`manca il segreto ${n}`);
  for (const n of VARIABILI) if (!v[n]) e.push(`manca la variabile ${n}`);
  for (const n of ["FTP_HOST", "FTP_CARTELLA", "SITO_URL", "HTPASSWD_PERCORSO"])
    if (v[n] && diProduzione(v[n]!)) e.push(`${n} è un valore di PRODUZIONE (contiene «${SEGNI_PRODUZIONE.find((s) => v[n]!.toLowerCase().includes(s))}»): nell'ambiente «prova» manca, e GitHub ha passato quello del repository`);
  if (v.FTP_CARTELLA && !/^\/[^\s]+[^/\s]$/.test(v.FTP_CARTELLA)) e.push("FTP_CARTELLA deve essere una cartella del server, per esempio /www.aoi-prova.it (non «/» e senza barra finale)");
  if (v.SITO_URL && !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/i.test(v.SITO_URL)) e.push("SITO_URL deve essere l'indirizzo del sito di prova con https e senza barra finale, per esempio https://www.aoi-prova.it");
  if (v.PROVA_UTENTE && !/^[A-Za-z0-9._-]{3,40}$/.test(v.PROVA_UTENTE)) e.push("PROVA_UTENTE: da 3 a 40 caratteri tra lettere, cifre, punto, trattino e trattino basso");
  if (v.PROVA_PASSWORD && v.PROVA_PASSWORD.length < 12) e.push("PROVA_PASSWORD: almeno 12 caratteri");
  if (v.HTPASSWD_PERCORSO && !/^\/\S+\/\.htpasswd$/.test(v.HTPASSWD_PERCORSO)) e.push("HTPASSWD_PERCORSO deve essere il percorso completo sul server del file .htpasswd, per esempio /web/htdocs/www.aoi-prova.it/home/.htpasswd");
  return e;
}

/** La pagina con il meta «noindex, nofollow» (sostituisce quello che c'è). Una pagina senza <head> è un errore. */
export function conNoindex(html: string): string {
  const meta = '<meta name="robots" content="noindex, nofollow">';
  if (/<meta\s+name=["']robots["'][^>]*>/i.test(html)) return html.replace(/<meta\s+name=["']robots["'][^>]*>/gi, meta);
  if (!/<head[^>]*>/i.test(html)) throw new Error("pagina senza <head>: non so dove mettere il noindex");
  return html.replace(/<head[^>]*>/i, (h) => h + meta);
}

/** Il file .htaccess del sito di prova: password su tutto, noindex su tutto, poi le regole di cache del sito vero. */
export function htaccessProva(percorsoHtpasswd: string, cache: string): string {
  return [
    "# Sito di PROVA. File scritto dal workflow «Sito di prova» a ogni pubblicazione: non modificarlo a mano.",
    "# 1) Password su tutto il sito.",
    "AuthType Basic",
    'AuthName "Sito di prova"',
    `AuthUserFile "${percorsoHtpasswd}"`,
    "Require valid-user",
    "# 2) Nessuna pagina nei motori di ricerca (vale anche per PHP, PDF e immagini).",
    "<IfModule mod_headers.c>",
    '  Header always set X-Robots-Tag "noindex, nofollow, noarchive"',
    "</IfModule>",
    "# 3) I file .ht* non si scaricano.",
    '<FilesMatch "^\\.ht">',
    "  Require all denied",
    "</FilesMatch>",
    "",
    cache.trim(),
    "",
  ].join("\n");
}

/** I file di una cartella, con il percorso relativo (barre dritte), in ordine. */
function elenco(cartella: string, base = cartella): string[] {
  return readdirSync(cartella).sort().flatMap((n) => {
    const p = join(cartella, n);
    return statSync(p).isDirectory() ? elenco(p, base) : [relative(base, p).split("\\").join("/")];
  });
}

/** robots.txt del sito di prova (Daniele, 22/12/2026): vieta tutto a tutti i motori. Sostituisce quello del sito vero, se c'è. */
export const ROBOTS_PROVA = "User-agent: *\nDisallow: /\n";

/** I file di protezione: vanno caricati prima di tutti gli altri. `ambiente-sito.php` dice ai PHP che il sito è di prova. */
export const PROTEZIONE = [".htpasswd", ".htaccess", "ambiente-sito.php"];

/**
 * Copia sito/ in `uscita` come va sul sito di prova: senza i file esclusi, con il noindex in ogni pagina e con i
 * file di protezione. `impronta` è la password già trasformata (mai in chiaro). Restituisce i file, protezione in testa.
 */
export function preparaCartella(sito: string, uscita: string, o: { utente: string; impronta: string; percorsoHtpasswd: string }): string[] {
  mkdirSync(uscita, { recursive: true });
  const file = elenco(sito).filter((f) => !ESCLUSI.some((r) => r.test(f)));
  for (const f of file) {
    mkdirSync(join(uscita, f, ".."), { recursive: true });
    if (/\.html?$/i.test(f)) writeFileSync(join(uscita, f), conNoindex(readFileSync(join(sito, f), "utf8")));
    else cpSync(join(sito, f), join(uscita, f));
  }
  writeFileSync(join(uscita, ".htpasswd"), `${o.utente}:${o.impronta}\n`);
  writeFileSync(join(uscita, ".htaccess"), htaccessProva(o.percorsoHtpasswd, readFileSync(join(sito, "htaccess-cache.txt"), "utf8")));
  writeFileSync(join(uscita, "ambiente-sito.php"), "<?php // scritto dal workflow «Sito di prova»: dice ai PHP che questo è il sito di prova\nreturn 'prova';\n");
  // mai il robots.txt o la mappa del sito vero: qui i motori non devono entrare né trovare un elenco di pagine
  writeFileSync(join(uscita, "robots.txt"), ROBOTS_PROVA);
  const senzaMappe = file.filter((f) => f !== "robots.txt" && !/^sitemap[^/]*\.xml$/i.test(f));
  for (const f of file) if (/^sitemap[^/]*\.xml$/i.test(f)) rmSync(join(uscita, f), { force: true });
  return [...PROTEZIONE, "robots.txt", ...senzaMappe];
}

export interface Risposta { stato: number; robots: string | null }
/** Legge un indirizzo del sito, con o senza la password. */
export type Leggi = (url: string, accesso?: { utente: string; password: string }) => Promise<Risposta>;

export class ProvaBloccata extends Error {}

/**
 * Carica sul sito di prova la cartella preparata. Ordine: controllo dei valori, controllo che lo spazio FTP non sia
 * quello di produzione, protezione, verifica che il sito chieda la password, pagine, verifica finale.
 * Se una verifica fallisce si ferma lì: le pagine non vengono caricate su un sito aperto.
 */
export async function pubblicaProva(o: { valori: Valori; cartella: string; file: string[]; ftp: Ftp; leggi: Leggi; log?: (riga: string) => void }): Promise<number> {
  const { valori: v, ftp, leggi } = o;
  const log = o.log ?? console.log;
  const errori = erroriProva(v);
  if (errori.length) throw new ProvaBloccata("⛔ Sito di prova: non pubblico nulla.\n" + errori.map((x) => `   - ${x}`).join("\n") + "\n   Dove si impostano: GitHub → Settings → Environments → prova.");
  const radice = (await ftp.list("/")).map((x) => x.name);
  const vera = radice.find(diProduzione);
  if (vera) throw new ProvaBloccata(`⛔ Sito di prova: lo spazio FTP contiene «${vera}», quindi è quello di PRODUZIONE. Non ho caricato nulla. Nell'ambiente «prova» mancano i segreti FTP e GitHub ha passato quelli del repository.`);

  const base = v.FTP_CARTELLA!;
  const sito = v.SITO_URL!;
  const carica = async (f: string) => {
    await ftp.ensureDir(f.includes("/") ? `${base}/${f.slice(0, f.lastIndexOf("/"))}` : base);
    await ftp.uploadFrom(join(o.cartella, f), `${base}/${f}`);
  };
  for (const f of PROTEZIONE) await carica(f);
  log(`🔒 Protezione caricata in ${base} (${PROTEZIONE.join(", ")}).`);

  const chiuso = await leggi(sito + "/");
  if (chiuso.stato !== 401)
    throw new ProvaBloccata(`⛔ Sito di prova: ${sito}/ risponde ${chiuso.stato} invece di 401 (richiesta di password). Le pagine NON sono state caricate.` +
      (chiuso.stato >= 500 ? " Un errore 500 qui di solito vuol dire che HTPASSWD_PERCORSO non è il percorso giusto del file sul server." : "") +
      (chiuso.stato === 200 ? " Il server non sta leggendo il file .htaccess, oppure FTP_CARTELLA non è la cartella di questo sito." : ""));
  const htpasswd = await leggi(sito + "/.htpasswd", { utente: v.PROVA_UTENTE!, password: v.PROVA_PASSWORD! });
  if (htpasswd.stato === 200) throw new ProvaBloccata(`⛔ Sito di prova: il file .htpasswd si scarica da ${sito}/.htpasswd. Le pagine NON sono state caricate.`);

  const pagine = o.file.filter((f) => !PROTEZIONE.includes(f));
  for (const f of pagine) await carica(f);
  log(`📤 Caricati ${pagine.length} file del sito di prova.`);

  const aperto = await leggi(sito + "/", { utente: v.PROVA_UTENTE!, password: v.PROVA_PASSWORD! });
  if (aperto.stato !== 200) throw new ProvaBloccata(`⛔ Sito di prova: con utente e password ${sito}/ risponde ${aperto.stato} invece di 200. Controlla PROVA_UTENTE e PROVA_PASSWORD.`);
  if (!/noindex/i.test(aperto.robots ?? "")) throw new ProvaBloccata(`⛔ Sito di prova: ${sito}/ non manda l'intestazione X-Robots-Tag con noindex (il server non applica mod_headers). Le pagine hanno comunque il meta noindex e la password.`);
  const interna = pagine.find((f) => /\.html$/.test(f) && f !== "index.html");
  if (interna && (await leggi(`${sito}/${interna}`)).stato !== 401) throw new ProvaBloccata(`⛔ Sito di prova: ${sito}/${interna} si apre senza password.`);
  log(`✓ Sito di prova pubblicato: ${sito} chiede la password e risponde noindex.`);
  return pagine.length;
}
