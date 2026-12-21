/**
 * dati/.htaccess su Aruba (Daniele, 21/12/2026): carica il modello sito/htaccess-dati.txt come dati/.htaccess, che chiude
 * al web il manifest del giro. Il giro non lo carica mai (non è nel suo elenco) e le credenziali FTP stanno solo
 * nell'ambiente «produzione» di GitHub: per questo c'è un lavoro a mano, «Carica dati/.htaccess».
 *
 * Uso: tsx scripts/htaccess-dati.ts controlla | carica | togli
 *   controlla  guarda soltanto: c'è già un dati/.htaccess? cosa risponde il web?
 *   carica     lo carica solo se sul server non c'è, poi controlla dal web; se le schede non rispondono più lo toglie
 *   togli      lo cancella, solo se è uguale al modello
 * Un dati/.htaccess diverso dal modello non viene mai sovrascritto né cancellato: il lavoro si ferma e lo dice.
 *
 * Variabili: FTP_HOST, FTP_UTENTE, FTP_PASSWORD, FTP_CARTELLA (la cartella del sito, /www.<dominio>).
 */
import { readFileSync } from "node:fs";
import { Readable, Writable } from "node:stream";
import { fileAssente, leggiManifest, Pubblicazione } from "../src/sito/pubblica.js";

export type Azione = "controlla" | "carica" | "togli";
export const AZIONI: Azione[] = ["controlla", "carica", "togli"];
export const MODELLO = "sito/htaccess-dati.txt";

/** Che cosa fare, visto ciò che c'è sul server (null = il file non c'è). */
export function decidi(azione: Azione, sulServer: string | null, modello: string): "niente" | "carica" | "togli" | "ferma" {
  if (sulServer !== null && sulServer !== modello) return azione === "controlla" ? "niente" : "ferma";
  if (azione === "carica") return sulServer === null ? "carica" : "niente";
  if (azione === "togli") return sulServer === null ? "niente" : "togli";
  return "niente";
}

/** Il dominio del sito dalla cartella FTP: /www.dominio.it → www.dominio.it. */
export function dominio(cartella: string): string {
  const d = cartella.replace(/^\/+|\/+$/g, "");
  if (!/^www\.[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)) throw new Error(`FTP_CARTELLA «${cartella}» non è la cartella di un sito (/www.dominio.it)`);
  return d;
}

/** Un file del manifest per ciascun tipo che deve restare raggiungibile: una scheda e una foto. */
export function campioni(file: Record<string, unknown>): string[] {
  const chiavi = Object.keys(file).sort();
  return [chiavi.find((k) => /^dati\/aste\/.+\.json$/.test(k)), chiavi.find((k) => k.startsWith("dati/foto/"))].filter((k): k is string => !!k);
}

/**
 * Lettura dei controlli dal web dopo il caricamento. `aperti` devono rispondere 200, `chiusi` non devono più rispondere 200.
 * Torna i problemi trovati; `grave` se un file che deve restare raggiungibile non risponde (il sito è rotto: si toglie).
 */
export function esito(stati: Record<string, number>, aperti: string[], chiusi: string[]): { problemi: string[]; grave: boolean } {
  const rotti = aperti.filter((p) => stati[p] !== 200).map((p) => `${p} risponde ${stati[p]} invece di 200`);
  const esposti = chiusi.filter((p) => stati[p] === 200).map((p) => `${p} risponde ancora 200: non è protetto`);
  return { problemi: [...rotti, ...esposti], grave: rotti.length > 0 };
}

async function statiWeb(host: string, percorsi: string[]): Promise<Record<string, number>> {
  const stati: Record<string, number> = {};
  for (const p of percorsi) {
    try {
      // il parametro cambia a ogni chiamata: così non risponde una copia in memoria
      const r = await fetch(`https://${host}/${p}?controllo=${Date.now()}`, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(30_000) });
      stati[p] = r.status;
      await r.body?.cancel();
    } catch {
      stati[p] = 0;
    }
  }
  return stati;
}

async function main(): Promise<number> {
  const azione = process.argv[2] as Azione;
  if (!AZIONI.includes(azione)) throw new Error(`Azione «${process.argv[2] ?? ""}» non valida: ${AZIONI.join(", ")}`);
  const cartella = (process.env.FTP_CARTELLA ?? "").replace(/\/$/, "");
  const host = dominio(cartella);
  const modello = readFileSync(MODELLO, "utf8");
  const remoto = `${cartella}/dati/.htaccess`;
  const ftp = await Pubblicazione.collega();
  try {
    const scarica = async (percorso: string): Promise<string | null> => {
      const pezzi: Buffer[] = [];
      try {
        await ftp.downloadTo(new Writable({ write(c, _e, cb) { pezzi.push(c); cb(); } }), percorso);
      } catch (err) {
        if (fileAssente(err)) return null;
        throw err;
      }
      return Buffer.concat(pezzi).toString("utf8");
    };
    const sulServer = await scarica(remoto);
    const manifest = await scarica(`${cartella}/dati/manifest.json`);
    if (manifest === null) throw new Error("dati/manifest.json non c'è sul server: non è la cartella giusta, mi fermo.");
    const aperti = ["dati/indice.json", ...campioni(leggiManifest(manifest).file)];
    const chiusi = ["dati/manifest.json"];
    const mostra = (titolo: string, stati: Record<string, number>) =>
      console.log(`${titolo}\n${[...aperti, ...chiusi].map((p) => `   ${String(stati[p]).padStart(3)}  ${p}`).join("\n")}`);

    console.log(
      `🔎 ${host} — dati/.htaccess sul server: ${sulServer === null ? "non c'è" : sulServer === modello ? `c'è ed è uguale al modello (${sulServer.length} byte)` : `c'è ma è DIVERSO dal modello (${sulServer.length} byte, ${sulServer.split("\n").length} righe)`}`,
    );
    const prima = await statiWeb(host, [...aperti, ...chiusi]);
    mostra("🌐 Dal web, adesso:", prima);
    const cosa = decidi(azione, sulServer, modello);
    if (cosa === "ferma") {
      console.log("⛔ Sul server c'è un dati/.htaccess che non è il nostro modello: non lo tocco. Va guardato a mano.");
      return 1;
    }
    if (cosa === "niente") {
      console.log(azione === "controlla" ? "ℹ️ Solo controllo: niente caricato, niente cancellato." : "ℹ️ Niente da fare: il server è già come richiesto.");
      return 0;
    }
    if (cosa === "togli") {
      await ftp.remove(remoto);
      mostra("🗑️ dati/.htaccess cancellato. Dal web, dopo:", await statiWeb(host, [...aperti, ...chiusi]));
      return 0;
    }
    const rottiPrima = aperti.filter((p) => prima[p] !== 200);
    if (rottiPrima.length) {
      console.log(`⛔ Prima ancora di caricare, non rispondono 200: ${rottiPrima.join(", ")}. Non carico niente.`);
      return 1;
    }
    await ftp.uploadFrom(Readable.from([modello]), remoto);
    const dopo = await statiWeb(host, [...aperti, ...chiusi]);
    mostra("⬆️ dati/.htaccess caricato. Dal web, dopo:", dopo);
    const { problemi, grave } = esito(dopo, aperti, chiusi);
    if (!problemi.length) {
      console.log("✅ Il manifest non è più raggiungibile dal web; indice, schede e foto rispondono come prima.");
      return 0;
    }
    // qualcosa non va: si torna a com'era, così il sito non resta né rotto né con un file inutile
    await ftp.remove(remoto);
    mostra(`⛔ ${problemi.join("; ")}. dati/.htaccess tolto di nuovo. Dal web, dopo la rimozione:`, await statiWeb(host, [...aperti, ...chiusi]));
    if (grave) console.log("   (i file del sito non rispondevano: controllare subito che ora siano tornati a 200)");
    return 1;
  } finally {
    ftp.close();
  }
}

if (process.argv[1]?.endsWith("htaccess-dati.ts")) {
  main().then(
    (codice) => process.exit(codice),
    (err) => {
      console.error(`⛔ ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    },
  );
}
