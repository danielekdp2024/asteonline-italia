/**
 * npm run quartieri:carica -- --comune 58091 --fonte "Roma Capitale – open data" [--campo-nome DEN_Z_URB] file.geojson
 * Carica nel database (DATABASE_URL) i confini dei quartieri di un comune da un GeoJSON in WGS84 e
 * ricalcola il quartiere delle aste in corso. Fonti decise il 2/12/2026: open data dei Comuni (Roma:
 * zone urbanistiche di Roma Capitale) e OpenStreetMap («© OpenStreetMap contributors (ODbL)»).
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { connettiPostgres } from "../src/db/repo.js";
import { caricaQuartieri, leggiQuartieri } from "../src/fonti/quartieri.js";

const argomenti = process.argv.slice(2);
const opzione = (n: string) => { const i = argomenti.indexOf(`--${n}`); return i >= 0 ? argomenti.splice(i, 2)[1] : undefined; };
const comune = Number(opzione("comune")), fonte = opzione("fonte"), campoNome = opzione("campo-nome"), livello = opzione("livello");
const [file] = argomenti;
if (!file || !comune || !fonte || !process.env.DATABASE_URL) {
  console.error('Uso: DATABASE_URL=… npm run quartieri:carica -- --comune 58091 --fonte "Roma Capitale – open data" file.geojson');
  process.exit(1);
}
const quartieri = leggiQuartieri(JSON.parse(readFileSync(file, "utf8")), { codComune: comune, fonte, campoNome, livello });
const conn = await connettiPostgres(process.env.DATABASE_URL);
try {
  const n = await caricaQuartieri(conn.q, quartieri);
  console.log(`${file}: ${n.quartieri} quartieri; quartiere ricalcolato per ${n.aste} aste in corso.`);
} finally {
  await conn.chiudi();
}
