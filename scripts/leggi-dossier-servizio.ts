/**
 * Uso (dal servizio Python):  echo '{...json...}' | npx tsx scripts/leggi-dossier-servizio.ts
 * Legge un JSON da stdin (vedi RichiestaDossier), stampa su stdout un solo JSON (RispostaDossier).
 * Letture dedicate al Dossier: «partecipazione» (solo avviso) e «dossier» (perizia e avviso). Vedi src/perizie/dossier.ts.
 * La chiave ANTHROPIC_API_KEY viene dal file .env del repo, mai stampata.
 */
import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import { leggiDossier, type RichiestaDossier } from "../src/perizie/dossier.js";

let dati = "";
for await (const pezzo of process.stdin) dati += pezzo;
let richiesta: RichiestaDossier;
try {
  richiesta = JSON.parse(dati);
} catch {
  console.log(JSON.stringify({ ok: false, errore: "JSON non valido su stdin" }));
  process.exit(2);
}
try {
  const risposta = await leggiDossier(new Anthropic(), richiesta);
  console.log(JSON.stringify(risposta));
  process.exit(risposta.ok ? 0 : 1);
} catch (e) {
  // mai il dettaglio della richiesta (potrebbe contenere testo dei documenti): solo il tipo di errore
  console.log(JSON.stringify({ ok: false, errore: e instanceof Error ? e.message.slice(0, 200) : "errore della lettura" }));
  process.exit(1);
}
