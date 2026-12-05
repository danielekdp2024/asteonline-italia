/**
 * Uso (dal servizio Python):  echo '{...json...}' | npx tsx scripts/leggi-perizia-servizio.ts
 * Legge un JSON da stdin (vedi RichiestaServizio), stampa su stdout un solo JSON (RispostaServizio).
 * La chiave ANTHROPIC_API_KEY viene dal file .env del repo, mai stampata.
 */
import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import { eseguiRichiesta, type RichiestaServizio } from "../src/perizie/da-servizio.js";

let dati = "";
for await (const pezzo of process.stdin) dati += pezzo;
let richiesta: RichiestaServizio;
try {
  richiesta = JSON.parse(dati);
} catch {
  console.log(JSON.stringify({ ok: false, errore: "JSON non valido su stdin" }));
  process.exit(2);
}
const risposta = await eseguiRichiesta(new Anthropic(), richiesta);
console.log(JSON.stringify(risposta));
process.exit(risposta.ok ? 0 : 1);
