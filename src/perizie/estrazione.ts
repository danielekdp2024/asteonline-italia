/**
 * Lettura di una perizia con l'AI (Claude): compila una scheda fissa con le caratteristiche
 * dell'immobile. Una sola chiamata per asta; la perizia arriva come testo oppure, se è una
 * scansione o ha un testo illeggibile, come PDF (Claude lo legge come immagine).
 *
 * Modello: Claude Haiku 5.5, scelto per costo (prova su 50 aste di Roma, 11/11/2026).
 * Si può cambiare con la variabile MODELLO_PERIZIE.
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod/v4";

export const MODELLO_PERIZIE = process.env.MODELLO_PERIZIE || "claude-haiku-5-5";

/** Versione della scheda: se cambia, le aste lette con una versione precedente si rileggono. */
export const VERSIONE_SCHEDA = 2;

const n = z.number().nullable();
const s = z.string().nullable();

const Unita = z.object({
  tipologia: z.string().describe("appartamento, villa, villino, box, posto auto, cantina, magazzino, negozio, ufficio, terreno, altro"),
  vani_catastali: n.describe("consistenza catastale in vani"),
  camere_da_letto: n,
  bagni: n,
  locali: n.describe("vani abitabili (soggiorno, cucina, camere…), senza bagni e disimpegni"),
  mq: n.describe("superficie commerciale/convenzionale; se manca la lorda, poi la netta"),
  mq_tipo: z.enum(["commerciale", "lorda", "netta", "calpestabile"]).nullable(),
  piano: s.describe('"terra", "seminterrato", "1", "2", … oppure più livelli es. "T-1"'),
  ascensore: z.boolean().nullable(),
});

export const SchedaPerizia = z.object({
  lotto_trovato: z
    .boolean()
    .describe("false se la perizia descrive più lotti e non si riesce a capire quale corrisponde a questo annuncio"),
  nota_lotto: s.describe("come hai riconosciuto il lotto, o perché non ci sei riuscito"),
  unita: z.array(Unita).describe("le unità del lotto di QUESTO annuncio; la prima è l'abitazione principale, se c'è"),
  stato_occupazione: z.enum(["libero", "occupato dal debitore", "locato a terzi", "occupato senza titolo", "altro"]).nullable(),
  stato_occupazione_nota: s,
  abusi: z.boolean().nullable().describe("true se ci sono abusi o difformità edilizie/catastali"),
  abusi_nota: s.describe("breve: cosa, se sanabili"),
  costo_regolarizzazione_euro: n,
  spese_condominiali_insolute_euro: n,
  anno_costruzione: n,
  classe_energetica: s,
  stato_manutenzione: z.enum(["ottimo", "buono", "discreto", "scadente", "da ristrutturare"]).nullable(),
  pertinenze: z.array(z.string()).describe("balcone, terrazzo, giardino, corte, cantina, box, posto auto, soffitta…"),
  valore_stima_euro: n.describe(
    "valore di stima FINALE del lotto indicato dal perito (quello proposto come base d'asta, dopo eventuali abbattimenti); null se non c'è",
  ),
  valore_mercato_euro: n.describe("valore di mercato prima degli abbattimenti, se la perizia lo distingue"),
  riscaldamento: s.describe('breve, es. "autonomo a gas, radiatori", "stufa a pellet", "assente"'),
  piani_edificio: n.describe("numero di piani fuori terra dell'edificio"),
  descrizione: z
    .string()
    .describe(
      "4-6 frasi oggettive per il pubblico: tipo di immobile, posizione e contesto, superficie e locali, stato e dotazioni. Non descrivere chi occupa l'immobile (mai familiari, figli, minori, salute): l'occupazione ha il suo campo. Se un dato manca non citarlo (mai frasi come \"non indicato\"). Niente giudizi di convenienza, niente consigli, niente nomi o dati personali di debitori o occupanti.",
    ),
  sintesi: z.string().describe("2-3 frasi per un acquirente: cos'è, dove, condizioni, punti di attenzione"),
  leggibile: z.boolean().describe("false se la perizia è quasi del tutto illeggibile"),
});
export type SchedaPerizia = z.infer<typeof SchedaPerizia>;

/**
 * Scheda ESTESA (versione 3, decisione di Daniele del 6/12/2026): il cliente riceve i dati già estratti, non rimandi
 * alla perizia. Modello di riferimento: il Report Immobiliare di astalegale. Per ora la usa SOLO il servizio delle
 * schede (da-servizio.ts, campo `schema: "estesa"`): il giro notturno resta sulla versione 2 finché Daniele non decide,
 * perché cambiare VERSIONE_SCHEDA farebbe rileggere a pagamento tutte le aste.
 */
export const VERSIONE_SCHEDA_ESTESA = 5;
// Versione 5 (Daniele, 28/12/2026, dopo la Scheda dell'asta 4652161 di Lecco): avvertenze per chi compra (amianto, opere
// da rimuovere, obblighi dell'aggiudicatario, fabbricato non in condominio) e altri costi a suo carico; l'avviso di vendita
// si legge INSIEME alla perizia, perché riporta precisazioni del perito che nel file della perizia non ci sono.

// Schema volutamente semplice (stringhe, pochi campi annullabili): con oggetti e campi annullabili annidati l'API rifiuta
// lo schema («compiled grammar is too large»). Stringa vuota = dato non riportato.
const DatoCatastale = z.object({
  foglio: z.string(),
  particella: z.string(),
  subalterno: z.string(),
  categoria: z.string().describe('es. "A/2", "C/6"'),
  classe: z.string(),
  consistenza: z.string().describe('con l\'unità, es. "5,5 vani", "18 mq"'),
  rendita: z.string().describe('in euro, es. "312,46"'),
  unita: z.string().describe("a cosa si riferisce (abitazione, box, cantina…)"),
});

export const SchedaPeriziaEstesa = SchedaPerizia.extend({
  composizione: s.describe(
    'vani e locali, piano, pertinenze in una riga, es. "ingresso, soggiorno con angolo cottura, 2 camere, bagno; piano 2°; balcone e cantina"',
  ),
  superficie_commerciale_mq: n.describe("superficie commerciale (o convenzionale/ragguagliata) del lotto"),
  superficie_utile_mq: n.describe("superficie utile netta / calpestabile del lotto"),
  superficie_lorda_mq: n.describe("superficie lorda, se la perizia la distingue dalla commerciale"),
  diritto: s.describe('diritto in vendita, es. "piena proprietà", "nuda proprietà", "usufrutto", "diritto di superficie"'),
  quota: s.describe(
    'quota IN VENDITA, es. "1/1", "1/2". Se si vende l\'intero scrivi solo "1/1", senza le quote dei singoli debitori, comproprietari o coniugi (NO "1/2 ciascuno")',
  ),
  impianti: s.describe("stato e conformità degli impianti (elettrico, idrico, gas, riscaldamento), breve"),
  agibilita: s.describe("agibilità/abitabilità: presente, assente, non rilasciata…, breve"),
  dati_catastali: z.array(DatoCatastale).describe("una riga per ogni unità catastale del lotto"),
  conformita_catastale: z.enum(["conforme", "difforme", "non indicata"]).describe(
    'conforme se il perito dichiara corrispondenza tra stato dei luoghi e planimetria catastale; "non indicata" solo se il documento non ne parla'),
  conformita_catastale_nota: z.string().describe("breve: quali difformità e come si regolarizzano; vuoto se conforme o non indicata"),
  conformita_urbanistica: z.enum(["conforme", "difforme", "non indicata"]).describe(
    'regolarità edilizia/urbanistica: conforme se il perito dichiara lo stato conforme ai titoli o agli elaborati approvati; difforme se segnala opere senza titolo o difformità; "non indicata" solo se il documento non ne parla'),
  conformita_urbanistica_nota: z.string().describe("breve: quali difformità, se sanabili e come; vuoto se conforme o non indicata"),
  costi_regolarizzazione: s.describe(
    'ogni costo di regolarizzazione indicato dal perito come "IMPORTO | MOTIVO", più costi separati da ";". Importo in euro senza simboli (0 se non quantificato); motivo senza importi, al massimo 10 parole. Es. "3400 | regolarizzazione catastale e urbanistica; 1700 | APE e certificazioni degli impianti". Anche se le conformità risultano a posto; null se nessun costo',
  ),
  occupazione_tipo: z.enum([
    "libero",
    "occupato dal debitore",
    "locazione opponibile",
    "locazione non opponibile",
    "comodato",
    "assegnazione casa coniugale",
    "occupato senza titolo",
    "non indicato",
  ]).describe("situazione di occupazione alla data della perizia; locazione opponibile = contratto registrato prima del pignoramento"),
  occupazione_scadenza: s.describe("solo per locazione: scadenza del contratto (gg/mm/aaaa)"),
  titolo_occupazione: s.describe(
    "titolo dell'occupazione: contratto di locazione (opponibile o no, scadenza, canone), comodato, assegnazione della casa coniugale, nessun titolo; e quando è prevista la liberazione",
  ),
  formalita_residue: z
    .array(z.string())
    .describe(
      "formalità, vincoli e oneri che RESTANO a carico dell'acquirente dopo la vendita (servitù, convenzioni, vincoli, domande giudiziali non cancellabili…); NON le ipoteche e i pignoramenti che il giudice cancella",
    ),
  spese_condominiali_annue_euro: n,
  millesimi: s.describe("millesimi di proprietà, se indicati"),
  valore_mercato_euro: n.describe(
    "valore di mercato del lotto PRIMA degli abbattimenti (costi di regolarizzazione, stato d'uso, assenza di garanzia per vizi, oneri); null se il perito indica un solo valore",
  ),
  classe_energetica: s.describe(
    'classe energetica SOLO se risulta da un APE (attestato di prestazione energetica), es. "A4", "G". Se l\'APE manca o non è redigibile scrivi "APE assente" o "APE non redigibile", MAI una classe stimata o presunta dal perito',
  ),
  classe_energetica_stimata: s.describe(
    'solo se l\'APE manca: la classe energetica che il perito stima o presume (es. "stima preliminare: classe G") come sola lettera e numero, es. "G"; null se il perito non ne indica una o se c\'è l\'APE',
  ),
  avvertenze_acquirente: z
    .string()
    .describe(
      'avvertenze e rischi per chi compra che NON stanno già negli altri campi, una frase breve per voce, separate da ";": materiali pericolosi (amianto, eternit, cemento-amianto) anche se solo "probabili"; opere o manufatti senza titolo su parti comuni o sul lotto, se vanno rimossi o non sono regolarizzabili; obblighi che la perizia o l\'avviso pongono a carico dell\'aggiudicatario (bonifiche, rimozioni, pratiche, notifiche all\'ASL, documenti da produrre); fabbricato non costituito in condominio; altri rischi segnalati (statica, fognatura, vincoli). Mantieni il grado di certezza del documento ("molto probabilmente", "da verificare"). Niente importi qui. Stringa vuota se non ce ne sono',
    ),
  altri_costi_acquirente: z
    .string()
    .describe(
      'costi a carico di chi compra DIVERSI dalla regolarizzazione già scritta in costi_regolarizzazione (documenti tecnici e certificazioni, rimozioni, bonifiche, allacci), nello stesso formato "IMPORTO | MOTIVO" separati da ";". Se l\'importo è oltre IVA scrivilo nel motivo, es. "2600 | documenti tecnici per eventuali lavori (oltre IVA)". Stringa vuota se nessuno',
    ),
  dati_aggiornati: s.describe(
    'SOLO un elenco, MAI frasi: per ogni campo della scheda preso da un documento più recente (integrazione, chiarimento, perizia aggiornata) scrivi "NOME DEL CAMPO | gg/mm/aaaa" con la data di quel documento, separati da ";". Es. "valore di stima | 12/03/2026; conformità urbanistica | 12/03/2026; costi di regolarizzazione | 12/03/2026". null se nessun campo è cambiato',
  ),
});
export type SchedaPeriziaEstesa = z.infer<typeof SchedaPeriziaEstesa>;

/**
 * Schema mandato all'API per la scheda estesa: senza stato_occupazione_nota, che qui non serve (l'occupazione sta in
 * occupazione_tipo e titolo_occupazione) e che leggiPerizia rimette a null. Con un campo facoltativo in più l'API
 * rifiuta lo schema («compiled grammar is too large»): il 9/12/2026, dopo la #59, falliva ogni scheda dei clienti.
 * A ogni modifica di SchedaPerizia o SchedaPeriziaEstesa lanciare `npm run prova:schema-estesa`.
 */
export const SchedaPeriziaEstesaApi = SchedaPeriziaEstesa.omit({ stato_occupazione_nota: true, stato_occupazione: true, piani_edificio: true });
// Dalla versione 5 escono dallo schema mandato all'API anche stato_occupazione (doppione di occupazione_tipo, che nella
// scheda estesa è obbligatorio) e piani_edificio (la Scheda non lo usa): senza toglierli, i due campi nuovi delle
// avvertenze e degli altri costi facevano rifiutare lo schema. leggiPerizia li rimette: stato_occupazione ricavato da
// occupazione_tipo, piani_edificio a null.

/** stato_occupazione (scheda versione 2) ricavato da occupazione_tipo (scheda estesa). */
export function statoDaTipo(tipo: string | null | undefined): SchedaPerizia["stato_occupazione"] {
  switch (tipo) {
    case "libero":
    case "occupato dal debitore":
    case "occupato senza titolo":
      return tipo;
    case "locazione opponibile":
    case "locazione non opponibile":
      return "locato a terzi";
    case "comodato":
    case "assegnazione casa coniugale":
      return "altro";
    default:
      return null;
  }
}

/** Rimette nella scheda estesa i campi tolti dallo schema dell'API (vedi SchedaPeriziaEstesaApi). */
export function completaEstesa<T extends Record<string, unknown>>(letta: T): T {
  if (!("occupazione_tipo" in letta)) return letta;
  return {
    stato_occupazione_nota: null,
    stato_occupazione: statoDaTipo(letta.occupazione_tipo as string | null),
    piani_edificio: null,
    ...letta,
  };
}

const SISTEMA_ESTESA = `
Compila TUTTI i campi che il documento riporta: composizione, superfici con il loro tipo, diritto e quota, classe
energetica, stato e impianti, agibilità, ogni unità catastale (foglio, particella, subalterno, categoria, classe,
consistenza, rendita), conformità catastale e urbanistica con i costi di sanatoria, occupazione e titolo, formalità che
restano dopo la vendita, spese condominiali, valore di stima. Cerca in tutto il documento: questi dati stanno spesso nei
paragrafi delle risposte ai quesiti del giudice. null se il documento non li riporta.
SOLO DATI CERTI: scrivi un dato solo se il documento lo afferma in modo chiaro. Se è confuso, contraddittorio (e nessun
documento più recente lo chiarisce), espresso come ipotesi o dubbio dell'esperto ("presumibilmente", "sembrerebbe",
"non è stato possibile verificare") o ricavato da te per deduzione, NON scriverlo: metti null. Meglio un campo vuoto che
un dato incerto.
Costi di regolarizzazione: una riga per OGNI costo indicato dal perito in costi_regolarizzazione ("importo | motivo"),
anche se le conformità risultano conformi (es. costi per aggiornare la planimetria o redigere l'APE). Riportale TUTTE, una
per una: spese tecniche, oneri e sanzioni comunali, diritti di segreteria, pratica catastale, diritti catastali. La somma
delle righe deve dare il totale indicato dal perito, che va in costo_regolarizzazione_euro: se non torna, hai saltato una riga.
RISCHI E AVVERTENZE (eccezione alla regola dei dati certi): un rischio per chi compra si riporta SEMPRE in
avvertenze_acquirente, anche quando il perito lo esprime come probabile o da verificare (es. "tubazione molto
probabilmente rivestita di amianto", "manufatti realizzati probabilmente senza titolo"). Scrivilo con lo stesso grado di
certezza del documento, senza farlo diventare una certezza e senza ometterlo. Questi passaggi stanno spesso nei paragrafi
"Altre informazioni per l'acquirente", "Ulteriori avvertenze", "Note" e nell'avviso di vendita.
AVVISO DI VENDITA: se tra i documenti c'è anche l'avviso di vendita (o l'ordinanza), leggilo insieme alla perizia. Riporta
spesso precisazioni successive del perito ("nella successiva integrazione ha precisato…") e obblighi per l'aggiudicatario
che nella perizia non ci sono: opere non regolarizzabili da rimuovere, bonifiche, documenti da produrre con il loro costo.
Queste cose vanno in avvertenze_acquirente. L'avviso NON è un'integrazione della perizia: non corregge i dati della
perizia e non va MAI citato in dati_aggiornati (lì solo integrazioni, chiarimenti e perizie aggiornate del perito).
Dell'avviso non servono modalità di partecipazione, cauzione, saldo e spese di trasferimento. I valori restano quelli della PERIZIA: valore_stima_euro è il valore finale del perito dopo gli
abbattimenti (anche se è vicino al prezzo base dell'avviso), valore_mercato_euro quello prima. In avvertenze_acquirente non
riportare le clausole uguali in ogni avviso (vendita a corpo e non a misura, nello stato di fatto e di diritto, assenza
di garanzia per vizi, termine di 120 giorni per la domanda di sanatoria, fabbricato anteriore o posteriore al 1967 o al
R.D. 1265/1934, cancellazione delle formalità, spese di trasferimento): solo ciò che riguarda QUESTO immobile.
Parti comuni: se le opere abusive o da rimuovere stanno nelle parti comuni dell'edificio (cortile comune, area
condominiale) e non nell'immobile in vendita, scrivilo in avvertenze_acquirente dicendo nella stessa frase dove sono
("nell'area condominiale", "nelle parti comuni") e chi le deve rimuovere, se il documento lo dice. conformita_urbanistica
e conformita_catastale riguardano SOLO l'immobile in vendita: le opere sulle parti comuni non le cambiano.
Ogni avvertenza è una frase completa, che si capisce da sola; separa le avvertenze con ";" e non usare il punto e
virgola dentro una stessa avvertenza. Non ripetere in avvertenze_acquirente lo stato di occupazione già scritto nei campi
dell'occupazione.
OCCUPAZIONE: è quella dell'ABITAZIONE (l'immobile principale del lotto), come la descrive la perizia. Box, garage,
cantina, posto auto e le altre pertinenze non la cambiano: se la casa è occupata e il box è libero, la casa è occupata.
Se la perizia dice che la casa è abitata dal debitore o occupata senza titolo, occupazione_tipo resta quello ANCHE SE
l'avviso scrive "libero": negli avvisi "libero" vuol dire spesso libero per la procedura, o riguarda un'altra unità. Non
è un contrasto e non è un dato aggiornato. "libero" solo se nella casa non abita nessuno, o se la perizia stessa conclude
che l'immobile è libero.
Se la perizia non indica l'occupazione e l'avviso sì, usa l'avviso; se l'avviso dice solo "occupato" senza dire da chi, o
che è stato emesso l'ordine di liberazione, scrivilo in avvertenze_acquirente. Vanno in avvertenze_acquirente anche: la
vendita soggetta (o che può essere soggetta) a IVA; unità o locali non censiti in catasto; morosità o pendenze verso il
condominio di cui il documento non dà l'importo.
DATO ASSENTE: "N.D.", "n.d.", "non determinato", "non disponibile" scritti nel documento vogliono dire che il dato manca.
Metti null: non è una voce di costo e non è un'avvertenza (es. "Vendita soggetta a IVA: N.D." NON è un'avvertenza
sull'IVA). In altri_costi_acquirente e in costi_regolarizzazione ogni voce ha il suo motivo: mai "n.d." al posto del motivo.
SPESE CONDOMINIALI ARRETRATE: se la perizia dà gli importi, anche approssimati o solo dichiarati, riportali sempre con la
cifra. spese_condominiali_insolute_euro è l'importo che risulta dall'amministratore o dai suoi prospetti (la somma delle
unità del lotto). Un importo solo dichiarato dal debitore, o che la perizia dà in aggiunta, va in avvertenze_acquirente
con la cifra e con chi lo indica (es. "morosità condominiale di circa 250 euro dichiarata dall'esecutato").
SUPERFICI DI BOX, GARAGE, CANTINE E POSTI AUTO: in unita[].mq e nella descrizione scrivi i metri REALI indicati dal perito
(netti o lordi), dicendo quali: "box di 27 mq netti", con mq_tipo "netta" o "lorda". I metri convenzionali o ragguagliati
(i metri reali moltiplicati per un coefficiente) non sono la misura del locale: non scriverli come se lo fossero.
Condominio: se il documento dice che il fabbricato non è costituito in condominio scrivilo in avvertenze_acquirente con
queste parole: "fabbricato non costituito in condominio" (le spese comuni annue, se indicate, vanno comunque in
spese_condominiali_annue_euro).
Più documenti: leggili TUTTI insieme come un'unica pratica, sia quando sono file separati sia quando sono uniti nello
stesso file (es. la perizia seguita, nelle ultime pagine, da un'integrazione con la sua intestazione e la sua data).
Ricava la data di ciascun documento dal testo e ordinali per data. Se un'integrazione, un chiarimento o una perizia
aggiornata corregge o aggiorna un dato, vale il dato del documento più recente: usalo nella scheda e annotalo in
dati_aggiornati. Nei campi di testo della scheda non scrivere la data della perizia né delle integrazioni. I costi, le difformità e i dati superati dall'integrazione
(es. lavori poi eseguiti o regolarizzati) NON vanno riportati.
Classe energetica: se l'APE manca o non è redigibile scrivilo in classe_energetica (es. "APE non redigibile").
Mai nomi, codici fiscali o dati personali di debitori, occupanti, creditori o professionisti.`;

const SISTEMA_AVVISO = `
ATTENZIONE: il documento non è una perizia ma l'AVVISO DI VENDITA (la perizia non è pubblicata). Estrai dall'avviso gli
stessi dati, solo quelli che riporta (spesso: descrizione, dati catastali, diritto e quota, stato di occupazione,
conformità). Il valore di stima di solito non c'è: in quel caso null.`;

const SISTEMA = `Sei un analista di aste immobiliari giudiziarie italiane. Leggi la perizia del tribunale
e compila la scheda del lotto indicato. Regole:
- Usa solo quello che c'è scritto. Se un dato manca o è ambiguo, metti null: non stimare, non inventare.
- La stessa perizia può descrivere più lotti: usa i dati dell'annuncio (numero lotto, prezzo base,
  indirizzo, descrizione) per scegliere il lotto giusto. Se non ci riesci, lotto_trovato = false.
- Se il lotto ha più unità (es. appartamento + box), mettile tutte in "unita", l'abitazione per prima.
- Se una perizia è indicata come "accorciata", mancano delle pagine: se il dato non c'è, metti null.
- Numeri come numeri (es. 85.5, 3200), senza simboli. Il testo può avere errori di riconoscimento.`;

export interface DatiAnnuncio {
  id: number;
  lotto: string | null;
  prezzoBase: number | null;
  comune: string | null;
  indirizzo: string | null;
  descrizione: string | null;
}

/** ruolo "avviso": il file è l'avviso di vendita letto insieme alla perizia (assente = perizia). */
export type Perizia = { nome: string; nota?: string; ruolo?: "perizia" | "avviso" } & (
  | { tipo: "testo"; testo: string }
  | { tipo: "pdf"; pdf: Buffer }
);

export interface EsitoLettura {
  scheda: SchedaPerizia | SchedaPeriziaEstesa | null;
  stop: string | null;
  tokenIngresso: number;
  tokenUscita: number;
}

/** Opzioni della lettura: schema esteso (servizio delle schede) e tipo di documento (perizia o avviso di vendita). */
export interface OpzioniLettura {
  schema?: "base" | "estesa";
  documento?: "perizia" | "avviso";
}

function sistema(o: OpzioniLettura): string {
  return SISTEMA + (o.schema === "estesa" ? SISTEMA_ESTESA : "") + (o.documento === "avviso" ? SISTEMA_AVVISO : "");
}

/** Messaggio per Claude: le perizie (testo o PDF) e i dati dell'annuncio. */
function contenuto(annuncio: DatiAnnuncio, perizie: Perizia[], o: OpzioniLettura = {}): Anthropic.ContentBlockParam[] {
  const intestazione =
    `Annuncio ${annuncio.id}` +
    (annuncio.lotto ? ` — lotto ${annuncio.lotto}` : "") +
    (annuncio.prezzoBase != null ? ` — prezzo base € ${annuncio.prezzoBase}` : "") +
    `\nComune: ${annuncio.comune ?? "?"} — indirizzo: ${annuncio.indirizzo ?? "?"}` +
    `\nDescrizione nell'annuncio: ${annuncio.descrizione ?? "(nessuna)"}`;

  const blocchi: Anthropic.ContentBlockParam[] = [];
  const n = perizie.length;
  perizie.forEach((p, i) => {
    // più file (perizia, integrazioni, chiarimenti, perizia aggiornata): numerati nell'ordine di caricamento
    const nota = (n > 1 ? ` [file ${i + 1} di ${n}, in ordine di caricamento]` : "") + (p.nota ? ` (${p.nota})` : "");
    const avviso = o.documento === "avviso" || p.ruolo === "avviso";
    if (p.tipo === "pdf") {
      blocchi.push({
        type: "document",
        title: (p.ruolo === "avviso" ? "Avviso di vendita: " : "") + p.nome + nota,
        source: { type: "base64", media_type: "application/pdf", data: p.pdf.toString("base64") },
      });
    } else {
      blocchi.push({ type: "text", text: `=== ${avviso ? "Avviso di vendita" : "Perizia"}: ${p.nome}${nota} ===\n${p.testo}` });
    }
  });
  blocchi.push({ type: "text", text: `${intestazione}\n\nCompila la scheda del lotto di questo annuncio.` });
  return blocchi;
}

/** Token in ingresso che costerebbe la lettura (conteggio gratuito, nessuna spesa). */
export async function contaToken(client: Anthropic, annuncio: DatiAnnuncio, perizie: Perizia[]): Promise<number> {
  const r = await client.messages.countTokens({
    model: MODELLO_PERIZIE,
    system: SISTEMA,
    messages: [{ role: "user", content: contenuto(annuncio, perizie) }],
  });
  return r.input_tokens;
}

export async function leggiPerizia(
  client: Anthropic,
  annuncio: DatiAnnuncio,
  perizie: Perizia[],
  o: OpzioniLettura = {},
): Promise<EsitoLettura> {
  const r = await client.messages.parse({
    model: MODELLO_PERIZIE,
    max_tokens: 16000,
    system: sistema(o),
    messages: [{ role: "user", content: contenuto(annuncio, perizie, o) }],
    output_config: { format: zodOutputFormat(o.schema === "estesa" ? SchedaPeriziaEstesaApi : SchedaPerizia) },
  });
  const letta = r.stop_reason === "end_turn" ? (r.parsed_output ?? null) : null;
  return {
    scheda: letta ? (completaEstesa(letta as Record<string, unknown>) as unknown as SchedaPerizia | SchedaPeriziaEstesa) : null,
    stop: r.stop_reason,
    tokenIngresso: r.usage.input_tokens,
    tokenUscita: r.usage.output_tokens,
  };
}

/** Unità principale: la prima abitazione, altrimenti la prima unità. */
export function unitaPrincipale(s: SchedaPerizia) {
  const abitazione = /appart|vill|casa|abitaz|attico|mansard|loft/i;
  return s.unita.find((u) => abitazione.test(u.tipologia)) ?? s.unita[0] ?? null;
}
