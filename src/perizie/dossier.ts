/**
 * Letture AI dedicate al Dossier (Daniele, 28/12/2026). Sono DUE letture separate da quella della Scheda
 * (estrazione.ts), ognuna con il suo schema, per non superare il limite dello schema e perché le istruzioni sono
 * opposte: la lettura della Scheda ignora modalità di partecipazione, cauzione e saldo; qui servono proprio quelle.
 *
 *  1. «partecipazione»: SOLO l'avviso di vendita. Modalità di vendita, dove e entro quando si offre, documenti,
 *     cauzione e intestazione, chi può offrire, rilanci, saldo, che cosa succede sotto il prezzo base.
 *  2. «dossier»: perizia e avviso. I punti che contano in parole semplici, con la pagina del documento, e le voci
 *     di quell'asta per le domande al custode e per la lista del sopralluogo.
 *
 * Il testo arriva dal servizio con un segno all'inizio di ogni pagina: «[[pagina N]]». Le pagine citate si
 * controllano poi nel servizio (pagina inesistente = errore).
 *
 * Nessun nome di persona, nessun recapito, nessun IBAN: un IBAN trascritto male farebbe perdere la cauzione, quindi
 * si indica solo la pagina dell'avviso dove si trova.
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod/v4";
import { MODELLO_PERIZIE } from "./estrazione.js";

export const VERSIONE_LETTURA_DOSSIER = 1;

/** Le modalità di vendita che il Dossier sa spiegare. «non indicata»: mai indovinare. */
export const MODALITA = ["in presenza", "telematica sincrona", "telematica asincrona", "sincrona mista", "non indicata"] as const;

// Ogni campo è obbligatorio: il dato assente è la stringa vuota (o 0 per le pagine). Così lo schema non ha campi
// facoltativi né alternative, che sono quelli contati dal limite dello schema.
export const LetturaPartecipazione = z.object({
  modalita: z.enum(MODALITA),
  modalita_pagina: z.number().int(),
  dove: z.string(),
  gestore: z.string(),
  termine_offerte: z.string(),
  come_si_presenta: z.string(),
  busta_esterno: z.string(),
  offerta_indicazioni: z.string(),
  documenti: z.array(z.string()),
  cauzione_misura: z.string(),
  cauzione_come: z.string(),
  cauzione_intestazione: z.string(),
  cauzione_pagina: z.number().int(),
  chi_puo_offrire: z.string(),
  data_gara: z.string(),
  gara_come: z.string(),
  rilancio_minimo: z.string(),
  rilancio_tempo: z.string(),
  saldo_termine: z.string(),
  sotto_base: z.string(),
  sotto_base_pagina: z.number().int(),
  visita: z.string(),
  pagine_regole: z.string(),
  recapiti_custode_pagina: z.number().int(),
  modello_offerta: z.string(),
});
export type LetturaPartecipazione = z.infer<typeof LetturaPartecipazione>;

export const TEMI = ["urbanistica", "parti comuni", "stato", "impianti", "rischio", "vincoli", "spese", "altro"] as const;

export const LetturaDossier = z.object({
  punti: z.array(
    z.object({
      titolo: z.string(),
      spiegazione: z.string(),
      comporta: z.string(),
      tema: z.enum(TEMI),
      perizia_pagina: z.number().int(),
      avviso_pagina: z.number().int(),
    }),
  ),
  occupazione_fatto: z.string(),
  occupazione_perizia_pagina: z.number().int(),
  occupazione_avviso_pagina: z.number().int(),
  parti_comuni_accenno: z.string(),
  stato_accenno: z.string(),
  rischi_titolo: z.string(),
  rischi_accenno: z.string(),
  vincoli_accenno: z.string(),
  spese_accenno: z.string(),
  composizione: z.string(),
  accessorio_nome: z.string(),
  accessorio_testo: z.string(),
  piano: z.string(),
  finestre: z.string(),
  elettrico_gas: z.string(),
  riscaldamento: z.string(),
  per_abitarci: z.array(z.string()),
  per_investimento: z.array(z.string()),
  da_aggiungere: z.array(z.object({ voce: z.string(), nota: z.string() })),
  domande: z.array(z.object({ testo: z.string(), perizia_pagina: z.number().int(), avviso_pagina: z.number().int() })),
  controlli: z.array(z.object({ testo: z.string(), perizia_pagina: z.number().int() })),
});
export type LetturaDossier = z.infer<typeof LetturaDossier>;

const REGOLE_COMUNI = `
Regole che valgono sempre:
- Scrivi in italiano semplice, frasi brevi, dando del tu a chi legge. Niente gergo: se usi un termine tecnico, spiegalo in poche parole.
- Riporta solo ciò che è scritto nei documenti. Se un dato non c'è, lascia la stringa vuota: non dedurre e non indovinare.
- Il testo ha un segno all'inizio di ogni pagina: «[[pagina N]]». Quando un campo chiede una pagina, scrivi il numero N della pagina in cui si trova il dato. Se non sei sicuro della pagina scrivi 0. Non inventare mai un numero di pagina.
- Mai nomi e cognomi di persone (debitori, occupanti, delegato, custode, perito, giudice, creditori), mai telefoni, email, codici fiscali. Gli enti si possono nominare (tribunale, associazione notarile, istituto di vendite, gestore della vendita telematica, Comune).
- Mai un IBAN o un numero di conto: indica solo la pagina dell'avviso in cui si trova.
- Gli importi in euro si scrivono come nel documento, con il punto delle migliaia: «3.872 €».`;

export const SISTEMA_PARTECIPAZIONE = `Leggi l'avviso di vendita di un'asta immobiliare giudiziaria italiana e spieghi a una persona non esperta COME SI PARTECIPA a questa asta.
${REGOLE_COMUNI}

Che cosa compilare:
- modalita: come si svolge la vendita secondo l'avviso. «in presenza»: offerte in busta chiusa di carta e gara in sala, senza offerta online. «telematica sincrona»: offerte solo online e gara online in diretta, tutti collegati alla stessa ora. «telematica asincrona»: offerte solo online e gara online che dura più ore o più giorni, con rilanci entro una scadenza. «sincrona mista»: si può offrire online oppure in busta di carta, e la gara si svolge insieme tra chi è collegato e chi è in sala. Se l'avviso non lo dice in modo chiaro: «non indicata».
- modalita_pagina: la pagina in cui l'avviso lo dice.
- dove: dove si presenta l'offerta, e nient'altro (al massimo 20 parole). In presenza: solo l'ente e l'indirizzo dove si consegna la busta («Associazione Notarile di Lecco, via Roma 28, settimo piano»). Telematica: il portale su cui si compila l'offerta. Mista: tutti e due.
- gestore: gestore della vendita telematica e indirizzo del suo sito, se indicati. Vuoto per le aste in presenza.
- termine_offerte: giorno e ora entro cui presentare l'offerta, come scritti nell'avviso.
- come_si_presenta: in una frase breve (al massimo 22 parole), che cosa si deve fare in pratica per presentare l'offerta (per esempio «si compila il modulo del Ministero sul portale e si invia per posta elettronica certificata, firmato digitalmente»).
- busta_esterno: solo per le offerte in busta di carta: che cosa si scrive, o non si deve scrivere, all'esterno della busta, in poche parole («nessuna scritta»). Vuoto se l'avviso non lo dice o se l'offerta è solo online.
- offerta_indicazioni: che cosa va scritto nell'offerta oltre al prezzo, in poche parole (al massimo 18 parole): «tempo di pagamento, indirizzo di posta certificata o domicilio nel comune del tribunale, richiesta dell'agevolazione prima casa».
- documenti: l'elenco di ciò che va allegato o messo nella busta: al massimo 6 voci, ognuna di poche parole («offerta in bollo da 16 €», «documento d'identità», «codice fiscale», «ricevuta del bonifico della cauzione», «estratto di matrimonio se sei sposato»).
- cauzione_misura: quanto, in poche parole («almeno il 10% del prezzo offerto»).
- cauzione_come: come si versa, in poche parole («assegno circolare non trasferibile», «bonifico sul conto della procedura») e, se indicato, entro quando deve risultare accreditata.
- cauzione_intestazione: a chi va intestato l'assegno o la causale del bonifico, come scritti nell'avviso. Mai l'IBAN.
- cauzione_pagina: la pagina con le istruzioni della cauzione (e l'IBAN, se c'è).
- chi_puo_offrire: chi può presentare l'offerta, in una frase breve (al massimo 18 parole): «tu, oppure un avvocato con procura speciale notarile».
- data_gara: giorno e ora dell'apertura delle offerte e della gara. Per l'asincrona anche quando la gara finisce.
- gara_come: come si svolge la gara tra più offerenti, in una frase breve (al massimo 22 parole): in sala tra i presenti, online in diretta, online per più giorni con prolungamento se arrivano rilanci negli ultimi minuti.
- rilancio_minimo: solo l'importo minimo di ogni rilancio («1.000 €»).
- rilancio_tempo: tempo per rilanciare, in poche parole («entro due minuti dall'ultimo»), se indicato.
- saldo_termine: solo il termine per pagare il saldo del prezzo, in poche parole («entro 120 giorni dall'aggiudicazione»).
- sotto_base: che cosa dice QUESTO avviso sulle offerte più basse del prezzo base: unica offerta inferiore al prezzo base, gara che si ferma sotto il prezzo base, domande di assegnazione dei creditori. Due o tre frasi semplici e complete, al massimo 55 parole in tutto. Vuoto se l'avviso non ne parla.
- sotto_base_pagina: la pagina in cui ne parla.
- visita: come si chiede la visita secondo l'avviso (modulo sul Portale delle Vendite Pubbliche, richiesta al custode…), senza nomi né recapiti.
- pagine_regole: le pagine dell'avviso con le regole di partecipazione, per esempio «6-12».
- recapiti_custode_pagina: la pagina dell'avviso in cui sono scritti i recapiti del custode (solo il numero di pagina, mai i recapiti).
- modello_offerta: solo il luogo in cui si trova il modello dell'offerta, se l'avviso lo indica («sul sito www.esempio.it», «in cancelleria»).`;

export const SISTEMA_DOSSIER = `Leggi la perizia e l'avviso di vendita di un immobile all'asta giudiziaria in Italia e li spieghi a una persona non esperta che sta pensando di fare un'offerta. Il tuo testo entra in un dossier di poche pagine: deve essere chiaro, concreto e breve.
${REGOLE_COMUNI}
- Non riportare le clausole standard di ogni avviso (vendita nello stato di fatto e di diritto, a corpo e non a misura, assenza di garanzia per vizi, termini di legge per la sanatoria, spese di trasferimento, cancellazione delle formalità) né le regole per partecipare (modalità, cauzione, saldo): quelle stanno in un'altra pagina.
- Non promettere mai quando l'immobile sarà libero.

Che cosa compilare:
- punti: da 3 a 6 punti, i più importanti per chi compra, in ordine di importanza. Ogni punto riguarda UNA cosa: una difformità edilizia o catastale, opere abusive nelle parti comuni, amianto o altri materiali da rimuovere, agibilità o titolo edilizio mancanti, stato degli impianti, spese condominiali o assenza del condominio, vincoli e servitù che restano, formalità non cancellabili, lavori urgenti. NON fare un punto sull'occupazione: va nei campi «occupazione_…».
  · titolo: al massimo 7 parole, concreto («Tettoie abusive nel cortile comune», «Mancano titolo edilizio e agibilità»).
  · spiegazione: due o tre frasi: che cosa ha trovato il perito, in parole semplici.
  · comporta: una o due frasi che completano «Che cosa comporta:»: il costo indicato nei documenti, oppure che cosa dovrà fare chi compra. Se la cifra non c'è, dillo («senza cifra in perizia»). Non stimare cifre tue.
  · tema: «urbanistica» per difformità della casa, «parti comuni» per ciò che riguarda cortile, tetto, scale e altre parti comuni, «stato» o «impianti», «rischio» per amianto, crolli, materiali pericolosi, «vincoli», «spese», «altro».
  · perizia_pagina e avviso_pagina: la pagina del documento in cui si trova (0 se quel documento non ne parla).
- occupazione_fatto: una frase con il fatto e basta: chi abita o usa l'immobile secondo i documenti (nessuno; il debitore; una persona senza titolo; un inquilino con contratto, con data di registrazione e scadenza se indicate) e se i documenti dicono che il titolo è opponibile alla procedura. Senza nomi.
- occupazione_perizia_pagina, occupazione_avviso_pagina: le pagine in cui se ne parla.
- parti_comuni_accenno: se ci sono opere abusive o lavori da fare nelle parti comuni, al massimo 7 parole («le tettoie abusive del cortile comune»). Altrimenti vuoto.
- stato_accenno: al massimo 8 parole sullo stato e sugli impianti («Impianti molto scarsi, caldaia non funzionante»).
- rischi_titolo: tre o quattro parole che riassumono rischi e obblighi per chi compra («Rimozioni da dividere», «Lavori urgenti al tetto»). Vuoto se i documenti non indicano rischi né obblighi particolari.
- rischi_accenno: una frase breve che li nomina, al massimo 14 parole.
- vincoli_accenno: poche parole su vincoli, servitù, diritti di terzi o formalità che restano dopo la vendita. Se ipoteche e pignoramenti vengono cancellati e non resta altro, scrivi «Ipoteca e pignoramenti cancellati».
- spese_accenno: poche parole sulle spese condominiali o comuni («Spese comuni di circa 420 € l'anno»).
- composizione: i locali, in breve («Ingresso, cucina, soggiorno, bagno, due camere»).
- accessorio_nome e accessorio_testo: la pertinenza principale, se c'è («Sottotetto» / «Un locale non abitabile al terzo piano»; «Box» / «Un posto auto al piano interrato»). Altrimenti vuoti.
- piano: piano e ascensore («Primo, senza ascensore»).
- finestre: materiale, vetri e stato, se descritti («Legno, vetro singolo: scarse»).
- elettrico_gas: stato degli impianti elettrico e del gas, al massimo 5 parole («Molto scarsi»).
- riscaldamento: tipo e stato, al massimo 6 parole («Autonomo, caldaia non funzionante»).
- per_abitarci: al massimo 2 domande brevi (al massimo 12 parole l'una) che chi vuole ABITARCI dovrebbe farsi, nate da ciò che dice la perizia di questa casa («Il primo piano senza ascensore ti va bene?»).
- per_investimento: al massimo 1 domanda breve (al massimo 12 parole) per chi compra per INVESTIMENTO, nata dai documenti di questa asta.
- da_aggiungere: al massimo 2 spese per LAVORI che chi compra dovrà sostenere e che i documenti NON quantificano (ristrutturazione, quota per lavori sulle parti comuni…). «voce»: nome breve; «nota»: perché, in una frase breve. Mai voci sull'occupazione o sulla liberazione dell'immobile.
- domande: da 4 a 6 domande da fare al custode o al delegato, nate dai documenti di QUESTA asta, ognuna legata a una pagina (per esempio: «Per l'amianto nel sottotetto: qualcuno ha già fatto l'autonotifica alla ASL o chiesto un preventivo?»). Ogni domanda al massimo 20 parole. Niente domande generiche valide per ogni asta, niente domande su chi abita la casa o sulla liberazione (ci sono già). Se i documenti non offrono spunti, lascia l'elenco vuoto.
- controlli: da 4 a 6 controlli da fare durante la visita, nati dalla perizia di QUESTA casa, ognuno legato a una pagina («Caldaia: si ripara o va sostituita? Dove scarica?»). Formato: il punto da guardare, due punti, la domanda; al massimo 16 parole in tutto. Se la perizia non offre spunti, lascia l'elenco vuoto.`;

export type TipoLetturaDossier = "partecipazione" | "dossier";

export interface DocumentoDossier {
  ruolo: "perizia" | "avviso";
  nome: string;
  /** Testo con il segno «[[pagina N]]» all'inizio di ogni pagina. */
  testo: string;
}

export interface RichiestaDossier {
  tipo: TipoLetturaDossier;
  annuncio: { id: string; lotto?: string | null; comune?: string | null; indirizzo?: string | null; prezzoBase?: number | null };
  documenti: DocumentoDossier[];
}

export interface RispostaDossier {
  ok: boolean;
  tipo?: TipoLetturaDossier;
  lettura?: LetturaPartecipazione | LetturaDossier | null;
  versione?: number;
  modello?: string;
  stop?: string | null;
  tokenIngresso?: number;
  tokenUscita?: number;
  errore?: string;
}

/** Messaggio per l'AI: i documenti (solo l'avviso per la «partecipazione») e i dati dell'annuncio. */
export function contenutoDossier(r: RichiestaDossier): Anthropic.ContentBlockParam[] {
  const documenti = r.tipo === "partecipazione" ? r.documenti.filter((d) => d.ruolo === "avviso") : r.documenti;
  const blocchi: Anthropic.ContentBlockParam[] = documenti.map((d) => ({
    type: "text",
    text: `=== ${d.ruolo === "avviso" ? "Avviso di vendita" : "Perizia"}: ${d.nome} ===\n${d.testo}`,
  }));
  const a = r.annuncio;
  blocchi.push({
    type: "text",
    text:
      `Annuncio ${a.id}` +
      (a.lotto ? ` — lotto ${a.lotto}` : "") +
      (a.prezzoBase != null ? ` — prezzo base € ${a.prezzoBase}` : "") +
      `\nComune: ${a.comune ?? "?"} — indirizzo: ${a.indirizzo ?? "?"}` +
      (r.tipo === "partecipazione"
        ? "\n\nCompila i campi su come si partecipa a questa asta."
        : "\n\nCompila i campi del dossier per il lotto di questo annuncio."),
  });
  return blocchi;
}

/** Una lettura del Dossier. Senza documenti adatti non chiama l'AI. */
export async function leggiDossier(client: Anthropic, r: RichiestaDossier): Promise<RispostaDossier> {
  if (r.tipo !== "partecipazione" && r.tipo !== "dossier") return { ok: false, errore: "tipo di lettura sconosciuto" };
  const contenuto = contenutoDossier(r);
  if (contenuto.length < 2) return { ok: false, tipo: r.tipo, errore: "nessun documento da leggere" };
  const risposta = await client.messages.parse({
    model: MODELLO_PERIZIE,
    // il ragionamento del modello conta nei token in uscita: con 8.000 la risposta arrivava troncata (Lecco, 28/12/2026)
    max_tokens: 20000,
    system: r.tipo === "partecipazione" ? SISTEMA_PARTECIPAZIONE : SISTEMA_DOSSIER,
    messages: [{ role: "user", content: contenuto }],
    output_config: { format: zodOutputFormat(r.tipo === "partecipazione" ? LetturaPartecipazione : LetturaDossier) },
  });
  const lettura = risposta.stop_reason === "end_turn" ? (risposta.parsed_output ?? null) : null;
  return {
    ok: lettura != null,
    tipo: r.tipo,
    lettura,
    versione: VERSIONE_LETTURA_DOSSIER,
    modello: MODELLO_PERIZIE,
    stop: risposta.stop_reason,
    tokenIngresso: risposta.usage.input_tokens,
    tokenUscita: risposta.usage.output_tokens,
    ...(lettura == null ? { errore: `lettura non completata (${risposta.stop_reason})` } : {}),
  };
}
