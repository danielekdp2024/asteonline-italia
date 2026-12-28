/**
 * npm run db:ambiente -- <produzione|prova> [--prepara]
 * Si ferma (codice 1) se il database di DATABASE_URL non è dell'ambiente indicato. Non scrive nulla, tranne con
 * --prepara su un database VUOTO atteso «prova»: lo dichiara «prova», pronto per `npm run db:migra`.
 * Vedi src/ambiente-db.ts e supabase/migrations/0026_ambiente.sql.
 * Legge DATABASE_URL solo dall'ambiente, non dal file .env: su un Mac quel file è quello di produzione.
 */
import postgres from "postgres";
import { AmbienteSbagliato, controllaDatabase, type Ambiente } from "../src/ambiente-db.js";

const atteso = process.argv[2];
if (atteso !== "produzione" && atteso !== "prova") {
  console.error("Uso: npm run db:ambiente -- <produzione|prova> [--prepara]");
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error(`⛔ Manca DATABASE_URL: nessun database da controllare per l'ambiente «${atteso}».`);
  process.exit(1);
}
const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, onnotice: () => {} });
try {
  console.log(await controllaDatabase((testo) => sql.unsafe(testo) as Promise<Record<string, unknown>[]>, atteso as Ambiente, process.argv.includes("--prepara")));
} catch (e) {
  if (!(e instanceof AmbienteSbagliato)) throw e;
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await sql.end();
}
