/** Stampa «accesa» o «spenta»: lo legge l'esportazione del mattino (sito-mattino.yml) prima di fare qualunque cosa. */
import "dotenv/config";
import { connettiPostgres } from "../db/repo.js";
import { interruttoreAcceso } from "./correzione.js";

const conn = await connettiPostgres(process.env.DATABASE_URL ?? "");
try {
  const [c] = await conn.q<{ valore: unknown }>("select valore from pvp_config where chiave = 'correzione_foto'").catch(() => []);
  console.log(interruttoreAcceso(c?.valore) ? "accesa" : "spenta");
} finally {
  await conn.chiudi();
}
