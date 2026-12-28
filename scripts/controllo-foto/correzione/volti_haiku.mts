/**
 * Correzione delle foto, tra «analizza» e «applica»: per ogni volto trovato da Apple Vision fuori dalle persone
 * da cancellare, Haiku dice se è una persona vera (da sfocare) oppure un quadro, un'immagine sacra o un poster (resta).
 * Uso: npx tsx scripts/controllo-foto/correzione/volti_haiku.mts <cartella> [tetto_dollari]
 * Legge <cartella>/analisi.jsonl, scrive <cartella>/volti.jsonl. Riprende da dove si era fermato.
 * La chiave viene da .env (dotenv): lo script non la stampa mai. Si ferma prima di superare il tetto di spesa.
 */
import "dotenv/config";
import { readFileSync, existsSync, appendFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import sharp from "sharp";
import { z } from "zod/v4";

const [cart, tettoS] = process.argv.slice(2);
const TETTO = Number(tettoS || 0.1);
const MODELLO = "claude-haiku-5-5";
const PREZZO_IN = 0.1 / 1e6;
const PREZZO_OUT = 0.5 / 1e6;
const client = new Anthropic({ maxRetries: 4 });

const Esito = z.object({
  tipo: z.enum(["foto_vera", "quadro", "immagine_sacra", "poster", "non_volto"]),
  nota: z.string(),
});

const SISTEMA = `Ricevi il ritaglio di una foto di un immobile in vendita all'asta, attorno a un volto trovato in automatico.
Va su un sito pubblico: i volti di persone reali vanno sfocati, le opere restano.
- "foto_vera": una persona reale ripresa sul posto, oppure una fotografia vera di una persona (cornice, schermo della TV, foto appesa, riflesso nello specchio). Nel dubbio scegli questo.
- "quadro": dipinto o disegno di una persona. "immagine_sacra": santino, icona, statua o immagine religiosa. "poster": manifesto, locandina, pubblicità, illustrazione stampata.
- "non_volto": nel ritaglio non c'è un volto (motivo della tappezzeria, oggetto, ombra).
nota: al massimo 10 parole.`;

const righe = readFileSync(`${cart}/analisi.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
const volti: string[] = righe.flatMap((r) => (r.volti_da_classificare || []).map((v: { file: string }) => v.file));
const uscita = `${cart}/volti.jsonl`;
const fatti = new Set(existsSync(uscita) ? readFileSync(uscita, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l).file) : []);
let spesa = existsSync(uscita)
  ? readFileSync(uscita, "utf8").trim().split("\n").filter(Boolean).reduce((s, l) => s + (JSON.parse(l).dollari || 0), 0)
  : 0;
const coda = volti.filter((f) => !fatti.has(f));
console.log(`${coda.length} volti da classificare (${fatti.size} già fatti), spesa finora ${spesa.toFixed(4)} $`);

for (const f of coda) {
  if (spesa > TETTO - 0.002) {
    console.log(`fermo: vicino al tetto di ${TETTO} $`);
    break;
  }
  const img = await sharp(f).resize(512, 512, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  try {
    const m = await client.messages.parse({
      model: MODELLO,
      max_tokens: 2000,
      system: SISTEMA,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: "image/jpeg", data: img.toString("base64") } },
            { type: "text", text: "Che cosa è questo volto?" },
          ],
        },
      ],
      output_config: { format: zodOutputFormat(Esito) },
    });
    const dollari = m.usage.input_tokens * PREZZO_IN + m.usage.output_tokens * PREZZO_OUT;
    spesa += dollari;
    const e = m.stop_reason === "end_turn" ? m.parsed_output : null;
    // senza risposta valida il volto resta «foto_vera» (si sfoca)
    appendFileSync(uscita, JSON.stringify({ file: f, tipo: e?.tipo ?? "foto_vera", nota: e?.nota ?? `stop ${m.stop_reason}`, dollari }) + "\n");
  } catch (err) {
    appendFileSync(uscita, JSON.stringify({ file: f, tipo: "foto_vera", nota: "errore: " + String(err).slice(0, 120), dollari: 0 }) + "\n");
  }
}
console.log(`spesa totale ${spesa.toFixed(4)} $`);
