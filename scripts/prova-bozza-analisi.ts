/**
 * Prova a mano della bozza di analisi su perizie vere, senza database: legge i PDF dal disco,
 * chiama l'AI una volta (costa come una lettura di perizia) e stampa la bozza.
 *
 *   npx tsx --env-file=.env scripts/prova-bozza-analisi.ts --id 4628045 --lotto "LOTTO UNICO" \
 *     --base 105468.75 --comune Aprilia --indirizzo "Via Giovenco 2" perizia.pdf integrazione.pdf
 */
import Anthropic from "@anthropic-ai/sdk";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { prepara, type FilePerizia } from "../src/fasi/caratteristiche.js";
import { contaTokenAnalisi, MODELLO_ANALISI, scriviBozza } from "../src/perizie/analisi.js";
import { bastaIlTesto, contaPagine, testoPdf } from "../src/perizie/testo.js";

const arg = process.argv.slice(2);
const opz: Record<string, string> = {};
const percorsi: string[] = [];
for (let i = 0; i < arg.length; i++) arg[i].startsWith("--") ? (opz[arg[i].slice(2)] = arg[++i]) : percorsi.push(arg[i]);
if (!percorsi.length) throw new Error("Indica almeno un PDF.");

const file: FilePerizia[] = [];
for (const p of percorsi) {
  const contenuto = readFileSync(p);
  const t = await testoPdf(contenuto).catch(() => null);
  const pagine = t?.pagine.length || (await contaPagine(contenuto));
  file.push({ nome: basename(p), contenuto, testo: t, pagine, comeTesto: !!t && bastaIlTesto(t) });
  console.error(`${basename(p)}: ${pagine} pagine, ${t && bastaIlTesto(t) ? "letta come testo" : "mandata come PDF (scansione)"}`);
}
const annuncio = { id: Number(opz.id ?? 0), lotto: opz.lotto ?? null, prezzoBase: opz.base ? Number(opz.base) : null,
  comune: opz.comune ?? null, indirizzo: opz.indirizzo ?? null, descrizione: opz.descrizione ?? null };
const perizie = await prepara(file, annuncio.lotto, 1);
const client = new Anthropic();
console.error(`Modello ${MODELLO_ANALISI}, token in ingresso: ${await contaTokenAnalisi(client, annuncio, perizie)}`);
const r = await scriviBozza(client, annuncio, perizie);
console.error(`Fine: ${r.stop} — token ingresso ${r.tokenIngresso}, uscita ${r.tokenUscita}`);
console.log(JSON.stringify(r.bozza, null, 2));
