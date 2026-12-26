/**
 * Uso (dal servizio Python):  echo '{"lotto":…,"file":[{"pagine":[{"n":1,"testo":"…"}]}],"dati":{"occupazione":"…"}}' | npx tsx scripts/leggi-pagine-servizio.ts
 * Stampa su stdout un solo JSON: {ok, pagine:[{argomento,file,pagina}], scartate, tokenIngresso, tokenUscita}.
 * Nella risposta non c'è mai la citazione (vedi src/perizie/pagine.ts). Negli errori solo il tipo, mai il testo.
 * Un solo tentativo e un tempo massimo: se la lettura non riesce, la Scheda Analisi esce senza pagine e senza aspettare.
 * La chiave ANTHROPIC_API_KEY viene dal file .env del repo, mai stampata.
 */
import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import { leggiPagine } from "../src/perizie/pagine.js";

let dati = "";
for await (const pezzo of process.stdin) dati += pezzo;
try {
  const r = JSON.parse(dati);
  const client = new Anthropic({ maxRetries: 0, timeout: Number(process.env.PAGINE_ATTESA_MS) || 30_000 });
  console.log(JSON.stringify({ ok: true, ...(await leggiPagine(client, r.lotto ?? null, r.file ?? [], r.dati ?? {})) }));
} catch (e) {
  console.log(JSON.stringify({ ok: false, errore: (e as Error)?.name ?? "errore" }));
  process.exit(1);
}
