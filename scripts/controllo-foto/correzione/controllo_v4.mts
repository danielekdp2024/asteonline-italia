/**
 * Controllo delle foto con Haiku per la correzione automatica (regole di Daniele del 28/12/2026 sera, versione 4: persone = solo il viso riconoscibile).
 * Lo stesso controllo vale per la foto d'arrivo (PRIMA) e per il ricontrollo della foto corretta (DOPO).
 * Haiku dice COSA c'è e DOVE all'incirca (riquadri in millesimi della foto); a decidere la maschera sono poi gli
 * strumenti locali (modelli dei marchi, Apple Vision, LaMa).
 *
 * Uso: npx tsx scripts/controllo-foto/correzione/controllo_v3.mts <lista.json> <uscita.jsonl> <spesa.json> [tetto_usd]
 *   lista.json: [{"id","path"}]. Riprende da dove si era fermato. spesa.json è il contatore comune a tutte le fasi
 *   della prova: lo script si ferma prima di superare il tetto (predefinito 1 $).
 * La chiave viene da .env (dotenv): lo script non la legge a mano e non la stampa mai.
 */
import "dotenv/config";
import { readFileSync, existsSync, appendFileSync, writeFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { dirname, join } from "node:path";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import sharp from "sharp";

const [listaF, uscita, spesaF, tettoS] = process.argv.slice(2);
const TETTO = Number(tettoS || 1);
const MODELLO = "claude-haiku-5-5";
const LATO = 1568;
const prezzo = (i: number, o: number) => (i * 0.1 + o * 0.5) / 1e6;
const client = new Anthropic({ maxRetries: 4 });

import { Esito, SISTEMA } from "./controllo_v4_regole.mjs";

type Voce = { id: string; path: string };
const lista = JSON.parse(readFileSync(listaF, "utf8")) as Voce[];
const fatti = new Set(existsSync(uscita) ? readFileSync(uscita, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.stop !== "errore").map((r) => r.id) : []);
const spesa = existsSync(spesaF) ? JSON.parse(readFileSync(spesaF, "utf8")) : { dollari: 0, chiamate: 0 };
const coda = lista.filter((r) => !fatti.has(r.id));
let fermo = "";
console.log(`${coda.length} foto da controllare (${fatti.size} già fatte), spesa finora ${spesa.dollari.toFixed(4)} $ su ${TETTO} $`);

async function una(r: Voce) {
  if (fermo) return;
  if (spesa.dollari > TETTO - 0.003) { fermo = `vicino al tetto di ${TETTO} $`; return; }
  const t0 = Date.now();
  let img: Buffer;
  try {
    img = await sharp(r.path).rotate().resize(LATO, LATO, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer();
  } catch (err) {
    // file vuoto o in un formato che non si legge (su Drive c'era una foto di 0 byte): esclusa, il giro continua
    appendFileSync(uscita, JSON.stringify({ id: r.id, stop: "illeggibile", esito: { tipo: "vuota_o_illeggibile", marchi: [], persone: [], targhe: [], cartelli: [], nomi: [],
      dubbio: false, nota: "file vuoto o illeggibile" }, errore: String(err).slice(0, 120), ms: Date.now() - t0 }) + "\n");
    return;
  }
  try {
    const m = await client.messages.parse({
      model: MODELLO,
      max_tokens: 4000,
      system: SISTEMA,
      messages: [{ role: "user", content: [
        { type: "image", source: { type: "base64", media_type: "image/jpeg", data: img.toString("base64") } },
        { type: "text", text: "Controlla questa immagine." },
      ] }],
      output_config: { format: zodOutputFormat(Esito) },
    });
    const d = prezzo(m.usage.input_tokens, m.usage.output_tokens);
    spesa.dollari += d;
    spesa.chiamate += 1;
    writeFileSync(spesaF, JSON.stringify(spesa));
    appendFileSync(uscita, JSON.stringify({ id: r.id, stop: m.stop_reason, esito: m.stop_reason === "end_turn" ? m.parsed_output : null,
      ingresso: m.usage.input_tokens, uscita: m.usage.output_tokens, dollari: d, ms: Date.now() - t0 }) + "\n");
  } catch (err: any) {
    if ([400, 401, 403].includes(err?.status)) fermo = `errore del conto ${err.status}`;
    appendFileSync(uscita, JSON.stringify({ id: r.id, stop: "errore", esito: null, errore: String(err).slice(0, 200), ms: Date.now() - t0 }) + "\n");
  }
}

let i = 0;
await Promise.all(Array.from({ length: 4 }, async () => { while (i < coda.length) await una(coda[i++]); }));
console.log(`spesa totale ${spesa.dollari.toFixed(4)} $ in ${spesa.chiamate} chiamate`);
if (fermo) {
  console.log("FERMO: " + fermo);
  // il giro (correzione-giro.ts) legge il motivo: credito o conto → avviso a Daniele e foto lasciate «da controllare»
  writeFileSync(join(dirname(spesaF), "fermo.json"), JSON.stringify({ motivo: fermo, quando: new Date().toISOString() }));
  process.exit(3);
}
