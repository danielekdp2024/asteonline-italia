/**
 * Controllo v4 con la Message Batches API (Daniele, 29/12/2026, «dimezzare la spesa»): stesse regole e stesso schema
 * di controllo_v4.mts (controllo_v4_regole.mts), ma tutte le foto in un solo lotto, a metà prezzo. Il lotto finisce di
 * solito in pochi minuti (al massimo 24 ore): va bene per il giro della notte, non per chi aspetta.
 *
 * Uso: npx tsx scripts/controllo-foto/correzione/controllo_v4_batch.mts <lista.json> <uscita.jsonl> <spesa.json> [tetto_usd]
 * Stesso formato d'uscita di controllo_v4.mts (una riga per foto), più "lotto": l'id del batch.
 * Prima di inviare stima il costo massimo (max_tokens in uscita) e non parte se supera il tetto.
 * La chiave viene da .env (dotenv): lo script non la legge a mano e non la stampa mai.
 */
import "dotenv/config";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import sharp from "sharp";
import { Esito, SISTEMA } from "./controllo_v4_regole.mjs";

const [listaF, uscita, spesaF, tettoS] = process.argv.slice(2);
const TETTO = Number(tettoS || 1);
const MODELLO = "claude-haiku-5-5";
const LATO = 1568;
const MAX_USCITA = 4000;
/** Prezzi del lotto: metà di quelli delle chiamate singole (Haiku 5.5: 0,10 $ e 0,50 $ per milione di token). */
const prezzo = (i: number, o: number) => (i * 0.05 + o * 0.25) / 1e6;
const client = new Anthropic({ maxRetries: 4 });
const dormi = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Voce = { id: string; path: string };
const lista = JSON.parse(readFileSync(listaF, "utf8")) as Voce[];
const fatti = new Set(existsSync(uscita) ? readFileSync(uscita, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.stop !== "errore").map((r) => r.id) : []);
const spesa = existsSync(spesaF) ? JSON.parse(readFileSync(spesaF, "utf8")) : { dollari: 0, chiamate: 0 };
const coda = lista.filter((r) => !fatti.has(r.id));
console.log(`${coda.length} foto nel lotto (${fatti.size} già fatte), spesa finora ${spesa.dollari.toFixed(4)} $ su ${TETTO} $`);
if (!coda.length) process.exit(0);

// custom_id accetta solo lettere, cifre, «_» e «-»: «4658019/03#1» → «f0», e la tabella riporta all'id vero
const perCustom = new Map<string, Voce>();
const formato = zodOutputFormat(Esito);
const richieste: Anthropic.Messages.BatchCreateParams.Request[] = [];
let ingressoStimato = 0;
for (const [k, r] of coda.entries()) {
  let img: Buffer;
  try {
    img = await sharp(r.path).rotate().resize(LATO, LATO, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer();
  } catch (err) {
    appendFileSync(uscita, JSON.stringify({ id: r.id, stop: "illeggibile", esito: { tipo: "vuota_o_illeggibile", marchi: [], persone: [], targhe: [], nomi: [],
      dubbio: false, nota: "file vuoto o illeggibile" }, errore: String(err).slice(0, 120) }) + "\n");
    continue;
  }
  const custom = `f${k}`;
  perCustom.set(custom, r);
  ingressoStimato += 3400; // misurato: circa 3.350 token d'ingresso per foto (immagine + istruzioni)
  richieste.push({
    custom_id: custom,
    params: {
      model: MODELLO,
      max_tokens: MAX_USCITA,
      system: SISTEMA,
      messages: [{ role: "user", content: [
        { type: "image", source: { type: "base64", media_type: "image/jpeg", data: img.toString("base64") } },
        { type: "text", text: "Controlla questa immagine." },
      ] }],
      output_config: { format: formato as any },
    },
  });
}
const peggiore = prezzo(ingressoStimato, richieste.length * MAX_USCITA);
if (spesa.dollari + peggiore > TETTO) {
  // come controllo_v4.mts vicino al tetto: fermo.json con il motivo, le foto restano «da controllare»
  writeFileSync(join(dirname(spesaF), "fermo.json"), JSON.stringify({ motivo: `vicino al tetto di ${TETTO} $ (lotto Batch: caso peggiore ${peggiore.toFixed(4)} $)`, quando: new Date().toISOString() }));
  console.log(`FERMO: nel caso peggiore il lotto costa ${peggiore.toFixed(4)} $ e supera il tetto di ${TETTO} $`);
  process.exit(3);
}
const t0 = Date.now();
/** Attesa massima di un lotto (minuti, predefinito 360): oltre si annulla e le foto restano «da controllare». */
const ATTESA_MAX = Number(process.env.FOTO_BATCH_ATTESA_MAX_MIN || 360) * 60_000;
let fermo = "";
const scriviFermo = (motivo: string) => {
  console.log("FERMO: " + motivo);
  // il giro (correzione-giro.ts) legge il motivo: «errore del conto» → avviso a Daniele; le foto restano «da controllare»
  writeFileSync(join(dirname(spesaF), "fermo.json"), JSON.stringify({ motivo, quando: new Date().toISOString() }));
};

/** Invia un lotto e scrive le righe riuscite; restituisce le richieste andate in errore (da rimandare una volta). */
async function invia(rich: Anthropic.Messages.BatchCreateParams.Request[], giro: number) {
  let lotto: Anthropic.Messages.MessageBatch;
  try {
    lotto = await client.messages.batches.create({ requests: rich });
  } catch (err: any) {
    fermo = [400, 401, 403].includes(err?.status) ? `errore del conto ${err.status}` : `lotto non inviato (${String(err).slice(0, 120)})`;
    return [];
  }
  console.log(`lotto ${lotto.id} inviato (giro ${giro}): ${rich.length} foto`);
  let stato = lotto;
  while (stato.processing_status !== "ended") {
    if (Date.now() - t0 > ATTESA_MAX) {
      await client.messages.batches.cancel(lotto.id).catch(() => {});
      fermo = `lotto ${lotto.id} non finito in ${Math.round(ATTESA_MAX / 60_000)} minuti: annullato`;
      return [];
    }
    await dormi(20_000);
    stato = await client.messages.batches.retrieve(lotto.id);
    const c = stato.request_counts;
    console.log(`  ${Math.round((Date.now() - t0) / 1000)} s: in corso ${c.processing}, riuscite ${c.succeeded}, errori ${c.errored}`);
  }
  const daRifare: Anthropic.Messages.BatchCreateParams.Request[] = [];
  const perId = new Map(rich.map((q) => [q.custom_id, q]));
  for await (const r of await client.messages.batches.results(lotto.id)) {
    const v = perCustom.get(r.custom_id);
    if (!v) continue;
    if (r.result.type !== "succeeded") {
      // errore di una sola richiesta (sovraccarico, scaduta): si rimanda una volta, poi vale come controllo non riuscito
      if (giro === 1 && perId.has(r.custom_id)) daRifare.push(perId.get(r.custom_id)!);
      else appendFileSync(uscita, JSON.stringify({ id: v.id, stop: "errore", esito: null, errore: r.result.type, lotto: lotto.id }) + "\n");
      continue;
    }
    const m = r.result.message;
    const d = prezzo(m.usage.input_tokens, m.usage.output_tokens);
    spesa.dollari += d;
    spesa.chiamate += 1;
    let esito: unknown = null;
    if (m.stop_reason === "end_turn") {
      const testo = m.content.find((b) => b.type === "text");
      try {
        esito = Esito.parse(JSON.parse(testo && "text" in testo ? testo.text : ""));
      } catch {
        esito = null;
      }
    }
    appendFileSync(uscita, JSON.stringify({ id: v.id, stop: esito ? m.stop_reason : "errore", esito, ingresso: m.usage.input_tokens, uscita: m.usage.output_tokens,
      dollari: d, lotto: lotto.id }) + "\n");
  }
  writeFileSync(spesaF, JSON.stringify(spesa));
  return daRifare;
}

const rimandare = await invia(richieste, 1);
if (rimandare.length && !fermo) {
  console.log(`${rimandare.length} richieste in errore: le rimando una volta`);
  await invia(rimandare, 2);
}
console.log(`spesa totale ${spesa.dollari.toFixed(4)} $ in ${spesa.chiamate} chiamate; lotto finito in ${Math.round((Date.now() - t0) / 1000)} s`);
if (fermo) {
  scriviFermo(fermo);
  process.exit(3);
}
