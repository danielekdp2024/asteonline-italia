/**
 * Cancellazione automatica delle richieste dal sito (migration 0014): richiesta, link ed email dopo 12 mesi,
 * impronta dell'IP dopo 30 giorni. Si lancia ogni giorno dal workflow «pulizia-richieste».
 *   npm run db:pulizia
 */
import "dotenv/config";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL mancante");
  process.exit(1);
}
const sql = postgres(url, { max: 1 });
try {
  const [r] = await sql<{ r: { ip_azzerati: number; righe_cancellate: number } }[]>`select richieste_pulizia() as r`;
  console.log(`Pulizia richieste: ${r.r.righe_cancellate} richieste cancellate, ${r.r.ip_azzerati} impronte IP azzerate.`);
  // contatti delle liste (migration 0019): solo l'impronta IP dopo 30 giorni; finché la migration non c'è, si salta
  const [c] = await sql<{ n: number | null }[]>`select case when to_regproc('contatti_pulizia') is null then null else contatti_pulizia() end as n`;
  if (c.n !== null) console.log(`Pulizia contatti delle liste: ${c.n} impronte IP azzerate.`);
} finally {
  await sql.end();
}
