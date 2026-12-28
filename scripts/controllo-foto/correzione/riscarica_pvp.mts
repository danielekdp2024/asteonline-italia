// Riscarica dal PVP alcune foto (es. file vuoti nell'archivio). Una richiesta alla volta, pausa 6 s,
// al primo errore si ferma (nessun nuovo tentativo automatico). Scrive solo nella cartella indicata.
// uso: npx tsx riscarica_pvp.mts lista.json cartella_uscita
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { Endpoint, cacheSuFile } from "../../../src/pvp/discovery.js";
import { scaricaAllegato } from "../../../src/pvp/dettaglio.js";
const [lista, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const L = JSON.parse(readFileSync(lista, "utf8")) as { asta: number; n: number; url_pvp: string }[];
const ep = new Endpoint(cacheSuFile(`${process.env.HOME}/asteonline-italia/.cache/pvp-endpoint.json`));
for (const [k, x] of L.entries()) {
  if (k) await new Promise((r) => setTimeout(r, 6000));
  try {
    const b = await scaricaAllegato(ep, x.url_pvp);
    const f = `${out}/${x.asta}_${String(x.n).padStart(2, "0")}.jpg`;
    writeFileSync(f, b);
    console.log(`${x.asta}/${x.n}: ${b.length} byte`);
  } catch (e) {
    console.log(`${x.asta}/${x.n}: ERRORE ${(e as Error).message.slice(0, 160)} — mi fermo`);
    process.exit(2);
  }
}
