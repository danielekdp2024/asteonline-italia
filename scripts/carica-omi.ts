/**
 * npm run omi:carica -- file1.json[.gz] file2.json[.gz] …
 * Carica nel database (DATABASE_URL) le zone OMI e le quotazioni di uno o più comuni, nel formato che
 * RADAR cattura dai servizi pubblici dell'Agenzia delle Entrate; poi ricalcola la zona OMI delle aste
 * in corso. Fonte dei dati: Agenzia delle Entrate – OMI (da citare dove si mostrano le quotazioni).
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { connettiPostgres } from "../src/db/repo.js";
import { caricaOmi, leggiOmi } from "../src/fonti/omi.js";

const file = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!file.length || !process.env.DATABASE_URL) {
  console.error("Uso: DATABASE_URL=… npm run omi:carica -- viterbo-20252.json.gz [altri file]");
  process.exit(1);
}
const conn = await connettiPostgres(process.env.DATABASE_URL);
try {
  for (const f of file) {
    const grezzo = readFileSync(f);
    const zone = leggiOmi(JSON.parse((f.endsWith(".gz") ? gunzipSync(grezzo) : grezzo).toString("utf8")));
    const n = await caricaOmi(conn.q, zone);
    console.log(`${f}: ${n.zone} zone, ${n.quotazioni} quotazioni (${zone[0]?.comune ?? "?"}, semestre ${zone[0]?.semestre ?? "?"})`);
  }
  const [{ n }] = await conn.q<{ n: number }>("select assegna_zone_omi(true) n");
  console.log(`Zona OMI ricalcolata per ${n} aste in corso.`);
} finally {
  await conn.chiudi();
}
