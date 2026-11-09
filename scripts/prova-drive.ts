/**
 * npm run drive:prova → verifica l'accesso a Google Drive:
 * legge lo spazio, crea la cartella dell'archivio, carica un file di prova
 * e lo sposta nel cestino (resta solo la cartella).
 */
import "dotenv/config";
import { Drive } from "../src/storage/drive.js";

const d = new Drive();
const q = await d.quota();
const gb = (x?: string | null) => (x ? (Number(x) / 1e9).toFixed(1) + " GB" : "illimitato");
console.log(`Spazio Drive: usati ${gb(q?.usage)} su ${gb(q?.limit)}`);

const r = await d.caricaAllegato({
  idAllegato: 0,
  idAnnuncio: 0,
  provincia: "_prova",
  nome: "prova-collegamento.txt",
  contenuto: Buffer.from(`Prova di collegamento AsteOnline Italia — ${new Date().toISOString()}\n`),
  mime: "text/plain",
});
console.log(`✅ File di prova caricato: ${r.link}`);
await d.cestina(r.id);
console.log("🗑️  File di prova spostato nel cestino. La cartella 'AsteOnline Italia' resta pronta.");
