/**
 * Controllo delle foto con Haiku (istruzioni V2 della prova, più il campo «sfocata»).
 * Uso: npx tsx scripts/controllo-foto/controllo_haiku.mts <lista.json> <uscita.jsonl> [quante] [modello]
 * Salva la risposta completa (contenuto, motivo di fine, token). Tetto: TETTO_USD (spesa totale del file di uscita).
 * Si ferma da solo al primo errore di conto (400/401/403, es. tetto di spesa del conto raggiunto).
 * La chiave viene da .env (dotenv): lo script non la stampa mai. Riprende da dove si era fermato.
 */
import "dotenv/config";
import { readFileSync, existsSync, appendFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import sharp from "sharp";
import { z } from "zod/v4";

const [rif, uscita, quanteS, modelloS] = process.argv.slice(2);
const MODELLO = modelloS || "claude-haiku-5-5";
const LATO = Number(process.env.LATO || 1568);
const V2 = true;
const TETTO = Number(process.env.TETTO_USD || 1.5);
const prezzo = (i: number, o: number) => (i * 0.1 + o * 0.5) / 1e6;
const quante = Number(quanteS || 1e9);
const client = new Anthropic({ maxRetries: 4 });

const Esito = z.object({
  tipo_immagine: z.enum(["foto", "mappa", "vista_aerea", "street_view", "planimetria", "disegno_o_pagina", "non_mostra_immobile"]),
  persone: z.enum(["nessuna", "minuscola_non_riconoscibile", "riconoscibile_o_ben_visibile"]),
  targa_leggibile: z.boolean(),
  dati_personali_leggibili: z.boolean(),
  marchio_o_filigrana: z.boolean(),
  rotazione_necessaria: z.enum(["0", "90_orario", "180", "90_antiorario"]),
  riquadri_o_segni_del_perito: z.boolean(),
  stanza: z.enum(["esterno", "soggiorno", "cucina", "camera", "bagno", "balcone_vista", "pertinenza", "interno", "dettaglio"]),
  sfocata: z.boolean(),
  dubbio: z.boolean(),
  nota: z.string(),
});

const SISTEMA = `Controlli foto di immobili in vendita all'asta, prese dai documenti del tribunale, prima che vadano su un sito pubblico.
Per ogni immagine rispondi solo con i campi richiesti.
- tipo_immagine: "foto" solo se è una fotografia vera scattata sul posto. Mappe, estratti catastali, ortofoto e viste satellitari = "mappa"; viste dall'alto 3D tipo Google Earth = "vista_aerea"; immagini di Google Street View (filigrana Google, sfocature automatiche, frecce di navigazione, ripresa dal centro della strada con ombra del veicolo) = "street_view"; piante e planimetrie = "planimetria"; disegni, tavole, pagine di testo, schermate = "disegno_o_pagina".
- persone: "minuscola_non_riconoscibile" se c'è solo una figura piccolissima o un pezzetto di corpo sullo sfondo; "riconoscibile_o_ben_visibile" se una persona è vicina, ha il corpo ben visibile o il volto riconoscibile, anche se il volto è coperto, anche riflessa in uno specchio o ritratta in un quadro o in una foto appesa. Altrimenti "nessuna".
- targa_leggibile: una targa d'auto leggibile e non già sfocata.
- dati_personali_leggibili: nomi di persone, telefoni, indirizzi email o documenti leggibili (non i nomi di negozi o le scritte generiche).
- marchio_o_filigrana: marchio o scritta di un sito o di un'agenzia sovrimpressa sulla foto (non la data della fotocamera).
- rotazione_necessaria: di quanto va girata l'immagine perché sia dritta (pavimento in basso, cielo in alto).
- riquadri_o_segni_del_perito: riquadri, cerchi, frecce o righe colorate disegnati sopra la foto.
- stanza: il tipo di ambiente mostrato ("interno" per corridoi, ingressi, scale e locali generici; "pertinenza" per garage, cantine, box, depositi; "dettaglio" per impianti, contatori, particolari).
- dubbio: true se non sei sicuro di uno dei campi che farebbero scartare o ritoccare la foto.
- nota: al massimo 15 parole, solo se c'è qualcosa da segnalare.`;


const SISTEMA2 = `Controlli foto di immobili in vendita all'asta, prese dai documenti del tribunale, prima che vadano su un sito pubblico. Un errore che lascia passare una persona, un dato personale o un'immagine di Google è grave; fermare una foto buona costa poco. Guarda TUTTA l'immagine, anche bordi, sfondo, porte, finestre e specchi.
- tipo_immagine:
  "foto" solo se è una fotografia scattata sul posto dal perito.
  "street_view": immagine di Google Street View o Google Earth anche senza filigrana evidente. Indizi: scritta Google o ©Google in qualunque angolo, zone sfocate o pixelate automatiche (volti, targhe, insegne), qualità bassa e colori slavati, ripresa dal centro della strada ad altezza del tetto di un'auto, ombra o pezzo del veicolo in basso, frecce o pulsanti dell'interfaccia. Se due o più indizi: "street_view".
  "mappa": mappe, estratti catastali, ortofoto, viste satellitari, schermate di portali con mappa. "vista_aerea": viste dall'alto 3D. "planimetria": piante. "disegno_o_pagina": disegni, tavole, pagine di testo, schermate di siti o annunci.
  "non_mostra_immobile": foto che non mostrano l'immobile (dall'interno di un'auto, ritratti, documenti fotografati, oggetti fuori contesto).
- persone: cerca con cura anche figure piccole e parziali (una spalla, una gamba, una sagoma dietro un vetro o tra le auto, un operaio su un'impalcatura).
  "minuscola_non_riconoscibile": figura piccolissima o parziale, lontana, non riconoscibile.
  "riconoscibile_o_ben_visibile": persona vicina, o con il corpo ben visibile, o volto riconoscibile anche se coperto; vale anche riflessa in uno specchio o nel vetro, ritratta in un quadro o in una foto appesa.
  Il dito del fotografo sul bordo non è una persona. Altrimenti "nessuna".
- targa_leggibile: una targa d'auto leggibile e non già sfocata.
- dati_personali_leggibili: nomi o cognomi di persone (anche scritti a mano, su muri, cartelli, striscioni, cassette postali, campanelli), numeri di telefono, email, documenti leggibili. Non contano nomi di negozi, marche e scritte generiche.
- marchio_o_filigrana: logo o scritta di un sito, di un portale o di un'agenzia sovrimpressa sulla foto. Non contano la data o l'ora stampate dalla fotocamera, né insegne e scritte reali presenti sul posto.
- rotazione_necessaria: guarda pavimento, soffitto, porte, sanitari, mobili e cielo. Se il pavimento o il cielo stanno di lato, o porte e finestre sono orizzontali, la foto è girata: indica di quanto va girata perché sia dritta. "0" solo se è già dritta.
- riquadri_o_segni_del_perito: riquadri, cerchi, frecce, numeri o righe colorate disegnati sopra la foto.
- stanza: "interno" per corridoi, ingressi, scale e locali generici; "pertinenza" per garage, cantine, box, depositi, soffitte; "dettaglio" per impianti, contatori, particolari.
- sfocata: true solo se la foto è molto sfocata, mossa o così scura o sgranata che non si capisce cosa mostra.
- dubbio: true se non sei sicuro di persone, Street View, dati personali, targhe o rotazione.
- nota: al massimo 15 parole.`;

const rif_ = JSON.parse(readFileSync(rif, "utf8")) as { id: string; path: string }[];
const righe = existsSync(uscita) ? readFileSync(uscita, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
const fatti = new Set(righe.filter((r) => r.stop !== "errore").map((r) => r.id));
let speso = righe.reduce((t, r) => t + prezzo(r.ingresso ?? 0, r.uscita ?? 0), 0);
let fermo = "";
const coda = rif_.filter((r) => !fatti.has(r.id)).slice(0, quante);
console.log(`${MODELLO}: ${coda.length} foto da controllare (${fatti.size} già fatte)`);

async function una(r: { id: string; path: string }) {
  if (fermo) return;
  if (speso >= TETTO) { fermo = `tetto di ${TETTO} $ raggiunto (speso ${speso.toFixed(3)} $)`; return; }
  const t0 = Date.now();
  let img: Buffer;
  try {
    img = await sharp(r.path).rotate().resize(LATO, LATO, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 82 }).toBuffer();
  } catch (err) {
    appendFileSync(uscita, JSON.stringify({ id: r.id, modello: MODELLO, stop: "immagine_illeggibile", esito: null, errore: String(err).slice(0, 200), ms: 0 }) + "\n");
    return;
  }
  try {
    const m = await client.messages.parse({
      model: MODELLO,
      max_tokens: 3000,
      system: V2 ? SISTEMA2 : SISTEMA,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: "image/jpeg", data: img.toString("base64") } },
            { type: "text", text: "Controlla questa immagine." },
          ],
        },
      ],
      output_config: { format: zodOutputFormat(Esito), ...(process.env.EFFORT ? { effort: process.env.EFFORT as "low" | "medium" | "high" } : {}) },
    });
    const riga = {
      id: r.id,
      modello: MODELLO,
      stop: m.stop_reason,
      esito: m.stop_reason === "end_turn" ? m.parsed_output : null,
      risposta: { id: m.id, content: m.content, stop_reason: m.stop_reason, usage: m.usage },
      ingresso: m.usage.input_tokens,
      uscita: m.usage.output_tokens,
      ms: Date.now() - t0,
    };
    appendFileSync(uscita, JSON.stringify(riga) + "\n");
    speso += prezzo(m.usage.input_tokens, m.usage.output_tokens);
  } catch (err: any) {
    if ([400, 401, 403].includes(err?.status)) fermo = `errore del conto ${err.status}: ${String(err?.error?.error?.message ?? err).slice(0, 160)}`;
    appendFileSync(
      uscita,
      JSON.stringify({ id: r.id, modello: MODELLO, stop: "errore", esito: null, errore: String(err).slice(0, 200), ms: Date.now() - t0 }) + "\n",
    );
  }
}

const T0 = Date.now();
let i = 0;
await Promise.all(
  Array.from({ length: 4 }, async () => {
    while (i < coda.length) await una(coda[i++]);
  }),
);
console.log(`fatto in ${((Date.now() - T0) / 1000).toFixed(0)} s, speso in tutto ${speso.toFixed(4)} $`);
if (fermo) { console.log("FERMO: " + fermo); process.exit(3); }
