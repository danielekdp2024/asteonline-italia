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
 *   · la protezione si carica PER PRIMA e si verifica (il sito deve rispondere 401) prima di caricare le pagine;
 *   · alla fine, con la password deve aprirsi la NOSTRA pagina (non una pagina del fornitore) e senza password tutto
 *     deve restare chiuso, anche dopo che una pagina è stata aperta con la password (verificaChiusura).
 */
import { copiaConProdotto, leggiProdotto, riversiona } from "./prodotto.js";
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

/**
 * Il file .htaccess del sito di prova: la nostra pagina principale, password su tutto, noindex su tutto, poi le regole
 * di cache del sito vero.
 * DirectoryIndex (28/12/2026): nella cartella dell'hosting restano i file del fornitore (index.php «Sito in
 * costruzione», che non si cancellano): senza questa riga il server potrebbe aprire quello al posto di index.html.
 */
export function htaccessProva(percorsoHtpasswd: string, cache: string): string {
  return [
    "# Sito di PROVA. File scritto dal workflow «Sito di prova» a ogni pubblicazione: non modificarlo a mano.",
    "# 0) La pagina principale è la nostra, non quella lasciata dal fornitore dell'hosting.",
    "DirectoryIndex index.html",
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

/**
 * Interruttori di funzioni-scheda.js accesi SOLO sul sito di prova (Daniele, 29/12/2026: «Accendi sul sito di prova la
 * regola solo residenziale»). Nel file del repository restano spenti: il sito vero non cambia finché Daniele non li accende lì.
 */
export const INTERRUTTORI_PROVA = ["soloResidenziale"];
export function conInterruttoriProva(js: string): string {
  let out = js;
  for (const voce of INTERRUTTORI_PROVA) {
    const rx = new RegExp(`(\\b${voce}\\s*:\\s*)false\\b`, "g");
    if ((out.match(rx) ?? []).length !== 1) throw new ProvaBloccata(`⛔ Sito di prova: in funzioni-scheda.js non trovo l'interruttore «${voce}: false» (una volta sola). Non pubblico nulla.`);
    out = out.replace(rx, "$1true");
  }
  return out;
}

/** I file di protezione: vanno caricati prima di tutti gli altri. `ambiente-sito.php` dice ai PHP che il sito è di prova. */
export const PROTEZIONE = [".htpasswd", ".htaccess", "ambiente-sito.php"];

/**
 * Copia sito/ in `uscita` come va sul sito di prova: senza i file esclusi, con il noindex in ogni pagina e con i
 * file di protezione. `impronta` è la password già trasformata (mai in chiaro). Restituisce i file, protezione in testa.
 */
export function preparaCartella(sito: string, uscita: string, o: { utente: string; impronta: string; percorsoHtpasswd: string }): string[] {
  mkdirSync(uscita, { recursive: true });
  const file = elenco(sito).filter((f) => !ESCLUSI.some((r) => r.test(f)));
  // il nome del prodotto (config/prodotto.json) al posto dei segni {{PRODOTTO}} e {{PRODOTTI}}, poi i ?v= ricalcolati sui
  // file pronti; per ultimo il noindex. Gli interruttori accesi solo sul sito di prova stanno in INTERRUTTORI_PROVA.
  const prodotto = leggiProdotto();
  for (const f of file) copiaConProdotto(sito, uscita, f, prodotto);
  if (file.includes("funzioni-scheda.js")) writeFileSync(join(uscita, "funzioni-scheda.js"), conInterruttoriProva(readFileSync(join(uscita, "funzioni-scheda.js"), "utf8")));
  riversiona(uscita, file);
  for (const f of file) if (/\.html?$/i.test(f)) writeFileSync(join(uscita, f), conNoindex(readFileSync(join(uscita, f), "utf8")));
  writeFileSync(join(uscita, ".htpasswd"), `${o.utente}:${o.impronta}\n`);
  writeFileSync(join(uscita, ".htaccess"), htaccessProva(o.percorsoHtpasswd, readFileSync(join(sito, "htaccess-cache.txt"), "utf8")));
  writeFileSync(join(uscita, "ambiente-sito.php"), "<?php // scritto dal workflow «Sito di prova»: dice ai PHP che questo è il sito di prova\nreturn 'prova';\n");
  // mai il robots.txt o la mappa del sito vero: qui i motori non devono entrare né trovare un elenco di pagine
  writeFileSync(join(uscita, "robots.txt"), ROBOTS_PROVA);
  const senzaMappe = file.filter((f) => f !== "robots.txt" && !/^sitemap[^/]*\.xml$/i.test(f));
  for (const f of file) if (/^sitemap[^/]*\.xml$/i.test(f)) rmSync(join(uscita, f), { force: true });
  return [...PROTEZIONE, "robots.txt", ...senzaMappe];
}

export interface Risposta {
  stato: number;
  robots: string | null;
  /** il testo della risposta (serve a riconoscere la nostra pagina); assente se non letto */
  corpo?: string;
}
/** Legge un indirizzo del sito, con o senza la password. */
export type Leggi = (url: string, accesso?: { utente: string; password: string }) => Promise<Risposta>;

export class ProvaBloccata extends Error {}

/**
 * Quante volte si chiede al sito «chiedi la password?» prima di fermarsi, e quanto si aspetta tra una e l'altra.
 * 28/12/2026: caricata la protezione, per alcuni minuti l'indirizzo principale ha continuato a rispondere 200 con la
 * pagina di cortesia tenuta in memoria dal fornitore (cache di Aruba). In tutto si aspetta al massimo due minuti e mezzo.
 */
export const TENTATIVI_PASSWORD = 6;
export const PAUSA_PASSWORD_MS = 30_000;
const pausa = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Il titolo di una pagina, come segno per riconoscerla. Una pagina senza titolo non si può riconoscere. */
export function titoloPagina(html: string): string | null {
  const t = /<title[^>]*>([^<]+)<\/title>/i.exec(html)?.[1]?.replace(/\s+/g, " ").trim();
  return t || null;
}

/** true se `corpo` è la pagina `nostra`: stesso titolo. */
export function eLaNostraPagina(corpo: string | undefined, nostra: string): boolean {
  const atteso = titoloPagina(nostra);
  return !!atteso && titoloPagina(corpo ?? "") === atteso;
}

/**
 * Carica sul sito di prova la cartella preparata. Ordine: controllo dei valori, controllo che lo spazio FTP non sia
 * quello di produzione, protezione, verifica che il sito chieda la password, pagine, verifica finale.
 * Se una verifica fallisce si ferma lì: le pagine non vengono caricate su un sito aperto.
 */
export async function pubblicaProva(o: {
  valori: Valori; cartella: string; file: string[]; ftp: Ftp; leggi: Leggi; log?: (riga: string) => void;
  /** attesa tra un tentativo e l'altro (sostituibile nei test) */
  aspetta?: (ms: number) => Promise<void>;
}): Promise<number> {
  const { valori: v, ftp, leggi } = o;
  const log = o.log ?? console.log;
  const aspetta = o.aspetta ?? pausa;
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

  let chiuso = await leggi(sito + "/");
  // 200 subito dopo aver caricato la protezione può essere una pagina vecchia tenuta in memoria dal fornitore: si riprova
  for (let t = 1; chiuso.stato === 200 && t < TENTATIVI_PASSWORD; t++) {
    log(`⏳ ${sito}/ risponde ancora 200 invece di 401: riprovo tra ${PAUSA_PASSWORD_MS / 1000} s (tentativo ${t} di ${TENTATIVI_PASSWORD}).`);
    await aspetta(PAUSA_PASSWORD_MS);
    chiuso = await leggi(sito + "/");
  }
  if (chiuso.stato !== 401)
    throw new ProvaBloccata(`⛔ Sito di prova: ${sito}/ risponde ${chiuso.stato} invece di 401 (richiesta di password). Le pagine NON sono state caricate.` +
      (chiuso.stato >= 500 ? " Un errore 500 qui di solito vuol dire che HTPASSWD_PERCORSO non è il percorso giusto del file sul server." : "") +
      (chiuso.stato === 200 ? ` Provato ${TENTATIVI_PASSWORD} volte. Il server non sta leggendo il file .htaccess, oppure FTP_CARTELLA non è la cartella di questo sito, oppure il fornitore tiene in memoria una pagina vecchia (su Aruba: HiSpeed Cache).` : ""));
  const htpasswd = await leggi(sito + "/.htpasswd", { utente: v.PROVA_UTENTE!, password: v.PROVA_PASSWORD! });
  if (htpasswd.stato === 200) throw new ProvaBloccata(`⛔ Sito di prova: il file .htpasswd si scarica da ${sito}/.htpasswd. Le pagine NON sono state caricate.`);

  const pagine = o.file.filter((f) => !PROTEZIONE.includes(f));
  for (const f of pagine) await carica(f);
  log(`📤 Caricati ${pagine.length} file del sito di prova.`);

  const aperto = await leggi(sito + "/", { utente: v.PROVA_UTENTE!, password: v.PROVA_PASSWORD! });
  if (aperto.stato !== 200) throw new ProvaBloccata(`⛔ Sito di prova: con utente e password ${sito}/ risponde ${aperto.stato} invece di 200. Controlla PROVA_UTENTE e PROVA_PASSWORD.`);
  if (!/noindex/i.test(aperto.robots ?? "")) throw new ProvaBloccata(`⛔ Sito di prova: ${sito}/ non manda l'intestazione X-Robots-Tag con noindex (il server non applica mod_headers). Le pagine hanno comunque il meta noindex e la password.`);
  // con la password deve aprirsi la NOSTRA pagina: 200 da solo non basta (index.php del fornitore risponde 200 anche lui)
  if (pagine.includes("index.html") && !eLaNostraPagina(aperto.corpo, readFileSync(join(o.cartella, "index.html"), "utf8")))
    throw new ProvaBloccata(`⛔ Sito di prova: con utente e password ${sito}/ apre un'altra pagina («${titoloPagina(aperto.corpo ?? "") ?? "senza titolo"}») invece della nostra. Di solito è la pagina lasciata dal fornitore (index.php) oppure una pagina vecchia tenuta in memoria.`);
  const interna = pagine.find((f) => /\.html$/.test(f) && f !== "index.html");
  if (interna && (await leggi(`${sito}/${interna}`)).stato !== 401) throw new ProvaBloccata(`⛔ Sito di prova: ${sito}/${interna} si apre senza password.`);
  log(`✓ Sito di prova pubblicato: ${sito} chiede la password, apre la nostra pagina e risponde noindex.`);
  return pagine.length;
}

/** I due file di impostazioni che Daniele crea a mano sul server: il lavoro non li carica e non li cancella. */
export const IMPOSTAZIONI_A_MANO = ["impostazioni-coda.php", "impostazioni-consulenza.php"];

/**
 * Riga di sola informazione sulla presenza di un file di impostazioni, da come risponde con la password: 200 = c'è
 * (un file PHP di impostazioni non stampa nulla), 404 = manca. Non ferma il lavoro: senza quei file il sito si apre,
 * sono i moduli a non funzionare.
 */
/**
 * Riga sulla strada sito → database: il listino pubblico (pagamento.php?listino=1) è la chiamata più semplice che passa
 * da impostazioni-coda.php. 200 = i moduli parlano con il database; altrimenti la causa che il sito di prova dichiara
 * («http 401» = chiave non accettata, «http 404» = indirizzo o funzione sbagliati, «curl 6» = indirizzo che non esiste).
 * Mai indirizzi né chiavi. Non ferma il lavoro, ma i moduli non funzionano finché non è a posto.
 */
export function rigaDatabase(stato: number, corpo: string | undefined): string {
  let j: { ok?: boolean; prodotti?: unknown[]; causa?: unknown } | null = null;
  try { j = JSON.parse(corpo ?? ""); } catch { /* non è JSON */ }
  if (stato === 200 && j?.ok && Array.isArray(j.prodotti)) return `✓ Moduli → database: il listino risponde (${j.prodotti.length} voci)`;
  const causa = typeof j?.causa === "string" && /^(http|curl) \d{1,3}$/.test(j.causa) ? j.causa : "non dichiarata";
  return `⚠️ Moduli → database: NON funziona (risposta ${stato}, causa ${causa}). Richieste e pagamenti dal sito di prova non partono: controllare supabase_url e anon_key in impostazioni-coda.php`;
}

export function rigaImpostazioni(nome: string, stato: number): string {
  if (stato === 200) return `✓ ${nome}: presente sul server`;
  if (stato === 404) return `⚠️ ${nome}: NON c'è sul server (i moduli che lo usano non funzionano finché non viene creato)`;
  return `⚠️ ${nome}: risponde ${stato} con la password, non so dire se c'è`;
}

/** Un indirizzo da verificare alla fine: che cosa è e, se serve, come riconoscere che è roba nostra. */
export interface DaVerificare { percorso: string; nome: string; nostro?: (corpo: string) => boolean }

/**
 * Verifica finale (Daniele, 28/12/2026): per ogni indirizzo, con la password si apre (ed è roba nostra), e SUBITO DOPO
 * senza password resta chiuso. L'ordine conta: se il fornitore tenesse in memoria la risposta data a chi ha la password,
 * la seconda lettura la mostrerebbe a tutti. Ogni indirizzo si chiede senza password più volte.
 * Restituisce le righe dell'esito; se qualcosa è aperto lancia ProvaBloccata con l'elenco.
 */
export async function verificaChiusura(o: {
  valori: Valori; indirizzi: DaVerificare[]; leggi: Leggi; aspetta?: (ms: number) => Promise<void>; ripetizioni?: number; pausaMs?: number;
}): Promise<string[]> {
  const { valori: v, leggi } = o;
  const aspetta = o.aspetta ?? pausa;
  const accesso = { utente: v.PROVA_UTENTE!, password: v.PROVA_PASSWORD! };
  const righe: string[] = [], problemi: string[] = [];
  for (const i of o.indirizzi) {
    const url = `${v.SITO_URL}/${i.percorso}`;
    const con = await leggi(url, accesso);
    if (con.stato !== 200) problemi.push(`${i.nome} (/${i.percorso}): con la password risponde ${con.stato} invece di 200`);
    else if (i.nostro && !i.nostro(con.corpo ?? "")) problemi.push(`${i.nome} (/${i.percorso}): con la password si apre, ma non è il contenuto atteso`);
    let aperto: number | null = null;
    for (let t = 0; t < (o.ripetizioni ?? 3) && aperto === null; t++) {
      if (t) await aspetta(o.pausaMs ?? 5_000);
      const senza = await leggi(url);
      if (senza.stato !== 401) aperto = senza.stato;
    }
    if (aperto !== null) problemi.push(`${i.nome} (/${i.percorso}): SENZA password risponde ${aperto} invece di 401, dopo essere stato aperto con la password`);
    righe.push(`${aperto === null && con.stato === 200 ? "✓" : "⛔"} ${i.nome}: con la password ${con.stato}, senza password ${aperto ?? 401}`);
  }
  if (problemi.length) throw new ProvaBloccata("⛔ Sito di prova: la verifica finale non è passata.\n" + problemi.map((x) => `   - ${x}`).join("\n"));
  return righe;
}
