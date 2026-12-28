/**
 * Scarica dal nostro archivio Google Drive (solo lettura) le foto di un elenco, per il controllo.
 * Uso: npx tsx scripts/controllo-foto/scarica_drive.mts <lista.json>   (campi: id, drive_file_id, path)
 * Riprende da dove si era fermato: salta i file già presenti.
 */
import "dotenv/config";
import { readFileSync, existsSync, writeFileSync, appendFileSync } from "node:fs";
import { Drive } from "../../src/storage/drive.js";
const lista = JSON.parse(readFileSync(process.argv[2], "utf8")) as { id: string; drive_file_id: string; path: string }[];
const d = new Drive();
const coda = lista.filter((x) => !existsSync(x.path));
console.log(`${coda.length} da scaricare su ${lista.length}`);
let i = 0, ok = 0, ko = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  while (i < coda.length) {
    const x = coda[i++];
    try { writeFileSync(x.path, await d.scarica(x.drive_file_id)); ok++; }
    catch (e) { ko++; appendFileSync(process.argv[2] + ".errori", `${x.id}\t${String(e).slice(0, 150)}\n`); }
    if ((ok + ko) % 200 === 0) console.log(`${ok + ko}/${coda.length}`);
  }
}));
console.log(`scaricate ${ok}, errori ${ko}`);
