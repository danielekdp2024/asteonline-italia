/** Prova (non usata dal servizio): echo '{"lotto":..,"file":[{nome,testo}],"dati":{..}}' | npx tsx scripts/prova-pagine.ts */
import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import { leggiPagine } from "../src/perizie/pagine.js";

let dati = "";
for await (const pezzo of process.stdin) dati += pezzo;
const r = JSON.parse(dati);
try {
  console.log(JSON.stringify({ ok: true, ...(await leggiPagine(new Anthropic(), r.lotto ?? null, r.file, r.dati)) }));
} catch (e) {
  console.log(JSON.stringify({ ok: false, errore: `${(e as Error).name}: ${(e as Error).message}`.slice(0, 300) }));
  process.exit(1);
}
