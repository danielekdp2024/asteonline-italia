/**
 * npm run db:ritorno-0031-0032              → PROVA A VUOTO: esegue il ritorno, controlla il risultato e annulla tutto
 * npm run db:ritorno-0031-0032 -- --applica → esegue il ritorno e lo conferma (solo con l'ok di Daniele)
 *
 * Torna indietro dalle migrazioni 0031 e 0032 sul database di DATABASE_URL: vedi src/ritorno-0031-0032.ts e
 * supabase/ritorno/0031_0032_ritorno.sql. Tutto in una transazione: o tutto o niente.
 * Dopo un ritorno confermato, `npm run db:migra` riapplica le due migrazioni.
 */
import "dotenv/config";
import postgres from "postgres";
import { ritorna } from "../src/ritorno-0031-0032.js";

const applica = process.argv.includes("--applica");
const sql = postgres(process.env.DATABASE_URL!, { max: 1, prepare: false, onnotice: () => {} });
class ProvaAVuoto extends Error {}
let esito: Awaited<ReturnType<typeof ritorna>> | undefined;
try {
  await sql.begin(async (tx) => {
    esito = await ritorna(async (testo) => (await tx.unsafe(testo)) as unknown as Record<string, unknown>[]);
    if (!applica) throw new ProvaAVuoto();
  });
} catch (e) {
  if (!(e instanceof ProvaAVuoto)) {
    console.error(`⛔ ${(e as Error).message}`);
    await sql.end();
    process.exit(1);
  }
}
const { prima } = esito!;
console.log(`Prima: migrazioni segnate ${prima.segnate.length ? prima.segnate.join(", ") : "nessuna delle due"}; ` +
  `funzioni nella versione nuova: ${prima.nuove.length ? prima.nuove.join(", ") : "nessuna"}.`);
console.log(applica
  ? "✅ Ritorno confermato: le tre funzioni sono quelle di prima, 0031 e 0032 non risultano più applicate. Per riapplicarle: npm run db:migra"
  : "✅ Prova a vuoto riuscita: il ritorno funziona su questo database. Nulla è stato cambiato (transazione annullata).");
await sql.end();
