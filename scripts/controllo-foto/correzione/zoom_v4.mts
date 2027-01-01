/**
 * Secondo controllo con Haiku su un ritaglio ingrandito (versione 4, regole di Daniele del 28/12/2026 sera).
 *   tipo "viso":    un ritaglio. «Si vede un viso riconoscibile di una persona vera?» Dal 30/12 correzione_v4.py non
 *                   lo chiede più: il viso si sfoca se un controllo lo dà riconoscibile o è in dubbio (scelta di Daniele).
 *   tipo "marchio": due ritagli della stessa zona, PRIMA e DOPO la pulizia. «Nel DOPO si legge ancora una parte della
 *                   scritta o si riconosce il logo?» Aloni e macchie senza lettere vanno bene (Daniele, 30/12).
 *   tipo "viso_dopo": due ritagli della stessa zona, PRIMA e DOPO la sfocatura di un viso che Apple Vision non aveva
 *                   trovato (testa presa dalla sagoma della persona). «Nel DOPO si vede ancora il viso?» In dubbio la foto
 *                   non si approva (Daniele, 31/12, dopo 4664139/8714: il riquadro di Haiku era sopra la testa).
 *   tipo "ritratto": un ritaglio con un viso che un controllo ha dato come quadro, poster o statua. «Il viso ha
 *                   l'aspetto di una fotografia?» sì, no, dubbio (Daniele, 31/12/2026, dopo 4678296/38900: una stampa
 *                   d'epoca in bianco e nero data per «quadro» e lasciata scoperta). Con sì o dubbio si copre.
 *   tipo "scritta": un ritaglio con una scritta che Haiku ha dato come marchio «altro». «È sovrimpressa alla foto o è
 *                   una scritta vera del posto (insegna, cartello)?» Si toglie solo se sovrimpressa.
 * Uso: npx tsx scripts/controllo-foto/correzione/zoom_v4.mts <lista_zoom.json> <uscita.jsonl> <spesa.json> [tetto_usd]
 *   lista_zoom.json: [{"chiave","tipo","img","img2"?}]. Riprende da dove si era fermato; stesso contatore di spesa
 *   delle altre fasi. La chiave dell'API viene da .env (dotenv): lo script non la legge a mano e non la stampa mai.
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
const prezzo = (i: number, o: number) => (i * 0.1 + o * 0.5) / 1e6;
const client = new Anthropic({ maxRetries: 4 });

const Viso = z.object({ viso_riconoscibile: z.boolean(), cosa_vedi: z.string().describe("al massimo 12 parole") });
const Marchio = z.object({ resta: z.boolean(), cosa_resta: z.string().describe("al massimo 12 parole") });
const VisoDopo = z.object({ si_vede: z.boolean(), sicuro: z.boolean(), cosa_vedi: z.string().describe("al massimo 12 parole") });
const Ritratto = z.object({ aspetto_fotografico: z.enum(["si", "no", "dubbio"]), cosa_e: z.string().describe("al massimo 12 parole") });
const Scritta = z.object({ sovrimpressa: z.boolean(), cosa_e: z.string().describe("al massimo 12 parole") });

const SISTEMA_SCRITTA = `Guardi un ritaglio ingrandito di una foto di un immobile. Domanda: c'è una scritta, un logo o una
filigrana SOVRIMPRESSA alla foto, cioè aggiunta dopo lo scatto? Esempi: filigrana o logo di un portale di aste o di
un'agenzia, timbro, nome o marca del telefono, data o testo digitale, nome di una città scritto sopra la foto. NON
contano le scritte vere presenti sul posto e fotografate: insegne di negozi o di centri commerciali, cartelli, targhe
delle vie, scritte sui muri, manifesti, etichette di oggetti. Rispondi sovrimpressa: true solo se la scritta è stata
aggiunta sopra la foto.`;

const SISTEMA_RITRATTO = `Guardi un ritaglio ingrandito di una foto di un immobile in vendita, prima che vada su un sito
pubblico. Nel ritaglio c'è un viso dentro un quadro, una cornice, un poster o una statua. Domanda: quel viso ha l'aspetto
di una FOTOGRAFIA di una persona? Rispondi "si" anche per una stampa d'epoca, in bianco e nero o seppia, un ritratto
fotografico incorniciato, un poster fotografico. Rispondi "no" solo se è chiaramente un dipinto, un disegno,
un'illustrazione, un santino o una statua. Rispondi "dubbio" se non puoi dirlo con certezza. In cosa_e scrivi che cosa è.`;

const SISTEMA_VISO = `Guardi un ritaglio ingrandito di una foto di un immobile in vendita, prima che vada su un sito pubblico.
Domanda: si vede un viso riconoscibile di una persona vera? Contano le persone presenti sul posto (anche riflesse) e i
visi nelle fotografie di famiglia appese o incorniciate. NON contano: giacche o vestiti appesi, cuscini, ombre,
manichini, statue, quadri dipinti, poster, persone su TV o schermi, persone di spalle, visi già coperti o sfocati, visi
così piccoli o confusi che non si potrebbe riconoscere nessuno. Rispondi viso_riconoscibile: true solo se ne sei sicuro.`;

const SISTEMA_MARCHIO = `Ricevi due ritagli della stessa zona di una foto di un immobile. Il primo (PRIMA) ha una scritta, un
logo o una filigrana sovrimpressa da un portale. Il secondo (DOPO) è la stessa zona dopo la pulizia automatica.
Domanda: nel DOPO si legge ancora una parte della scritta o si riconosce ancora il logo del PRIMA?
Conta (resta: true): anche UNA sola lettera, cifra o pezzo di parola della scritta che si distingue, anche sbiadito o
semitrasparente (4658261/32206: restano una «e» e una «t» di fallcoaste.it); la sagoma riconoscibile del logo, per
esempio il martelletto, uno stemma o il disegno del marchio, anche sbiadita.
Anche UNA SOLA lettera sbiadita, se si riconosce come lettera della scritta, vale resta: true (Daniele, 30/12 sera,
4658261/32206: sulla facciata a sinistra restavano «w . f» e «w .» di www.fallcoaste.it, quasi trasparenti, ed era
stata approvata). Guarda con attenzione dove nel PRIMA c'erano le lettere: se nel DOPO si intravede ancora il disegno
di una lettera, anche chiaro su chiaro, è resta: true.
NON conta (resta: false), regola di Daniele del 30/12/2026: aloni, macchie chiare o scure, zone impastate, sbavate o
sfocate, toni di colore diversi, fasce o riquadri colorati rimasti vuoti, se lì non si legge nessuna lettera e non si
riconosce il logo (4647431/7892 e 4672254/33208: solo aloni, vanno bene). Le macchie e i dettagli naturali della
scena non contano mai.
Rispondi resta: true solo se nel DOPO si legge ancora qualcosa della scritta o si riconosce il logo; in cosa_resta
scrivi che cosa si legge o si riconosce.`;

const SISTEMA_VISO_DOPO = `Ricevi due ritagli della stessa zona di una foto di un immobile in vendita, prima che vada su un
sito pubblico. Nel primo (PRIMA) c'è una persona. Il secondo (DOPO) è la stessa zona dopo la sfocatura automatica del viso.
Domanda: nel DOPO si vede ancora il viso della persona, anche in parte (occhi, naso, bocca, lineamenti)?
Rispondi si_vede: false solo se nel DOPO il viso è coperto dalla sfocatura e non si distinguono i lineamenti. Se la
sfocatura è finita accanto alla testa (sul muro, sul soffitto) e il viso è rimasto com'era, è si_vede: true.
Persona di spalle o testa già coperta in modo che non si veda il viso: si_vede: false.
sicuro: false se il ritaglio è troppo piccolo o confuso per dirlo con certezza. In cosa_vedi scrivi che cosa vedi nel
DOPO al posto del viso.`;

type Voce = { chiave: string; tipo: "viso" | "viso_dopo" | "marchio" | "scritta" | "ritratto"; img: string; img2?: string };
const lista = JSON.parse(readFileSync(listaF, "utf8")) as Voce[];
const fatti = new Set(existsSync(uscita) ? readFileSync(uscita, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.stop !== "errore").map((r) => r.chiave) : []);
const spesa = existsSync(spesaF) ? JSON.parse(readFileSync(spesaF, "utf8")) : { dollari: 0, chiamate: 0 };
const coda = lista.filter((r) => !fatti.has(r.chiave));
let fermo = "";
console.log(`${coda.length} ritagli da verificare (${fatti.size} già fatti), spesa finora ${spesa.dollari.toFixed(4)} $ su ${TETTO} $`);

const jpg = async (p: string) => (await sharp(p).resize(1024, 1024, { fit: "inside" }).flatten({ background: "#ffffff" }).jpeg({ quality: 88 }).toBuffer()).toString("base64");
const immagine = (data: string) => ({ type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data } });

async function una(r: Voce) {
  if (fermo) return;
  if (spesa.dollari > TETTO - 0.002) { fermo = `vicino al tetto di ${TETTO} $`; return; }
  const t0 = Date.now();
  try {
    const content = r.tipo === "viso"
      ? [immagine(await jpg(r.img)), { type: "text" as const, text: "Si vede un viso riconoscibile di una persona vera?" }]
      : r.tipo === "ritratto"
      ? [immagine(await jpg(r.img)), { type: "text" as const, text: "Il viso ha l'aspetto di una fotografia di una persona?" }]
      : r.tipo === "scritta"
      ? [immagine(await jpg(r.img)), { type: "text" as const, text: "La scritta è sovrimpressa alla foto o è vera, presente sul posto?" }]
      : r.tipo === "viso_dopo"
      ? [{ type: "text" as const, text: "PRIMA:" }, immagine(await jpg(r.img)), { type: "text" as const, text: "DOPO:" }, immagine(await jpg(r.img2!)),
         { type: "text" as const, text: "Nel DOPO si vede ancora il viso?" }]
      : [{ type: "text" as const, text: "PRIMA:" }, immagine(await jpg(r.img)), { type: "text" as const, text: "DOPO:" }, immagine(await jpg(r.img2!)),
         { type: "text" as const, text: "Nel DOPO si legge ancora una parte della scritta o si riconosce il logo?" }];
    const m = await client.messages.parse({
      model: MODELLO, max_tokens: 1000,
      system: r.tipo === "viso" ? SISTEMA_VISO : r.tipo === "ritratto" ? SISTEMA_RITRATTO : r.tipo === "viso_dopo" ? SISTEMA_VISO_DOPO : r.tipo === "scritta" ? SISTEMA_SCRITTA : SISTEMA_MARCHIO,
      messages: [{ role: "user", content }],
      output_config: { format: zodOutputFormat((r.tipo === "viso" ? Viso : r.tipo === "ritratto" ? Ritratto : r.tipo === "viso_dopo" ? VisoDopo : r.tipo === "scritta" ? Scritta : Marchio) as typeof Viso) },
    });
    const d = prezzo(m.usage.input_tokens, m.usage.output_tokens);
    spesa.dollari += d; spesa.chiamate += 1;
    writeFileSync(spesaF, JSON.stringify(spesa));
    appendFileSync(uscita, JSON.stringify({ chiave: r.chiave, tipo: r.tipo, stop: m.stop_reason, esito: m.stop_reason === "end_turn" ? m.parsed_output : null, dollari: d, ms: Date.now() - t0 }) + "\n");
  } catch (err: any) {
    if ([400, 401, 403].includes(err?.status)) fermo = `errore del conto ${err.status}`;
    appendFileSync(uscita, JSON.stringify({ chiave: r.chiave, tipo: r.tipo, stop: "errore", esito: null, errore: String(err).slice(0, 200) }) + "\n");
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
