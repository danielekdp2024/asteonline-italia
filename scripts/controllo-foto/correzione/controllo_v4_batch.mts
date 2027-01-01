/**
 * Controllo v4 con la Message Batches API (Daniele, 29/12/2026, «dimezzare la spesa»): stesse regole e stesso schema
 * di controllo_v4.mts (controllo_v4_regole.mts), ma tutte le foto in un solo lotto, a metà prezzo. Il lotto finisce di
 * solito in pochi minuti (al massimo 24 ore): va bene per il giro della notte, non per chi aspetta.
 *
 * Uso: npx tsx scripts/controllo-foto/correzione/controllo_v4_batch.mts <lista.json> <uscita.jsonl> <spesa.json> [tetto_usd]
 * Stesso formato d'uscita di controllo_v4.mts (una riga per foto), più "lotto": l'id del batch.
 * Prima di inviare stima il costo massimo (max_tokens in uscita) e non parte se supera il tetto.
 * La chiave viene da .env (dotenv): lo script non la legge a mano e non la stampa mai.
 * Lotti che non si perdono (29/12 sera, punto 3): l'id del lotto va nel registro FOTO_BATCH_REGISTRO (nel giro
 * …/AsteControlloFoto/giro/lotti_batch.json) appena inviato; se il lotto non finisce in tempo o lo stato non si legge,
 * il lotto non si annulla e il giro dopo lo riprende: spesa registrata una volta, esiti riusati per impronta del file.
 * Dettagli in lotti_batch.mts.
 */
import "dotenv/config";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import sharp from "sharp";
import { Esito, SISTEMA } from "./controllo_v4_regole.mjs";
import { chiudiLotti, esitiSalvati, impronta, inviaLotto, lottiCon, type EsitoSalvato, type Opzioni, type Voce as VoceLotto } from "./lotti_batch.mjs";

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
const REGISTRO = process.env.FOTO_BATCH_REGISTRO || join(dirname(spesaF), "lotti_batch.json");
/** Regole che entrano nell'impronta: cambiano le istruzioni o il modello → la foto si ricontrolla. */
const REGOLE = `${MODELLO}\n${MAX_USCITA}\n${SISTEMA}`;
console.log(`${coda.length} foto nel lotto (${fatti.size} già fatte), spesa finora ${spesa.dollari.toFixed(4)} $ su ${TETTO} $`);
if (!coda.length) process.exit(0);

// custom_id accetta solo lettere, cifre, «_» e «-»: «4658019/03#1» → «f0»; l'impronta (byte del file + regole) lega la
// richiesta alla foto anche da un giro all'altro, e due foto identiche nella lista si pagano una volta sola
const formato = zodOutputFormat(Esito);
const perImpronta = new Map<string, Voce[]>();
const immagini = new Map<string, Buffer>();
for (const r of coda) {
  let img: Buffer;
  let h: string;
  try {
    h = impronta(readFileSync(r.path), REGOLE);
    img = immagini.get(h) ?? await sharp(r.path).rotate().resize(LATO, LATO, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer();
  } catch (err) {
    appendFileSync(uscita, JSON.stringify({ id: r.id, stop: "illeggibile", esito: { tipo: "vuota_o_illeggibile", marchi: [], persone: [], targhe: [], cartelli: [], nomi: [],
      dubbio: false, nota: "file vuoto o illeggibile" }, errore: String(err).slice(0, 120) }) + "\n");
    continue;
  }
  immagini.set(h, img);
  perImpronta.set(h, [...(perImpronta.get(h) ?? []), r]);
}
const richiesta = (h: string, k: number) => ({
  custom_id: `f${k}`,
  voce: { id: perImpronta.get(h)![0].id, impronta: h } satisfies VoceLotto,
  params: {
    model: MODELLO,
    max_tokens: MAX_USCITA,
    system: SISTEMA,
    messages: [{ role: "user" as const, content: [
      { type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data: immagini.get(h)!.toString("base64") } },
      { type: "text" as const, text: "Controlla questa immagine." },
    ] }],
    output_config: { format: formato as any },
  },
});
const t0 = Date.now();
/** Attesa massima di un lotto (minuti, predefinito 360): oltre ci si ferma, il lotto NON si annulla e il giro dopo lo riprende. */
const ATTESA_MAX = Number(process.env.FOTO_BATCH_ATTESA_MAX_MIN || 360) * 60_000;
const scriviFermo = (motivo: string) => {
  console.log("FERMO: " + motivo);
  // il giro (correzione-giro.ts) legge il motivo: «errore del conto» → avviso a Daniele; le foto restano «da controllare»
  writeFileSync(join(dirname(spesaF), "fermo.json"), JSON.stringify({ motivo, quando: new Date().toISOString() }));
};
const o: Opzioni = {
  client: client.messages.batches as any,
  registro: REGISTRO,
  prezzo,
  attesaMaxMs: ATTESA_MAX,
  leggiEsito: (m) => {
    const testo = m.content.find((b: any) => b.type === "text");
    try {
      return Esito.parse(JSON.parse(testo && "text" in testo ? testo.text : ""));
    } catch {
      return null;
    }
  },
  spendi: (d, n) => {
    spesa.dollari += d;
    spesa.chiamate += n;
    writeFileSync(spesaF, JSON.stringify(spesa));
  },
};

// 1. lotti rimasti dai giri prima: si chiudono quelli finiti (spesa registrata) e si aspettano quelli con foto di questa lista
const pronti = new Map<string, EsitoSalvato & { nuovo?: boolean }>();
const dove = lottiCon(REGISTRO, new Set(perImpronta.keys()));
if (existsSync(REGISTRO)) {
  const prima = await chiudiLotti(o, new Set(dove.values()), t0);
  for (const [h, e] of prima.esiti) if (perImpronta.has(h) && e.esito) pronti.set(h, { ...e, nuovo: true });
  if (prima.fermo) {
    scriviFermo(prima.fermo);
    process.exit(3);
  }
}
for (const [h, e] of esitiSalvati(REGISTRO, perImpronta.keys())) if (!pronti.has(h)) pronti.set(h, e);
if (pronti.size) console.log(`${pronti.size} foto con l'esito già pagato in un lotto di prima: non si rimandano`);

// 2. le altre in un lotto nuovo, con il tetto sul caso peggiore
const daInviare = [...perImpronta.keys()].filter((h) => !pronti.has(h));
const ingressoStimato = daInviare.length * 3400; // misurato: circa 3.350 token d'ingresso per foto (immagine + istruzioni)
const peggiore = prezzo(ingressoStimato, daInviare.length * MAX_USCITA);
let fermo = "";
if (daInviare.length && spesa.dollari + peggiore > TETTO) {
  // come controllo_v4.mts vicino al tetto: fermo.json con il motivo, le foto restano «da controllare»
  fermo = `vicino al tetto di ${TETTO} $ (lotto Batch: caso peggiore ${peggiore.toFixed(4)} $)`;
  console.log(`nel caso peggiore il lotto costa ${peggiore.toFixed(4)} $ e supera il tetto di ${TETTO} $`);
}
const errori = new Set<string>();
for (let giro = 1; giro <= 2 && !fermo; giro++) {
  const qui = giro === 1 ? daInviare : [...errori];
  if (!qui.length) break;
  if (giro === 2) console.log(`${qui.length} richieste in errore: le rimando una volta`);
  errori.clear();
  let id: string;
  try {
    id = await inviaLotto(o, qui.map(richiesta));
  } catch (err: any) {
    fermo = [400, 401, 403].includes(err?.status) ? `errore del conto ${err.status}` : `lotto non inviato (${String(err).slice(0, 120)})`;
    break;
  }
  console.log(`lotto ${id} inviato (giro ${giro}): ${qui.length} foto, salvato nel registro`);
  const r = await chiudiLotti(o, new Set([id]), t0);
  fermo = r.fermo;
  // il lotto appena inviato non si legge più (caso rarissimo): ci si ferma, le foto restano «da controllare» e tornano in coda
  if (r.persi.length) fermo ||= `lotto ${id} non più leggibile: le foto tornano in coda al giro dopo`;
  for (const [h, e] of r.esiti) if (perImpronta.has(h)) pronti.set(h, { ...e, nuovo: true });
  for (const h of r.errori) if (perImpronta.has(h) && !pronti.has(h)) errori.add(h);
}

// 3. una riga per foto, come controllo_v4.mts; la spesa sta solo nella prima riga di ogni risposta pagata in questo giro
for (const [h, voci] of perImpronta) {
  const e = pronti.get(h);
  for (const [k, v] of voci.entries()) {
    if (e) appendFileSync(uscita, JSON.stringify({ id: v.id, stop: e.stop, esito: e.esito, ingresso: e.ingresso, uscita: e.uscita,
      dollari: e.nuovo && k === 0 ? e.dollari : 0, lotto: e.lotto, ...(e.nuovo && k === 0 ? {} : { riuso: true }) }) + "\n");
    else if (errori.has(h) && !fermo) appendFileSync(uscita, JSON.stringify({ id: v.id, stop: "errore", esito: null, errore: "lotto" }) + "\n");
  }
}
console.log(`spesa totale ${spesa.dollari.toFixed(4)} $ in ${spesa.chiamate} chiamate; ${Math.round((Date.now() - t0) / 1000)} s`);
if (fermo) {
  scriviFermo(fermo);
  process.exit(3);
}
