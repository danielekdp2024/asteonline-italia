/**
 * Prova su 30 aste Fallco (Daniele, 29/12/2026 sera, punto 5: accordo del 21/12 pagato e validato dal legale, rimozione
 * del marchio compresa). Prepara la cartella della prova: scarica dal NOSTRO archivio Drive gli originali delle foto
 * scelte (prova30_fallco_scelta.json) e scrive lista.json per prova_v4.sh. Nessuna chiamata all'API, nessuna scrittura
 * su Drive o nel database: solo file locali.
 *
 * Uso (cwd con il .env, es. ~/asteonline-italia-controllo-foto):
 *   npx tsx scripts/controllo-foto/correzione/prepara_prova_fallco.mts <scelta.json> <cartella>
 * Poi, il 2/1 e con l'ok di Daniele, la correzione v4 con il Batch (ramo spesa-correzione, PR #149):
 *   FOTO_CORREZIONE_BATCH=1 zsh <ramo>/scripts/controllo-foto/correzione/prova_v4.sh <cartella> 0.30
 * Per ora si controllano solo le foto che servono (8, terreni e box 3); la riserva resta in scelta.json.
 */
import "dotenv/config";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Drive } from "../../../src/storage/drive.js";

const [sceltaF, dir] = process.argv.slice(2);
type Foto = { id: number; ordine: number; drive_file_id: string };
type Asta = { asta: number; categoria: string; provincia: string | null; vendita: string; da_controllare: Foto[] };
const scelta = JSON.parse(readFileSync(sceltaF, "utf8")) as { aste: Asta[] };
mkdirSync(join(dir, "originali"), { recursive: true });
const drive = new Drive();
const lista: unknown[] = [];
let errori = 0;
for (const a of scelta.aste) {
  for (const [k, f] of a.da_controllare.entries()) {
    const id = `${a.asta}/${String(k + 1).padStart(2, "0")}`;
    const p = join(dir, "originali", `${a.asta}_${String(k + 1).padStart(2, "0")}.jpg`);
    try {
      if (!existsSync(p)) writeFileSync(p, await drive.scarica(f.drive_file_id));
      lista.push({ id, path: p, id_img: f.id, asta: a.asta, provincia: a.provincia ?? "XX", categoria: a.categoria, vendita: a.vendita, gruppo: "fallco" });
    } catch (err) {
      errori++;
      console.warn(`${id}: originale non scaricato (${err instanceof Error ? err.message : err})`);
    }
  }
}
writeFileSync(join(dir, "lista.json"), JSON.stringify(lista));
console.log(`${lista.length} foto pronte in ${dir} (${errori} non scaricate)`);
