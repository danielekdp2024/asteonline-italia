/**
 * Numero di versione nei link alle risorse del sito (Daniele, 10/12/2026: problema di cache).
 *
 * Il server (Aruba) non manda intestazioni di cache: senza versione il browser può tenersi un vecchio styles.css o app.js.
 * Con il .htaccess (sito/htaccess-cache.txt) le pagine .html e .php si ricontrollano sempre; css, js, svg, pdf e immagini
 * restano in cache, e per questo ogni link porta ?v=<impronta del contenuto del file>: cambia il file, cambia il link.
 *
 *   npm run sito:versioni              → aggiorna i ?v= in tutte le pagine sito/*.html
 *   npm run sito:versioni -- --controlla → solo controllo (lo fa anche la prova in test/versioni-sito.test.ts)
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const SITO = join(import.meta.dirname, "..", "..", "sito");
// assets/kit/moments/: moduli che si importano a vicenda senza versione (import './lib.js'): con ?v= solo nei link il
// browser li scaricherebbe due volte. Sono file del kit, non cambiano: restano senza versione.
export const ESCLUSI = /^assets\/kit\/moments\//;
const RX = /\b(href|src)="((?!https?:|\/\/|#|mailto:|assets\/kit\/moments\/)[^"?#]+\.(?:css|js|svg|pdf|png|jpe?g|webp))(?:\?v=[^"]*)?"/g;

export function impronta(file: string): string {
  return createHash("md5").update(readFileSync(file)).digest("hex").slice(0, 8);
}

/** Pagina con i ?v= giusti; mancanti: link a file che non esistono. */
export function versiona(html: string, cartella = SITO): { html: string; mancanti: string[] } {
  const mancanti: string[] = [];
  const nuovo = html.replace(RX, (tutto, attr: string, percorso: string) => {
    const f = join(cartella, percorso);
    if (!existsSync(f)) { mancanti.push(percorso); return tutto; }
    return `${attr}="${percorso}?v=${impronta(f)}"`;
  });
  // srcset="a.webp 400w, b.webp 800w" (copertina del libro, 11/12): ogni immagine con la sua versione
  const conSrcset = nuovo.replace(/\bsrcset="([^"]+)"/g, (_t, elenco: string) => {
    const voci = elenco.split(",").map((voce) => {
      const [url, ...descr] = voce.trim().split(/\s+/);
      const percorso = url.replace(/\?v=.*$/, "");
      if (/^(https?:|\/\/|data:)/.test(percorso) || !/\.(png|jpe?g|webp|svg)$/.test(percorso)) return voce.trim();
      const f = join(cartella, percorso);
      if (!existsSync(f)) { mancanti.push(percorso); return voce.trim(); }
      return [`${percorso}?v=${impronta(f)}`, ...descr].join(" ");
    });
    return `srcset="${voci.join(", ")}"`;
  });
  return { html: conSrcset, mancanti };
}

export function pagine(cartella = SITO): string[] {
  return readdirSync(cartella).filter((f) => f.endsWith(".html"));
}

/** Pagine da aggiornare (nome → html nuovo). */
export function daAggiornare(cartella = SITO): Map<string, string> {
  const out = new Map<string, string>();
  for (const p of pagine(cartella)) {
    const vecchio = readFileSync(join(cartella, p), "utf8");
    const { html } = versiona(vecchio, cartella);
    if (html !== vecchio) out.set(p, html);
  }
  return out;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop()!)) {
  const diff = daAggiornare();
  if (process.argv.includes("--controlla")) {
    if (diff.size) { console.error("Versioni da aggiornare (npm run sito:versioni): " + [...diff.keys()].join(", ")); process.exit(1); }
    console.log("Versioni dei link aggiornate.");
  } else {
    for (const [p, html] of diff) writeFileSync(join(SITO, p), html);
    console.log(diff.size ? "Aggiornate: " + [...diff.keys()].join(", ") : "Niente da aggiornare.");
  }
}
