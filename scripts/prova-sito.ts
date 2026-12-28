/**
 * npm run prova:pubblica → pubblica sito/ sul sito di PROVA (workflow «Sito di prova», ramo «prova»).
 * Tutte le regole sono in src/sito/prova.ts. Legge solo le variabili dell'ambiente «prova»: se ne manca una si ferma.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { erroriProva, preparaCartella, ProvaBloccata, pubblicaProva, type Leggi, type Valori } from "../src/sito/prova.js";
import { Pubblicazione } from "../src/sito/pubblica.js";

const leggi: Leggi = async (url, accesso) => {
  const r = await fetch(url, {
    redirect: "manual",
    headers: accesso ? { Authorization: "Basic " + Buffer.from(`${accesso.utente}:${accesso.password}`).toString("base64") } : {},
    signal: AbortSignal.timeout(30_000),
  });
  return { stato: r.status, robots: r.headers.get("x-robots-tag"), corpo: await r.text().catch(() => "") };
};

/** La password come la vuole Apache (apr1). Passa da openssl sull'ingresso standard: mai tra gli argomenti. */
function impronta(password: string): string {
  const r = spawnSync("openssl", ["passwd", "-apr1", "-stdin"], { input: password + "\n", encoding: "utf8" });
  const riga = r.stdout?.trim() ?? "";
  if (r.status !== 0 || !riga.startsWith("$apr1$")) throw new ProvaBloccata("⛔ Sito di prova: non riesco a preparare la password (openssl passwd).");
  return riga;
}

try {
  const valori: Valori = { ...process.env };
  const errori = erroriProva(valori);
  if (errori.length) throw new ProvaBloccata("⛔ Sito di prova: non pubblico nulla.\n" + errori.map((x) => `   - ${x}`).join("\n") + "\n   Dove si impostano: GitHub → Settings → Environments → prova.");
  const cartella = mkdtempSync(join(tmpdir(), "sito-prova-"));
  const file = preparaCartella("sito", cartella, { utente: valori.PROVA_UTENTE!, impronta: impronta(valori.PROVA_PASSWORD!), percorsoHtpasswd: valori.HTPASSWD_PERCORSO! });
  const ftp = await Pubblicazione.collega();
  try {
    await pubblicaProva({ valori, cartella, file, ftp, leggi });
  } finally {
    ftp.close();
  }
} catch (e) {
  if (!(e instanceof ProvaBloccata)) throw e;
  console.error(e.message);
  process.exit(1);
}
