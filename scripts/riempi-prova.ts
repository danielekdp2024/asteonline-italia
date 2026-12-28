/**
 * npm run prova:riempi → riempie il database di PROVA con le aste del Lazio prese dai file pubblici del sito vero
 * (indice e 50 schede). Regole e limiti in src/sito/riempi-prova.ts. Lo lancia il workflow «Sito di prova».
 *
 * Legge DATABASE_URL solo dall'ambiente, non dal file .env: su un Mac quel file è quello di produzione.
 * Si ferma senza scrivere nulla se AMBIENTE non è «prova» o se il database non si dichiara «prova».
 */
import { appendFileSync } from "node:fs";
import postgres from "postgres";
import { AmbienteSbagliato } from "../src/ambiente-db.js";
import { FONTE_PUBBLICA, riempi, riepilogo, scegliSchede, type AstaIndice, type SchedaPubblica } from "../src/sito/riempi-prova.js";

async function scarica<T>(percorso: string): Promise<T | null> {
  for (let tentativo = 1; ; tentativo++) {
    try {
      const r = await fetch(`${FONTE_PUBBLICA}/${percorso}`, { signal: AbortSignal.timeout(60_000) });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`risposta ${r.status}`);
      return (await r.json()) as T;
    } catch (e) {
      if (tentativo >= 3) throw new Error(`Non riesco a scaricare ${percorso} dal sito pubblico: ${e instanceof Error ? e.message : e}`);
      await new Promise((ok) => setTimeout(ok, 2000 * tentativo));
    }
  }
}

if (process.env.AMBIENTE !== "prova") {
  console.error(`⛔ AMBIENTE vale «${process.env.AMBIENTE ?? ""}»: le aste di prova si scrivono solo nell'ambiente «prova». Non è stato scritto nulla.`);
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error("⛔ Manca DATABASE_URL: nessun database di prova da riempire.");
  process.exit(1);
}
const indice = await scarica<{ aste: AstaIndice[] }>("indice.json");
if (!indice?.aste?.length) {
  console.error("⛔ L'indice pubblico del sito è vuoto o non si legge. Non è stato scritto nulla.");
  process.exit(1);
}
const scelte = scegliSchede(indice.aste);
const schede: SchedaPubblica[] = [];
for (let i = 0; i < scelte.length; i += 5)
  for (const s of await Promise.all(scelte.slice(i, i + 5).map((id) => scarica<SchedaPubblica>(`aste/${id}.json`)))) if (s) schede.push(s);
if (schede.length < scelte.length) console.warn(`⚠️  ${scelte.length - schede.length} schede non ci sono più sul sito pubblico: di quelle aste restano i dati dell'indice.`);

const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, onnotice: () => {} });
try {
  const esito = await sql.begin((tx) => riempi((testo, parametri) => tx.unsafe(testo, (parametri ?? []) as never[]) as Promise<Record<string, unknown>[]>, indice.aste, schede));
  console.log(riepilogo(esito));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, riepilogo(esito).replace(/\n/g, "\n\n") + "\n");
} catch (e) {
  console.error(e instanceof AmbienteSbagliato ? e.message : `⛔ Database di prova non riempito: ${e instanceof Error ? e.message : e}`);
  process.exitCode = 1;
} finally {
  await sql.end();
}
