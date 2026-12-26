/**
 * Porta su Drive le versioni pulite delle foto e delle planimetrie dei portali e scrive l'elenco che la raccolta
 * usa per il sito (Daniele, 21/12/2026). Gira SOLO sul Mac mini, dopo `pulizia/archivio.py`.
 *
 *   npm run pulite:carica            → carica i file nuovi e aggiorna l'elenco su Drive
 *   npm run pulite:carica -- --prova → conta e basta, nessuna scrittura
 *
 * - legge «~/Library/Application Support/AstePulizia/pulite/registro_pulizia.tsv»;
 * - carica SOLO le righe pubblicabili (astalegale e Fallco, esito pulita o invariata): mai originali, mai scartate,
 *   mai Aste Giudiziarie. Destinazione: «ARCHIVIO PORTALI – VERSIONI PULITE/<portale>/<PROV>/<asta>/» su Drive;
 * - ricorda cosa ha già caricato in «caricate.json» (accanto al registro);
 * - scrive su Drive «elenco-pubblicabili.json» (foto per asta, una sola fonte; planimetrie: solo il numero).
 * Su Drive non si scrive altro; Aruba e Supabase non si toccano.
 */
import "dotenv/config";
import { existsSync, readFileSync, writeFileSync, renameSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { Drive } from "./storage/drive.js";
import { CARTELLA_PULITE, CHIAVE_ELENCO, costruisciElenco, pubblicabile, type RigaRegistro } from "./sito/pulite.js";

const RADICE = process.env.PULITE_DIR ?? join(homedir(), "Library/Application Support/AstePulizia/pulite");
const prova = process.argv.includes("--prova");

export function leggiRegistro(testo: string): RigaRegistro[] {
  // il registro lo scrive Python (csv): righe che finiscono con \r\n
  const [testa, ...righe] = testo.split(/\r?\n/).filter((r) => r.trim());
  const campi = testa.split("\t");
  return righe.map((r) => Object.fromEntries(campi.map((c, i) => [c, r.split("\t")[i] ?? ""])) as unknown as RigaRegistro);
}

const MIME: Record<string, string> = { jpg: "image/jpeg", pdf: "application/pdf" };

async function main() {
  const fReg = join(RADICE, "registro_pulizia.tsv");
  if (!existsSync(fReg)) throw new Error(`Registro della pulizia non trovato: ${fReg}`);
  const righe = leggiRegistro(readFileSync(fReg, "utf8"));
  const fStato = join(RADICE, "caricate.json");
  const caricate: Record<string, string> = existsSync(fStato) ? JSON.parse(readFileSync(fStato, "utf8")) : {};
  const salvaStato = () => {
    writeFileSync(fStato + ".tmp", JSON.stringify(caricate));
    renameSync(fStato + ".tmp", fStato);
  };
  const daFare = righe.filter((r) => pubblicabile(r) && !caricate[r.pulito]);
  console.log(`🧽 Versioni pulite: ${righe.length} righe nel registro, ${righe.filter(pubblicabile).length} pubblicabili, ${daFare.length} da caricare`);
  const drive = prova ? null : new Drive(CARTELLA_PULITE);
  let n = 0;
  for (const r of daFare) {
    if (!drive) continue;
    const [portale, prov, asta] = r.originale.split("/");
    const file = join(RADICE, r.pulito);
    const est = file.split(".").pop()!.toLowerCase();
    caricate[r.pulito] = await drive.caricaConChiave([portale, prov, asta], basename(file), readFileSync(file), MIME[est] ?? "application/octet-stream", `${r.sha256}:${r.pulito}`);
    if (r.tipo === "planimetria") {
      // le pagine come immagini, per la Scheda Analisi
      const base = basename(file, ".pdf");
      for (const p of readdirSync(dirname(file)).filter((x) => x.startsWith(base + "_p") && x.endsWith(".jpg"))) {
        await drive.caricaConChiave([portale, prov, asta], p, readFileSync(join(dirname(file), p)), MIME.jpg, `${r.sha256}:${join(dirname(r.pulito), p)}`);
      }
    }
    if (++n % 100 === 0) {
      salvaStato();
      console.log(`   caricati ${n}/${daFare.length}`);
    }
  }
  if (drive) salvaStato();
  const elenco = costruisciElenco(righe, (p) => (prova ? p : caricate[p]));
  const aste = Object.values(elenco.aste);
  console.log(`📋 Elenco: ${aste.filter((a) => a.foto.length).length} aste con foto pulite, ${aste.filter((a) => a.planimetrie).length} con planimetrie`);
  if (drive) {
    await drive.caricaConChiave([], `${CHIAVE_ELENCO}.json`, Buffer.from(JSON.stringify(elenco)), "application/json", CHIAVE_ELENCO, true);
    console.log("✅ Elenco aggiornato su Drive");
  }
}

if (process.argv[1] && basename(process.argv[1]).startsWith("pulite-carica")) {
  main().catch((e) => {
    console.error(`❌ ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  });
}
