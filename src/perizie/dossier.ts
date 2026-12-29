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

export const VERSIONE_LETTURA_DOSSIER = 3;

/** Le modalità di vendita che il Dossier sa spiegare. «non indicata»: mai indovinare. */
export const MODALITA = ["in presenza", "telematica sincrona", "telematica asincrona", "sincrona mista", "non indicata"] as const;

/** Il tipo di procedura: decide come si chiama (non sempre «RGE») e chi la conduce (non sempre il «delegato»). */
export const PROCEDURE = ["esecuzione immobiliare", "liquidazione controllata", "liquidazione giudiziale", "fallimento", "concordato preventivo",
  "divisione giudiziale", "altra", "non indicata"] as const;
export const FIGURE = ["delegato", "liquidatore", "curatore", "commissario", "non indicata"] as const;
export const DOCUMENTI = ["perizia", "avviso"] as const;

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
  procedura_tipo: z.enum(PROCEDURE),
  procedura_numero: z.string(),
  figura_vendita: z.enum(FIGURE),
  figura_pagina: z.number().int(),
  figura_frase: z.string(),
  termine_offerte_pagina: z.number().int(),
  termine_offerte_frase: z.string(),
  data_gara_pagina: z.number().int(),
  data_gara_frase: z.string(),
  compenso_euro: z.number(),
  compenso_cosa: z.string(),
  compenso_pagina: z.number().int(),
  compenso_frase: z.string(),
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
      frase_documento: z.enum(DOCUMENTI),
      frase: z.string(),
      gravita: z.number().int(),
      costo_o_rischio: z.boolean(),
    }),
  ),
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
  domande: z.array(z.object({ testo: z.string(), perizia_pagina: z.number().int(), avviso_pagina: z.number().int(), punto: z.number().int() })),
  controlli: z.array(z.object({ testo: z.string(), perizia_pagina: z.number().int(), punto: z.number().int() })),
});
export type LetturaDossier = z.infer<typeof LetturaDossier>;

export const TIPI_COSTO = ["regolarizzazione edilizia", "pratica catastale", "opere di ripristino o demolizione", "impianti", "certificazioni",
  "spese condominiali", "altro"] as const;
export const IRREGOLARITA = ["conforme", "difformita", "abusi", "non indicato"] as const;
export const REGOLARIZZABILE = ["si", "no", "in parte", "non indicato"] as const;
export const STATI_OCCUPAZIONE = ["libero", "abitato dal debitore", "abitato senza titolo", "locazione opponibile", "locazione non opponibile",
  "altro titolo", "non indicato"] as const;

export const CONDOMINIO = ["esiste", "non esiste", "non indicato"] as const;
export const TIPI_VINCOLO = ["ipoteca", "pignoramento", "servitù a carico", "servitù a favore", "convenzione", "sequestro", "domanda giudiziale",
  "diritto di terzi", "altro"] as const;
export const EFFETTI_VINCOLO = ["viene cancellato", "resta", "non indicato"] as const;

/** I FATTI: ogni importo, data, dato catastale, abuso, occupazione e vincolo con il documento, la pagina e la frase esatta
 *  da cui viene. Il servizio cerca la frase nel testo della pagina: ciò che non si trova non entra nel dossier. */
export const LetturaFatti = z.object({
  costi: z.array(z.object({
    voce: z.string(),
    importo_euro: z.number(),
    tipo: z.enum(TIPI_COSTO),
    documento: z.enum(DOCUMENTI),
    pagina: z.number().int(),
    frase: z.string(),
    gia_sottratto_dalla_stima: z.boolean(),
    solo_se: z.string(),
    da_verificare: z.string(),
  })),
  irregolarita: z.enum(IRREGOLARITA),
  irregolarita_cosa: z.string(),
  regolarizzabile: z.enum(REGOLARIZZABILE),
  irregolarita_documento: z.enum(DOCUMENTI),
  irregolarita_pagina: z.number().int(),
  irregolarita_frase: z.string(),
  parti_comuni_abusi: z.boolean(),
  parti_comuni_cosa: z.string(),
  parti_comuni_pagina: z.number().int(),
  parti_comuni_frase: z.string(),
  occupazione_perizia: z.enum(STATI_OCCUPAZIONE),
  occupazione_perizia_pagina: z.number().int(),
  occupazione_perizia_frase: z.string(),
  occupazione_avviso: z.enum(STATI_OCCUPAZIONE),
  occupazione_avviso_pagina: z.number().int(),
  occupazione_avviso_frase: z.string(),
  locazione_canone_euro: z.number(),
  locazione_canone_periodo: z.enum(["anno", "mese", "non indicato"]),
  locazione_durata: z.string(),
  locazione_scadenza: z.string(),
  locazione_disdetta_entro: z.string(),
  locazione_rinnovo: z.string(),
  locazione_documento: z.enum(DOCUMENTI),
  locazione_pagina: z.number().int(),
  locazione_frase: z.string(),
  spese_arretrate_euro: z.number(),
  spese_arretrate_documento: z.enum(DOCUMENTI),
  spese_arretrate_pagina: z.number().int(),
  spese_arretrate_frase: z.string(),
  catasto: z.array(z.object({
    foglio: z.string(),
    particella: z.string(),
    subalterno: z.string(),
    categoria: z.string(),
    rendita_euro: z.number(),
    documento: z.enum(DOCUMENTI),
    pagina: z.number().int(),
    frase: z.string(),
  })),
  condominio: z.enum(CONDOMINIO),
  condominio_pagina: z.number().int(),
  condominio_frase: z.string(),
  superficie_mq: z.number(),
  superficie_pagina: z.number().int(),
  superficie_frase: z.string(),
  superfici: z.array(z.object({ cosa: z.string(), mq: z.number(), pagina: z.number().int(), frase: z.string() })),
  stato_manutenzione: z.string(),
  stato_pagina: z.number().int(),
  stato_frase: z.string(),
  titolo_edilizio: z.string(),
  titolo_edilizio_pagina: z.number().int(),
  titolo_edilizio_frase: z.string(),
  valore_stima_euro: z.number(),
  valore_stima_netto: z.boolean(),
  valore_stima_pagina: z.number().int(),
  valore_stima_frase: z.string(),
  stime: z.array(z.object({ cosa: z.string(), valore_euro: z.number(), pagina: z.number().int(), frase: z.string() })),
  vincoli: z.array(z.object({
    descrizione: z.string(),
    tipo: z.enum(TIPI_VINCOLO),
    documento: z.enum(DOCUMENTI),
    pagina: z.number().int(),
    frase: z.string(),
    effetto: z.enum(EFFETTI_VINCOLO),
    effetto_documento: z.enum(DOCUMENTI),
    effetto_pagina: z.number().int(),
    effetto_frase: z.string(),
  })),
  compenso_scaglioni: z.array(z.object({ fino_a_euro: z.number(), importo_euro: z.number() })),
  compenso_pagina: z.number().int(),
  compenso_frase: z.string(),
});
export type LetturaFatti = z.infer<typeof LetturaFatti>;

/** Lettura economica: per il modello economico lo schema dei fatti è troppo grande («The compiled grammar is too large»,
 *  29/12/2026). I fatti si leggono allora in due metà, ognuna con le stesse istruzioni: «fatti_1» (costi, irregolarità, parti
 *  comuni, occupazione, locazione, spese e condominio) e «fatti_2» (catasto, superfici, stato, titolo edilizio, stima, vincoli,
 *  compenso). Il servizio le riunisce. */
const META_1 = { costi: true, irregolarita: true, irregolarita_cosa: true, regolarizzabile: true, irregolarita_documento: true, irregolarita_pagina: true,
  irregolarita_frase: true, parti_comuni_abusi: true, parti_comuni_cosa: true, parti_comuni_pagina: true, parti_comuni_frase: true, occupazione_perizia: true,
  occupazione_perizia_pagina: true, occupazione_perizia_frase: true, occupazione_avviso: true, occupazione_avviso_pagina: true, occupazione_avviso_frase: true,
  locazione_canone_euro: true, locazione_canone_periodo: true, locazione_durata: true, locazione_scadenza: true, locazione_disdetta_entro: true,
  locazione_rinnovo: true, locazione_documento: true, locazione_pagina: true, locazione_frase: true, spese_arretrate_euro: true,
  spese_arretrate_documento: true, spese_arretrate_pagina: true, spese_arretrate_frase: true, condominio: true, condominio_pagina: true,
  condominio_frase: true } as const;
export const LetturaFatti1 = LetturaFatti.pick(META_1);
export const LetturaFatti2 = LetturaFatti.omit(META_1);

/** Il secondo tentativo sui fatti non trovati («ricontrolla», sul testo) e il ricontrollo dei numeri dei documenti
 *  scansionati («immagine», sulle pagine del PDF): una risposta per ogni voce chiesta. */
export const LetturaVerifiche = z.object({
  esiti: z.array(z.object({
    id: z.string(),
    trovato: z.boolean(),
    documento: z.enum(DOCUMENTI),
    pagina: z.number().int(),
    frase: z.string(),
    valore_letto: z.string(),
  })),
});
export type LetturaVerifiche = z.infer<typeof LetturaVerifiche>;

/** I campi della «partecipazione» che la revisione può correggere (tutti, tranne l'elenco dei documenti da allegare). */
export const CAMPI_PARTECIPAZIONE = Object.keys(LetturaPartecipazione.shape).filter((k) => k !== "documenti") as [string, ...string[]];
export const ESITI_DUBBIO = ["confermato", "corretto", "aggiunto", "tolto", "nulla da aggiungere"] as const;

/** La REVISIONE della lettura economica (Daniele, 29/12/2026): il modello potente riceve i fatti estratti da due letture
 *  del modello economico, l'elenco dei dubbi e le sole pagine dubbie (con quelle vicine); conferma, corregge o aggiunge.
 *  Restituisce i fatti completi, le sole correzioni alla «partecipazione» e l'esito di ogni dubbio. */
export const LetturaRevisione = z.object({
  fatti: LetturaFatti,
  partecipazione: z.array(z.object({ campo: z.enum(CAMPI_PARTECIPAZIONE), valore: z.string() })),
  dubbi: z.array(z.object({ id: z.string(), esito: z.enum(ESITI_DUBBIO), nota: z.string() })),
});
export type LetturaRevisione = z.infer<typeof LetturaRevisione>;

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
- modello_offerta: solo il luogo in cui si trova il modello dell'offerta, se l'avviso lo indica («sul sito www.esempio.it», «in cancelleria»).
- procedura_tipo: il tipo di procedura scritto nell'avviso: «esecuzione immobiliare» (R.G.E.), «liquidazione controllata», «liquidazione giudiziale», «fallimento», «concordato preventivo», «divisione giudiziale», «altra». Se non è scritto: «non indicata».
- procedura_numero: numero e anno della procedura come nell'avviso («24/2026»).
- figura_vendita: chi conduce la vendita e a chi si chiedono informazioni secondo l'avviso: «delegato» (professionista o notaio delegato dal giudice dell'esecuzione), «liquidatore», «curatore», «commissario». Se non è chiaro: «non indicata».
- figura_pagina e figura_frase: la pagina e la frase dell'avviso che lo dice. La frase è una copia ESATTA di un pezzo dell'avviso (da 6 a 25 parole), senza nomi di persona: scegli un pezzo che non ne contiene.
- termine_offerte_pagina e termine_offerte_frase: la pagina e la copia ESATTA (da 6 a 25 parole) del pezzo dell'avviso con giorno e ora del termine per le offerte.
- data_gara_pagina e data_gara_frase: lo stesso per giorno e ora dell'apertura delle offerte o della gara.
- compenso_euro: SOLO se l'avviso indica in euro l'importo del compenso del delegato (o del liquidatore, o le spese a carico di chi compra per il trasferimento) scrivi quell'importo; altrimenti 0. Non calcolare percentuali, non stimare.
- compenso_cosa: che cosa copre quell'importo, in poche parole («compenso del delegato a carico dell'aggiudicatario»). Vuoto se compenso_euro è 0.
- compenso_pagina e compenso_frase: pagina e copia ESATTA (da 6 a 25 parole) del pezzo dell'avviso con l'importo. Vuoti se compenso_euro è 0.`;

export const SISTEMA_DOSSIER = `Leggi la perizia e l'avviso di vendita di un immobile all'asta giudiziaria in Italia e li spieghi a una persona non esperta che sta pensando di fare un'offerta. Il tuo testo entra in un dossier di poche pagine: deve essere chiaro, concreto e breve.
${REGOLE_COMUNI}
- Non riportare le clausole standard di ogni avviso (vendita nello stato di fatto e di diritto, a corpo e non a misura, assenza di garanzia per vizi, termini di legge per la sanatoria, spese di trasferimento, cancellazione delle formalità) né le regole per partecipare (modalità, cauzione, saldo): quelle stanno in un'altra pagina.
- Non promettere mai quando l'immobile sarà libero.
- Dopo i documenti trovi i FATTI VERIFICATI: importi, date, dati catastali, irregolarità, occupazione e vincoli già controllati sul testo. Gli importi e le date che scrivi devono essere SOLO quelli, identici. Non sommare, non arrotondare, non aggiungere cifre tue.
- Usa le parole «abuso», «abusivo», «abusi» solo se nei FATTI VERIFICATI «parola_abuso» è true: vuol dire che il documento usa proprio quella parola. Se è false, usa le parole del documento che trovi in «parole_del_documento» (per esempio «senza titolo abilitativo») oppure «difformità»: mai «abuso». Impianti non a norma, certificazioni e attestato energetico mancanti NON sono abusi né difformità edilizie: sono lavori o documenti da fare.
- Non contraddire i FATTI VERIFICATI: se dicono che l'irregolarità è regolarizzabile, non scrivere che non lo è.
- Vincoli: scrivi che un vincolo «viene cancellato» o «resta» solo se nei FATTI VERIFICATI il suo «effetto» lo dice. Se l'effetto è «non indicato» scrivi che è da verificare. Una «servitù a favore» è un vantaggio dell'immobile, non un peso: non metterla tra i rischi.
- Un costo con «da_verificare» non è certo: scrivi che va verificato (per esempio «chiedi se passa a te»), non che lo paga chi compra.

Che cosa compilare:
- punti: da 3 a 5 punti, i più importanti per chi compra, dal più grave al meno grave. Non fare un punto sull'occupazione né sul contratto di locazione: li scrive il servizio. Ogni punto riguarda UNA cosa: una difformità edilizia o catastale, opere abusive nelle parti comuni, amianto o altri materiali da rimuovere, agibilità o titolo edilizio mancanti, stato degli impianti, spese condominiali o assenza del condominio, vincoli e servitù che restano, formalità non cancellabili, lavori urgenti. NON fare un punto sull'occupazione: va nei campi «occupazione_…».
  · titolo: al massimo 7 parole, concreto («Tettoie abusive nel cortile comune», «Mancano titolo edilizio e agibilità»).
  · spiegazione: una o due frasi brevi, al massimo 30 parole in tutto: che cosa ha trovato il perito, in parole semplici.
  · comporta: una frase, al massimo 20 parole, che completa «Che cosa comporta:»: il costo, oppure che cosa dovrà fare chi compra. Un importo si scrive SOLO se è tra i FATTI VERIFICATI qui sotto, e identico. Se la cifra non c'è, dillo («senza cifra in perizia»). Se il perito ha già tolto il costo dal valore di stima, dillo.
  · tema: «urbanistica» per difformità della casa, «parti comuni» per ciò che riguarda cortile, tetto, scale e altre parti comuni, «stato» o «impianti», «rischio» per amianto, crolli, materiali pericolosi, «vincoli», «spese», «altro».
  · perizia_pagina e avviso_pagina: la pagina del documento in cui si trova (0 se quel documento non ne parla).
  · frase_documento e frase: la prova del punto. «frase» è una copia ESATTA, parola per parola, di un pezzo del documento (da 8 a 30 parole) che dice ciò che il punto afferma, presa dalla pagina che hai indicato per quel documento. Non riassumere, non correggere, non unire pezzi lontani, niente nomi di persona.
  · gravita: 3 se riguarda un costo, un abuso, un obbligo o un rischio per chi compra; 2 se è un limite importante (agibilità, vincoli, spese); 1 se è un'informazione utile ma non grave (stato, finiture, contesto).
  · costo_o_rischio: true se il punto indica un costo o un rischio per chi compra.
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
- domande: da 4 a 6 domande da fare al custode o al delegato, nate dai documenti di QUESTA asta, ognuna legata a una pagina (per esempio: «Per l'amianto nel sottotetto: qualcuno ha già fatto l'autonotifica alla ASL o chiesto un preventivo?»). Ogni domanda al massimo 20 parole. Niente domande generiche valide per ogni asta, niente domande su chi abita la casa o sulla liberazione (ci sono già). Se i documenti non offrono spunti, lascia l'elenco vuoto. «punto»: il numero (1, 2, 3…) del punto dell'elenco «punti» da cui nasce la domanda, 0 se non nasce da un punto.
- controlli: da 4 a 6 controlli da fare durante la visita, nati dalla perizia di QUESTA casa, ognuno legato a una pagina («Caldaia: si ripara o va sostituita? Dove scarica?»). Formato: il punto da guardare, due punti, la domanda; al massimo 16 parole in tutto. Se la perizia non offre spunti, lascia l'elenco vuoto. «punto»: il numero del punto da cui nasce il controllo, 0 se non nasce da un punto.`;

export const SISTEMA_FATTI = `Leggi la perizia e l'avviso di vendita di un immobile all'asta giudiziaria in Italia ed estrai i FATTI che contano per chi compra, ognuno con la PROVA: il documento, la pagina e la frase esatta da cui viene. Un programma cercherà ogni frase nel testo della pagina indicata: un fatto senza la sua frase viene scartato.
${REGOLE_COMUNI}
- «frase» è sempre una copia ESATTA, parola per parola, di un pezzo del documento (da 6 a 30 parole), presa dalla pagina indicata, e deve CONTENERE il numero, la data o le parole del fatto. Non riassumere, non correggere gli errori del testo, non unire pezzi lontani. Scegli un pezzo senza nomi di persona.
- Gli importi sono numeri in euro senza simboli (3872, 60.59). Un importo assente è 0, salvo dove è scritto diversamente.
- Se un fatto non c'è nei documenti lascialo vuoto (stringa vuota, 0, elenco vuoto, «non indicato»): mai dedurre.

Che cosa compilare:
- costi: TUTTI i costi a carico di chi compra indicati in perizia o nell'avviso, UNO PER VOCE e senza sommarli, anche se il perito li ha già tolti dal valore di stima: pratiche edilizie (sanatoria, DIA, SCIA, CILA, oneri, sanzioni), pratiche catastali (Docfa, variazione), opere di ripristino, rimozione o demolizione, adeguamento o rifacimento degli impianti, certificazioni (attestato energetico, conformità), spese condominiali arretrate a carico di chi compra, altro. Cerca in tutta la perizia, anche nelle tabelle delle detrazioni dal valore di stima.
  · voce: nome breve e preciso, al massimo 8 parole («Pratica edilizia in sanatoria», «Variazione catastale (Docfa)», «Adeguamento degli impianti», «Attestato di prestazione energetica»).
  · tipo: «regolarizzazione edilizia», «pratica catastale», «opere di ripristino o demolizione», «impianti», «certificazioni», «spese condominiali», «altro». Impianti e certificazioni NON sono regolarizzazione edilizia.
  · gia_sottratto_dalla_stima: true se il perito ha già detratto questo importo dal valore di stima.
  · solo_se: vuoto se il costo è dovuto in ogni caso. Se il documento lo lega a una condizione («qualora l'aggiudicatario
    esegua lavori», «in caso di…»), scrivi la condizione in poche parole, per esempio «in caso di lavori». Non inventarla.
  · da_verificare: vuoto se il documento dice che il costo è a carico di chi compra. Se il documento NON dice chi lo paga dopo la vendita (un debito o un finanziamento del debitore verso il condominio, rate residue di lavori già deliberati), scrivi in poche parole che cosa va verificato: «se passa a chi compra». Non decidere tu.
  · NON inserire: prezzo base, offerta minima, cauzione, valore di stima, imposte, compenso del delegato, riduzioni in percentuale, canoni di locazione.
- irregolarita: lo stato edilizio e catastale dell'UNITÀ in vendita (non delle parti comuni) secondo i documenti. «abusi»: il documento usa la parola abuso (abusivo, abusi) oppure dice che un'opera è stata fatta senza titolo, senza alcun titolo abilitativo o in assenza di titolo. «difformita»: parla di difformità (edilizie, urbanistiche o catastali) rispetto ai titoli o alla planimetria, anche se regolarizzabili con una pratica in sanatoria. «conforme»: dichiara la conformità. «non indicato»: non ne parla. Impianti non a norma e certificazioni mancanti non contano.
- irregolarita_cosa: che cosa, in poche parole (al massimo 12). Vuoto se conforme o non indicato.
- regolarizzabile: «si» se il documento dice che è sanabile o regolarizzabile (anche con una pratica in sanatoria o con il ripristino), «no» se dice che non lo è, «in parte», «non indicato».
- irregolarita_documento, irregolarita_pagina, irregolarita_frase: la prova. La frase deve contenere le parole su cui ti basi («regolarizzabili mediante permesso di costruire in sanatoria»).
- parti_comuni_abusi: true solo se il documento parla di opere abusive o senza titolo nelle PARTI COMUNI (cortile, tetto, scale). parti_comuni_cosa (al massimo 8 parole), parti_comuni_pagina, parti_comuni_frase: la prova, dalla perizia.
- occupazione_perizia e occupazione_avviso: che cosa dice CIASCUN documento, separatamente, su chi occupa l'immobile: «libero», «abitato dal debitore» (o dall'esecutato, con o senza famiglia), «abitato senza titolo», «locazione opponibile» (il documento dice che il contratto è opponibile alla procedura, o è registrato prima del pignoramento), «locazione non opponibile», «altro titolo» (comodato, assegnazione della casa coniugale, altro), «non indicato». Con pagina e frase per ciascuno.
- locazione_*: solo se c'è un contratto di locazione. canone_euro: l'importo del canone come è scritto nel documento (0 se assente) e canone_periodo: «anno» se quell'importo è annuo, «mese» se è mensile (il periodo a cui si riferisce l'importo, non la cadenza dei pagamenti: «6.000 euro annui da pagare in rate mensili» è 6000 e «anno»); durata («4+4»), scadenza (data), disdetta_entro (la data entro cui va data la disdetta, se indicata), rinnovo (che cosa succede senza disdetta, in poche parole, se il documento lo dice), con documento, pagina e una frase che contiene canone o scadenza.
- spese_arretrate_euro: le spese condominiali arretrate o insolute indicate; -1 se il documento non le indica; 0 solo se dice che non ce ne sono. Con documento, pagina e frase.
- condominio: «non esiste» se la perizia dice che non c'è o non risulta un condominio (o un amministratore); «esiste» se ne parla come esistente; altrimenti «non indicato». Con pagina e frase della perizia.
- catasto: i dati catastali delle unità in vendita in questo lotto: foglio, particella (o mappale), subalterno, categoria («A/3»), rendita in euro (0 se assente), con documento, pagina e una frase che contiene foglio, particella e subalterno. Copia i numeri esattamente.
- superficie_mq: la superficie commerciale complessiva del lotto indicata in perizia (anche «superficie equivalente», «convenzionale» o «lorda» se è quella usata per la stima; 0 se assente), con pagina e frase della perizia. Cercala anche nelle tabelle delle superfici e in quella della stima.
- superfici: se la perizia indica superfici separate per le parti del lotto (abitazione, box, cantina, area esterna), una voce per parte: cosa (una o due parole: «casa», «box», «cantina»), mq, pagina e frase. Altrimenti elenco vuoto.
- stato_manutenzione: lo stato di manutenzione o di conservazione dell'immobile con le PAROLE della perizia, al massimo 4 parole («medio-basso», «buono», «da ristrutturare», «scarso»). Vuoto se la perizia non lo dice. Con pagina e frase.
- titolo_edilizio: il titolo edilizio con cui è stato costruito l'immobile, come lo indica la perizia, al massimo 8 parole («Licenza edilizia del 1968», «Concessione edilizia n. 12 del 1984», «costruito prima del 1967»). Vuoto se la perizia non lo indica. Con pagina e frase (la frase deve contenere l'anno o il numero).
- valore_stima_euro: il valore finale di stima del lotto indicato dal perito (0 se assente); valore_stima_netto: true se è già al netto di riduzioni e detrazioni; con pagina e frase della perizia.
- stime: SOLO se il perito stima separatamente più beni dello stesso lotto (per esempio appartamento e box) senza scriverne la somma: una voce per bene, con cosa (una o due parole), valore_euro, pagina e frase. In quel caso valore_stima_euro è la somma. Altrimenti elenco vuoto.
- vincoli: vincoli, servitù, diritti di terzi, convenzioni, sequestri, domande giudiziali, formalità: uno per voce.
  · descrizione: al massimo 10 parole. tipo: «ipoteca», «pignoramento», «servitù a carico» (pesa sull'immobile in vendita), «servitù a favore» (è un vantaggio dell'immobile in vendita: il documento dice «a favore del fabbricato», «a favore dell'immobile»), «convenzione» (urbanistica, di lottizzazione, edilizia), «sequestro», «domanda giudiziale», «diritto di terzi», «altro».
  · documento, pagina, frase: dove il documento nomina il vincolo.
  · effetto: che cosa succede con la vendita SECONDO IL DOCUMENTO. «viene cancellato» solo se perizia o avviso dicono che quel vincolo (o quel genere di formalità: ipoteche, pignoramenti) viene cancellato o che l'immobile è venduto libero da esso. «resta» solo se il documento dice che non viene cancellato, che resta a carico di chi compra o che è opponibile a chi compra. Se il documento non lo dice: «non indicato». Non applicare regole generali: conta solo ciò che è scritto.
  · effetto_documento, effetto_pagina, effetto_frase: la frase ESATTA che dice l'effetto (spesso è nell'avviso: «l'immobile viene venduto libero da iscrizioni ipotecarie e da trascrizioni di pignoramenti»). Vuoti se l'effetto è «non indicato».
- compenso_scaglioni: SOLO se l'avviso indica in euro il compenso del delegato (o del liquidatore) a carico di chi compra. Se indica un solo importo: una voce con fino_a_euro 0. Se indica importi diversi secondo il prezzo di aggiudicazione («€ 697,84 per aggiudicazioni sino ad € 100.000,00; € 1.046,76 sino ad € 500.000,00; € 1.395,68 oltre»): una voce per scaglione, con fino_a_euro il prezzo massimo dello scaglione (0 per l'ultimo, senza limite) e importo_euro l'importo. Non calcolare percentuali. Elenco vuoto se l'avviso non indica importi. compenso_pagina e compenso_frase: pagina e copia ESATTA del pezzo dell'avviso con gli importi (anche più lunga di 30 parole, se serve a contenerli tutti).`;

export const SISTEMA_VERIFICA = `Ricontrolli dei dati su documenti di un'asta immobiliare italiana. Ricevi un elenco di voci, ognuna con un «id», una descrizione e il valore da ricontrollare. Per ogni voce cerca nei documenti il punto esatto che la conferma.
- Rispondi con un esito per OGNI voce, con lo stesso «id».
- trovato: true solo se il documento dice proprio quello, con lo stesso numero o la stessa data. Se il documento dice un valore diverso o non ne parla: false.
- Se il valore di una voce è «da cercare», il dato non è stato trovato alla prima lettura: cercalo in tutti i documenti, anche nelle tabelle. trovato: true se il documento lo riporta, e in valore_letto scrivi il dato come è scritto (il numero, oppure al massimo 8 parole del documento). Se il documento non lo riporta: false.
- documento e pagina: dove si trova (se ti viene data la pagina, guarda quella). Con il testo, la pagina è il numero del segno «[[pagina N]]». Con le immagini, usa il numero di pagina che ti viene indicato per ogni voce.
- frase: copia ESATTA, parola per parola, del pezzo del documento (da 6 a 30 parole) che contiene il dato, senza nomi di persona. Vuota se non trovato.
- valore_letto: il numero o la data come li leggi nel documento (per esempio «10.000,00» o «15/04/2027»). Se leggi un valore diverso da quello chiesto, scrivi quello che leggi. Vuoto se non c'è.
- Leggi le cifre con attenzione, una per una: nei documenti scansionati 1 e 7, 3 e 8, 0 e 6 si confondono. Mai dedurre, mai correggere.`;

const dopo = (testo: string, segno: string) => testo.slice(testo.indexOf(segno));

export const SISTEMA_REVISIONE = `Rivedi i FATTI di un immobile all'asta giudiziaria in Italia. Due letture veloci hanno già estratto i fatti dalla perizia e dall'avviso di vendita; un programma le ha confrontate tra loro e con il testo dei documenti, e ha trovato dei DUBBI. Ricevi: le sole pagine dei documenti legate ai dubbi (con quelle vicine), i FATTI DA RIVEDERE, la PARTECIPAZIONE DA RIVEDERE e l'elenco dei DUBBI, ognuno con un «id», il documento e le pagine.
${REGOLE_COMUNI}

Che cosa fare:
- Guarda ogni dubbio sulla sua pagina e decidi. Poi restituisci in «fatti» TUTTI i fatti, completi e corretti, nello stesso formato in cui li ricevi.
- Un fatto che nessun dubbio riguarda, o che sta in una pagina che non vedi, resta IDENTICO: stessi valori, stesso documento, stessa pagina, stessa frase. Non toglierlo, non riscriverlo, non accorciarlo.
- Dubbio «una lettura dice X, l'altra Y»: decide il documento. Scrivi il valore giusto con la pagina e la frase esatta che lo prova. Se la pagina non lo dice, scegli il valore più prudente («non indicato», 0, stringa vuota).
- Dubbio «lo riporta una sola lettura»: tieni il fatto solo se la pagina lo conferma (correggilo se serve); altrimenti toglilo.
- Costi: mai due volte la stessa spesa. Se una lettura riporta un totale e l'altra le voci che lo compongono (per esempio 2.500 € e, insieme, 1.500 € e 1.000 €), tieni le voci singole e togli il totale; se il documento scrive solo il totale, tieni solo quello.
- Dubbio «la frase di prova non si trova»: il dato c'è già nei fatti, ma la sua frase non coincide con il testo della pagina. Cerca il dato nella pagina e riscrivi pagina e frase ESATTA (una copia, parola per parola); il valore resta quello, salvo che la pagina ne dica un altro. Se il documento non lo dice, togli il dato.
- Dubbio «importi, date o parole non presenti nei fatti»: guarda se in quella pagina c'è qualcosa che ai fatti MANCA: un costo a carico di chi compra (anche se il perito lo ha già tolto dal valore di stima), un abuso o una difformità, un vincolo o una servitù, un dato su chi occupa l'immobile o sul contratto di locazione (canone, scadenza, disdetta, opponibilità), spese condominiali arretrate. Se c'è, AGGIUNGILO nel campo giusto, con pagina e frase. Se è già nei fatti (anche come somma di più voci), oppure non riguarda chi compra (valori di stima e loro calcoli, importi di ipoteche, mutui e crediti, prezzi, cauzioni, clausole uguali in ogni avviso), non aggiungere nulla.
- Ogni fatto che aggiungi o correggi ha la frase ESATTA presa da una pagina che vedi, e la pagina è quella. Mai dedurre.
- «dubbi»: un esito per OGNI dubbio, con lo stesso «id»: «confermato» (il fatto era giusto), «corretto», «aggiunto», «tolto», «nulla da aggiungere». «nota»: al massimo 12 parole, senza nomi di persona.
- «partecipazione»: SOLO i campi della partecipazione da correggere secondo i dubbi con id che comincia per «p»: il nome del campo e il valore nuovo (per i campi che finiscono con «_pagina» il numero della pagina). Elenco vuoto se non c'è nulla da correggere.

Le regole dei campi di «fatti»:
${dopo(SISTEMA_FATTI, "Che cosa compilare:")}`;
const REGOLE_PARTECIPAZIONE_REVISIONE = `\n\nLe regole dei campi della «partecipazione»:\n${dopo(SISTEMA_PARTECIPAZIONE, "Che cosa compilare:")}`;

export type TipoLetturaDossier = "partecipazione" | "fatti" | "fatti_1" | "fatti_2" | "dossier" | "ricontrolla" | "immagine" | "revisione";

const SOLO_META = "\n\nIn questa lettura compila SOLO i campi chiesti dallo schema della risposta: gli altri li compila un'altra lettura.";

/** I modelli ammessi per le letture del Dossier (il servizio può chiederne uno più potente di quello della Scheda). */
export const MODELLI_DOSSIER = [MODELLO_PERIZIE, "claude-sonnet-5-6", "claude-opus-5-6"] as const;

/** Uguale per tutte le letture: le istruzioni di ogni lettura stanno dopo i documenti. */
export const SISTEMA_BASE = "Sei un lettore attento e prudente di perizie e avvisi di vendita di aste immobiliari italiane. Riporti solo ciò che i documenti dicono, con precisione, e segui le istruzioni che trovi dopo i documenti.";

export interface DocumentoDossier {
  ruolo: "perizia" | "avviso";
  nome: string;
  /** Testo con il segno «[[pagina N]]» all'inizio di ogni pagina. */
  testo: string;
  /** Per i documenti scansionati: il PDF intero in base64. L'AI legge l'immagine delle pagine invece del testo ricavato
   *  dal riconoscimento ottico, che sbaglia i numeri. La pagina N è la N-esima pagina del PDF. */
  pdfBase64?: string;
  /** Lettura economica: se presente, del documento arrivano SOLO queste pagine (numeri del documento originale, in ordine). */
  pagine?: number[];
}

export interface DubbioDossier {
  id: string;
  testo: string;
  documento: "perizia" | "avviso";
  pagine: number[];
}

export interface VoceDaVerificare {
  id: string;
  descrizione: string;
  valore: string;
  documento?: "perizia" | "avviso";
  pagina?: number;
}

export interface PagineDossier {
  ruolo: "perizia" | "avviso";
  /** Un PDF con le sole pagine da guardare, in base64. */
  pdfBase64: string;
  /** I numeri di pagina, nel documento originale, delle pagine del PDF, nell'ordine. */
  pagine: number[];
}

export interface RichiestaDossier {
  tipo: TipoLetturaDossier;
  modello?: string;
  /** I fatti già verificati, per la lettura «dossier» (testo JSON). */
  fatti?: string;
  /** Le voci da ricontrollare, per «ricontrolla» e «immagine». */
  voci?: VoceDaVerificare[];
  /** Le pagine dei documenti scansionati, per «immagine». */
  immagini?: PagineDossier[];
  /** Per la «revisione»: i fatti e la partecipazione da rivedere (testo JSON) e i dubbi. */
  daRivedere?: string;
  dubbi?: DubbioDossier[];
  /** true: non si legge nulla, si contano solo i token in ingresso della richiesta (gratis). Serve alla lettura economica
   *  per sapere se una scansione mandata come immagine resta sotto la soglia del prezzo normale. */
  soloConta?: boolean;
  annuncio: { id: string; lotto?: string | null; comune?: string | null; indirizzo?: string | null; prezzoBase?: number | null };
  documenti: DocumentoDossier[];
}

export interface RispostaDossier {
  ok: boolean;
  tipo?: TipoLetturaDossier;
  lettura?: LetturaPartecipazione | LetturaDossier | LetturaFatti | Partial<LetturaFatti> | LetturaVerifiche | LetturaRevisione | null;
  versione?: number;
  modello?: string;
  stop?: string | null;
  tokenIngresso?: number;
  tokenUscita?: number;
  tokenMemoriaLetti?: number;
  tokenMemoriaScritti?: number;
  /** true se tokenIngresso è solo un conteggio (soloConta): nessuna lettura fatta, nessun costo. */
  contati?: boolean;
  errore?: string;
}

const ISTRUZIONI: Record<TipoLetturaDossier, string> = {
  partecipazione: SISTEMA_PARTECIPAZIONE,
  fatti: SISTEMA_FATTI,
  fatti_1: SISTEMA_FATTI + SOLO_META,
  fatti_2: SISTEMA_FATTI + SOLO_META,
  dossier: SISTEMA_DOSSIER,
  ricontrolla: SISTEMA_VERIFICA,
  immagine: SISTEMA_VERIFICA,
  revisione: SISTEMA_REVISIONE,
};

function schemaDi(tipo: TipoLetturaDossier) {
  if (tipo === "partecipazione") return LetturaPartecipazione;
  if (tipo === "fatti") return LetturaFatti;
  if (tipo === "fatti_1") return LetturaFatti1;
  if (tipo === "fatti_2") return LetturaFatti2;
  if (tipo === "dossier") return LetturaDossier;
  if (tipo === "revisione") return LetturaRevisione;
  return LetturaVerifiche;
}

/** Messaggio per l'AI: prima i documenti (solo l'avviso per la «partecipazione»; le pagine del PDF per «immagine»), poi
 *  le istruzioni della lettura e i dati dell'annuncio. I documenti stanno davanti e sono uguali per tutte le letture. */
export function contenutoDossier(r: RichiestaDossier): Anthropic.ContentBlockParam[] {
  const blocchi: Anthropic.ContentBlockParam[] = [];
  if (r.tipo === "immagine") {
    for (const p of r.immagini ?? []) {
      blocchi.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: p.pdfBase64 } });
      blocchi.push({
        type: "text",
        text: `Il PDF qui sopra contiene, nell'ordine, le pagine ${p.pagine.join(", ")} del documento «${p.ruolo}» (${p.ruolo === "avviso" ? "avviso di vendita" : "perizia"}). Guarda l'IMMAGINE delle pagine, non un testo ricavato.`,
      });
    }
  } else {
    const documenti = r.tipo === "partecipazione" ? r.documenti.filter((d) => d.ruolo === "avviso") : r.documenti;
    documenti.forEach((d, i) => {
      // Niente memoria dei documenti: ogni lettura ha un suo schema di risposta e la memoria scritta da una lettura non viene
      // riletta dalla successiva (misurato il 29/12/2026: sempre scritta, mai letta). Chiederla costerebbe il 25% in più.
      const memoria = {};
      void i;
      const nome = `=== ${d.ruolo === "avviso" ? "Avviso di vendita" : "Perizia"}: ${d.nome} ===`;
      // Lettura economica: del documento arrivano solo alcune pagine. I numeri di pagina restano quelli del documento intero.
      const parziale = d.pagine?.length
        ? `\nDi questo documento ricevi SOLO le pagine ${d.pagine.join(", ")}: le altre non ti servono. Non dire che un'informazione manca nel documento solo perché non è in queste pagine.`
        : "";
      if (d.pdfBase64) {
        const quale = d.pagine?.length
          ? `Il PDF contiene, nell'ordine, le pagine ${d.pagine.join(", ")} del documento: la prima pagina del PDF è la pagina ${d.pagine[0]}, e così via. Quando indichi una pagina usa questi numeri.`
          : "Per questo documento la pagina N è la N-esima pagina del PDF.";
        blocchi.push({ type: "text", text: `${nome}\nDocumento scansionato, allegato qui sotto come PDF: leggi l'IMMAGINE delle pagine. ${quale}${parziale}` });
        blocchi.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: d.pdfBase64 }, ...memoria });
      } else {
        blocchi.push({ type: "text", text: `${nome}${parziale}\n${d.testo}`, ...memoria });
      }
    });
  }
  if (blocchi.length === 0) return blocchi;
  const a = r.annuncio;
  const voci = r.voci?.length
    ? "\n\nVOCI DA RICONTROLLARE:\n" + r.voci.map((v) => `- id ${v.id}: ${v.descrizione} — valore: ${v.valore}` +
        (v.documento ? ` — documento: ${v.documento}` : "") + (v.pagina ? ` — pagina ${v.pagina}` : "")).join("\n")
    : "";
  blocchi.push({
    type: "text",
    text:
      ISTRUZIONI[r.tipo] +
      (r.tipo === "revisione" && (r.dubbi ?? []).some((d) => d.id.startsWith("p")) ? REGOLE_PARTECIPAZIONE_REVISIONE : "") +
      `\n\nAnnuncio ${a.id}` +
      (a.lotto ? ` — lotto ${a.lotto}` : "") +
      (a.prezzoBase != null ? ` — prezzo base € ${a.prezzoBase}` : "") +
      `\nComune: ${a.comune ?? "?"} — indirizzo: ${a.indirizzo ?? "?"}` +
      (r.tipo === "dossier" && r.fatti ? `\n\nFATTI VERIFICATI:\n${r.fatti}` : "") +
      (r.tipo === "revisione" ? `\n\nFATTI E PARTECIPAZIONE DA RIVEDERE:\n${r.daRivedere ?? ""}\n\nDUBBI:\n` +
        (r.dubbi ?? []).map((d) => `- id ${d.id} — ${d.documento}, pagine ${d.pagine.join(", ") || "?"}: ${d.testo}`).join("\n") : "") +
      voci +
      (r.tipo === "partecipazione"
        ? "\n\nCompila i campi su come si partecipa a questa asta."
        : r.tipo === "fatti" || r.tipo === "fatti_1" || r.tipo === "fatti_2"
          ? "\n\nCompila i fatti del lotto di questo annuncio, ognuno con la sua prova."
          : r.tipo === "dossier"
            ? "\n\nCompila i campi del dossier per il lotto di questo annuncio."
            : r.tipo === "revisione"
              ? "\n\nRivedi i dubbi e restituisci i fatti completi, le correzioni alla partecipazione e l'esito di ogni dubbio."
              : "\n\nRispondi con un esito per ogni voce."),
  });
  return blocchi;
}

/** Una lettura del Dossier. Senza documenti adatti non chiama l'AI. */
export async function leggiDossier(client: Anthropic, r: RichiestaDossier): Promise<RispostaDossier> {
  if (!(r.tipo in ISTRUZIONI)) return { ok: false, errore: "tipo di lettura sconosciuto" };
  const modello = r.modello ?? MODELLO_PERIZIE;
  if (!(MODELLI_DOSSIER as readonly string[]).includes(modello)) return { ok: false, tipo: r.tipo, errore: "modello non ammesso" };
  if ((r.tipo === "ricontrolla" || r.tipo === "immagine") && !r.voci?.length) return { ok: false, tipo: r.tipo, errore: "nessuna voce da ricontrollare" };
  if (r.tipo === "revisione" && (!r.daRivedere || !r.dubbi?.length)) return { ok: false, tipo: r.tipo, errore: "nessun dubbio da rivedere" };
  const contenuto = contenutoDossier(r);
  if (contenuto.length < 2) return { ok: false, tipo: r.tipo, errore: "nessun documento da leggere" };
  if (r.soloConta) {
    const conto = await client.messages.countTokens({ model: modello, system: SISTEMA_BASE, messages: [{ role: "user", content: contenuto }] });
    return { ok: true, tipo: r.tipo, modello, contati: true, tokenIngresso: conto.input_tokens, tokenUscita: 0 };
  }
  const risposta = await client.messages.parse(
    {
      model: modello,
      // il ragionamento del modello conta nei token in uscita: con 8.000 la risposta arrivava troncata (Lecco, 28/12/2026)
      max_tokens: 30000,
      system: SISTEMA_BASE,
      messages: [{ role: "user", content: contenuto }],
      output_config: { format: zodOutputFormat(schemaDi(r.tipo)) },
    },
    { timeout: 15 * 60 * 1000 },
  );
  const lettura = risposta.stop_reason === "end_turn" ? (risposta.parsed_output ?? null) : null;
  return {
    ok: lettura != null,
    tipo: r.tipo,
    lettura,
    versione: VERSIONE_LETTURA_DOSSIER,
    modello,
    stop: risposta.stop_reason,
    tokenIngresso: risposta.usage.input_tokens,
    tokenUscita: risposta.usage.output_tokens,
    tokenMemoriaLetti: risposta.usage.cache_read_input_tokens ?? 0,
    tokenMemoriaScritti: risposta.usage.cache_creation_input_tokens ?? 0,
    ...(lettura == null ? { errore: `lettura non completata (${risposta.stop_reason})` } : {}),
  };
}
