/**
 * Verso delle foto ritagliate dalle pagine: nelle pagine di perizia le foto possono essere girate in modi diversi.
 * Chiedere a Haiku «è girata?» su una foto sola non è affidabile (prova del 28/12: sbagliava metà dei casi);
 * qui si mostra la stessa foto nei 4 versi, A B C D, e si chiede quale è dritta.
 *
 * Uso: npx tsx scripts/controllo-foto/correzione/verso_v3.mts <lista.json> <uscita.jsonl> <spesa.json> [tetto_usd]
 *   uscita: {"id", "giro"} con giro = gradi in senso orario da applicare (0, 90, 180, 270).
 * La chiave viene da .env (dotenv): lo script non la legge a mano e non la stampa mai.
 */
import "dotenv/config";
import { readFileSync, existsSync, appendFileSync, writeFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { dirname, join } from "node:path";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import sharp from "sharp";
import { z } from "zod/v4";

const [listaF, uscita, spesaF, tettoS] = process.argv.slice(2);
const TETTO = Number(tettoS || 1);
const MODELLO = "claude-haiku-5-5";
const LATO = 512;
const prezzo = (i: number, o: number) => (i * 0.1 + o * 0.5) / 1e6;
const client = new Anthropic({ maxRetries: 4 });
const GIRI = { A: 0, B: 90, C: 180, D: 270 } as const;
const Esito = z.object({ dritta: z.enum(["A", "B", "C", "D"]), sicuro: z.boolean() });
const SISTEMA = `Ti mostro la stessa fotografia girata in quattro modi, A, B, C e D. Di' quale è nel verso giusto:
soffitto, cielo e lampadari in alto; pavimento, strada e mobili appoggiati in basso; pareti e porte verticali.
sicuro: false se due versi sembrano ugualmente plausibili.`;

type Voce = { id: string; path: string };
const lista = JSON.parse(readFileSync(listaF, "utf8")) as Voce[];
const fatti = new Set(existsSync(uscita) ? readFileSync(uscita, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.giro !== null).map((r) => r.id) : []);
const spesa = existsSync(spesaF) ? JSON.parse(readFileSync(spesaF, "utf8")) : { dollari: 0, chiamate: 0 };
const coda = lista.filter((r) => !fatti.has(r.id));
let fermo = "";

async function una(r: Voce) {
  if (fermo) return;
  if (spesa.dollari > TETTO - 0.005) { fermo = `vicino al tetto di ${TETTO} $`; return; }
  const contenuto: any[] = [];
  for (const [lettera, gradi] of Object.entries(GIRI)) {
    const b = await sharp(r.path).rotate(gradi).resize(LATO, LATO, { fit: "inside" }).jpeg({ quality: 80 }).toBuffer();
    contenuto.push({ type: "text", text: lettera }, { type: "image", source: { type: "base64", media_type: "image/jpeg", data: b.toString("base64") } });
  }
  contenuto.push({ type: "text", text: "Quale è dritta?" });
  try {
    const m = await client.messages.parse({ model: MODELLO, max_tokens: 1000, system: SISTEMA,
      messages: [{ role: "user", content: contenuto }], output_config: { format: zodOutputFormat(Esito) } });
    const d = prezzo(m.usage.input_tokens, m.usage.output_tokens);
    spesa.dollari += d; spesa.chiamate += 1; writeFileSync(spesaF, JSON.stringify(spesa));
    const e = m.stop_reason === "end_turn" ? m.parsed_output : null;
    appendFileSync(uscita, JSON.stringify({ id: r.id, giro: e ? GIRI[e.dritta] : null, sicuro: e?.sicuro ?? false, dollari: d }) + "\n");
  } catch (err: any) {
    if ([400, 401, 403].includes(err?.status)) fermo = `errore del conto ${err.status}`;
    appendFileSync(uscita, JSON.stringify({ id: r.id, giro: null, errore: String(err).slice(0, 200) }) + "\n");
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
