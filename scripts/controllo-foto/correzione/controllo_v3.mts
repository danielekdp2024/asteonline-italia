/**
 * Controllo delle foto con Haiku per la correzione automatica (regole di Daniele del 28/12/2026, versione 3).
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
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import sharp from "sharp";
import { z } from "zod/v4";

const [listaF, uscita, spesaF, tettoS] = process.argv.slice(2);
const TETTO = Number(tettoS || 1);
const MODELLO = "claude-haiku-5-5";
const LATO = 1568;
const prezzo = (i: number, o: number) => (i * 0.1 + o * 0.5) / 1e6;
const client = new Anthropic({ maxRetries: 4 });

const Box = z.array(z.number()).describe("[x0,y0,x1,y1] in millesimi della larghezza e dell'altezza (0-1000)");
const Esito = z.object({
  tipo: z.enum(["foto", "pagina_con_piu_foto", "pagina_o_testo", "planimetria", "mappa_o_catastale", "immagine_google", "vuota_o_illeggibile"]),
  marchi: z.array(z.object({
    portale: z.enum(["ivg", "pbg", "astegiudiziarie", "fallco", "astalegale", "google", "altro"]),
    descrizione: z.string(),
    dove: Box,
  })),
  persone: z.array(z.object({
    tipo: z.enum(["persona_reale", "solo_volto", "foto_di_famiglia", "in_tv_o_schermo", "quadro_poster_o_immagine_sacra"]),
    gia_coperta: z.boolean(),
    minuscola: z.boolean(),
    dove: Box,
  })),
  targhe: z.array(z.object({ targa_leggibile: z.boolean(), dove_veicolo: Box, dove_targa: Box })),
  nomi: z.array(z.object({ testo: z.string(), dove: Box })),
  dubbio: z.boolean(),
  nota: z.string(),
});

const SISTEMA = `Controlli foto di immobili in vendita all'asta prima che vadano su un sito pubblico. La foto deve uscire pulita:
niente marchi o filigrane di portali, niente persone, niente targhe leggibili, niente nomi di persone. Guarda TUTTA
l'immagine: bordi, angoli, sfondo, specchi, vetri, schermi. Un errore che lascia passare qualcosa è grave.

- tipo: "foto" se è una fotografia scattata sul posto. "pagina_con_piu_foto": pagina di perizia o collage con due o più
  foto separate (anche con didascalie o testo). "pagina_o_testo": pagina di testo, schermata, disegno. "planimetria".
  "mappa_o_catastale": mappe, estratti catastali, ortofoto. "immagine_google": Street View, Google Maps, Google Earth
  o simili (indizi: scritta Google, sfocature automatiche di volti o targhe, ripresa dal centro della strada, frecce
  dell'interfaccia, vista satellitare). "vuota_o_illeggibile": nera, bianca, rotta.
- marchi: ogni logo o scritta sovrimpressa di un portale, di un'agenzia o di un istituto (IVG Istituto Vendite Giudiziarie,
  PBG, Aste Giudiziarie, Fallco, Astalegale, Google, altri), anche chiara, semitrasparente o ripetuta. Una voce per ogni
  copia ben visibile (al massimo 8). NON contano la data o l'ora della fotocamera, né le insegne vere presenti sul posto.
  Il nome del modello del telefono stampato sulla foto (es. "Galaxy ...", "Shot on ...") va indicato come "altro".
- persone: ogni persona o parte di persona. tipo: "persona_reale" (anche parziale: gamba, braccio, sagoma, riflesso);
  "solo_volto" se si vede solo un volto; "foto_di_famiglia" per fotografie vere di persone appese o incorniciate;
  "in_tv_o_schermo" per persone su TV o monitor; "quadro_poster_o_immagine_sacra" per dipinti, poster, santini, statue.
  gia_coperta: true se la persona è già nascosta dal perito (riquadro, cerchio, sfocatura che la copre del tutto).
  minuscola: true se è una figura lontanissima, non riconoscibile, più piccola di un dito sulla foto.
- targhe: ogni veicolo con la targa visibile. targa_leggibile: true se i caratteri si leggono o quasi. dove_veicolo: il
  veicolo; dove_targa: la targa (se non la vedi bene, la zona dove dovrebbe essere).
- nomi: nomi o cognomi di persone leggibili (campanelli, cassette postali, targhette sulle porte, firme digitali, timbri),
  numeri di telefono o email. Non contano i nomi di negozi, marche o vie.
- dove: riquadro stretto attorno alla cosa, in millesimi: [sinistra, alto, destra, basso], 0-1000.
- dubbio: true se non sei sicuro. nota: al massimo 15 parole.`;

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
  const img = await sharp(r.path).rotate().resize(LATO, LATO, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer();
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
if (fermo) { console.log("FERMO: " + fermo); process.exit(3); }
