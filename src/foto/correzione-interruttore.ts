/**
 * Stampa i due interruttori per l'esportazione del mattino (sito-mattino.yml), una riga ciascuno da aggiungere a
 * $GITHUB_OUTPUT: «nuove=accesa|spenta» (A) e «ripasso=accesa|spenta» (B). Database illeggibile = tutto spento.
 */
import "dotenv/config";
import { connettiPostgres } from "../db/repo.js";
import { INTERRUTTORI_SQL, leggiInterruttori } from "./correzione.js";

const conn = await connettiPostgres(process.env.DATABASE_URL ?? "");
try {
  const i = leggiInterruttori(await conn.q<{ chiave: string; valore: unknown }>(INTERRUTTORI_SQL).catch(() => []));
  console.log(`nuove=${i.nuove ? "accesa" : "spenta"}\nripasso=${i.ripasso ? "accesa" : "spenta"}\nportali=${i.nuove && i.portali ? "accesa" : "spenta"}`);
} finally {
  await conn.chiudi();
}
