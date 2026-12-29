/**
 * Registra in fonti_foto i PDF di foto già archiviati su Drive (interruttore C, Daniele 29/12/2026): la tabella si
 * riempie solo con gli allegati scaricati dopo il 27/12 (#134), quindi oggi ne conosce 85 su circa 5.200.
 *
 *   tsx src/foto/fonti-foto-registra.ts            → conta e basta (sola lettura)
 *   tsx src/foto/fonti-foto-registra.ts --scrivi   → registra (SCRITTURA nel database: solo con l'ok di Daniele)
 *
 * Restano fuori le aste con foto online (indice del sito): le foto presenti nel sito non si toccano.
 */
import "dotenv/config";
import { connettiPostgres } from "../db/repo.js";
import { asteConFotoOnline } from "./correzione.js";
import { DA_REGISTRARE_SQL } from "./estrazione.js";

const SITO = process.env.SITO_URL ?? "https://www.asteonlineitalia.it";

async function main() {
  const scrivi = process.argv.includes("--scrivi");
  const r = await fetch(`${SITO}/dati/indice.json`, { headers: { "user-agent": "fonti-foto" } });
  if (!r.ok) throw new Error(`indice del sito non letto (${r.status})`);
  const online = asteConFotoOnline(await r.json());
  const conn = await connettiPostgres(process.env.DATABASE_URL ?? "");
  try {
    const righe = await conn.q<{ id_allegato: string; id_annuncio: string }>(DA_REGISTRARE_SQL, [online]);
    console.log(`PDF di foto da registrare: ${righe.length}, in ${new Set(righe.map((x) => x.id_annuncio)).size} aste`);
    if (!scrivi) return console.log("sola lettura: per registrarli --scrivi (con l'ok di Daniele)");
    for (const x of righe)
      await conn.q(`insert into fonti_foto (id_allegato, id_annuncio, genere) values ($1, $2, 'pdf-foto') on conflict (id_allegato) do nothing`, [x.id_allegato, x.id_annuncio]);
    console.log(`registrati ${righe.length}`);
  } finally {
    await conn.chiudi();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
