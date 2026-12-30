/**
 * Dati pubblici di un'asta: ciò che finisce in sito/dati/indice.json e in sito/dati/aste/{id}.json, e da lì su Aruba.
 *
 * REGOLA OBBLIGATORIA (Daniele, 21/12/2026): i valori veri di occupazione e conformità e i punti di attenzione stanno
 * solo nella Scheda Analisi. Nei file pubblici non entrano mai:
 *   - niente campi `occ` (libero/occupato) e `ab` (difformità sì/no);
 *   - la NOSTRA descrizione (`descrAi`) esce senza le frasi che parlano di occupazione o di difformità; quella ufficiale
 *     del PVP (`descr`) non si tocca;
 *   - dei punti di attenzione esce solo quanti sono (`npa`, da 1 a 3) e solo se ce n'è almeno uno. Con 0 punti e con la
 *     perizia non letta il campo manca: da questo campo i due casi non si distinguono.
 * `verificaPubblico` è il controllo che ferma l'esportazione se un file li contiene (test/sito-valori-veri.test.ts).
 */
import type { FotoAsta } from "./foto.js";
import { problemiGravi } from "./problemi-gravi.js";
import { ammessaAiRibassi } from "./ribassi.js";
import { bandiera, cittaTribunale, modalita, nomeTipologia, parole, senzaNomi } from "./dati.js";

/** Una riga dell'interrogazione di esporta.ts: l'asta con la lettura della perizia (solo se riuscita). */
export interface Riga {
  /** c'è una planimetria già ripulita dai dati personali, usabile nella Scheda Analisi. Solo sì/no: mai il file. */
  planimetria_pronta?: boolean | null;
  /** in archivio ci sono avvisi precedenti dello stesso lotto con un prezzo base più alto (vedi storia.ts). Solo sì/no. */
  storia_ribassi?: boolean | null;
  /** i testi della perizia in cui si cercano i problemi gravi (vedi problemi-gravi.ts). NON escono mai nei file pubblici. */
  testi_perizia?: unknown;
  // Per la classifica dei maggiori ribassi (vedi ribassi.ts): servono solo a decidere, non escono nei file pubblici.
  /** lotti della stessa procedura in vendita adesso, questo compreso */
  lotti_in_vendita?: number | null;
  /** esito del controllo «la perizia parla di questo lotto» */
  esito_lotto?: string | null;
  /** valore di mercato indicato dalla perizia */
  valore_mercato?: string | null;
  id_annuncio: string;
  categoria: string;
  tipologie_pvp: string[];
  comune: string | null;
  sigla_provincia: string | null;
  provincia: string | null;
  regione: string | null;
  regione_stimata: string | null;
  tribunale: string | null;
  procedura: string | null;
  anno_procedura: number | null;
  numero_lotto: string | null;
  indirizzo: string | null;
  descrizione: string | null;
  prezzo_base: string | null;
  offerta_minima: string | null;
  rialzo_minimo: string | null;
  tipo_vendita: string | null;
  modalita_vendita: string | null;
  vendita: string; // ora italiana, "YYYY-MM-DDTHH:MI"
  termine: string | null;
  scaduta: boolean; // termine delle offerte passato: non si può più partecipare
  termine_da_verificare: boolean; // termine del PVP non credibile: non si pubblica, la scheda rimanda al PVP
  data_pubblicazione: Date | null;
  ultimo_controllo: Date | null;
  link_pvp: string;
  lat: number | null;
  lon: number | null;
  /** occupazione dichiarata nell'annuncio del PVP: serve solo a contare i punti di attenzione, non esce mai */
  occupazione_pvp: string | null;
  // perizia letta con l'AI
  esito: string | null;
  tipologia_ai: string | null;
  camere: number | null;
  bagni: number | null;
  locali: number | null;
  vani_catastali: string | null;
  mq: number | null;
  mq_tipo: string | null;
  piano: string | null;
  ascensore: boolean | null;
  stato_occupazione: string | null;
  abusi: boolean | null;
  costo_regolarizzazione: string | null;
  spese_condominiali_insolute: string | null;
  pertinenze: string[] | null;
  perizia_letta_il: Date | null;
  stato_manutenzione: string | null;
  anno_costruzione: number | null;
  classe_energetica: string | null;
  unita: number | null;
  valore_stima: string | null;
  riscaldamento: string | null;
  piani_edificio: number | null;
  descrizione_ai: string | null;
  perizia_esterna: boolean | null;
  ha_perizia: boolean;
  foto_esterne: boolean;
  /** foto PVP in ordine: originale, stato del controllo, copia corretta (correzione automatica, #144) */
  foto: FotoAsta[] | null;
}

export const num = (x: string | null) => (x == null ? null : Number(x));
const maiuscola = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const isoData = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Parole che dicono occupazione o conformità. Larga apposta: meglio togliere una frase innocua («libero su tre lati»)
 * che lasciarne una che rivela il dato.
 */
export const RISERVATO =
  /(?<![a-zà-ù])(?:liber[oaie](?![a-zà-ù])|liberat|occupa[tnz]|inoccupat|locat[oaie](?![a-zà-ù])|locazion|locatari|sfitt|affitt|inquilin|conduttor|conduzion|comodat|detenut|detenzion|detien|abitat[oaie] d|nella disponibilit|in uso a|titolo opponibil|opponibil|senza titolo|sine titulo|ordine di liberazione|rilasci|sgomber|difform|abus|sanator|sanabil|sanat[oaie](?![a-zà-ù])|insanabil|condon|irregolar|regolarizz|regolarit|conformit|conform[ei](?![a-zà-ù])|non autorizzat|in assenza di (?:titolo|permesso|autorizzazion|concession)|privo di (?:titolo|permesso|autorizzazion|concession)|demoli|in pristino|ripristin)/i;

/** Fine di una frase della nostra descrizione: punto (o ; ! ?), spazio e una maiuscola. «n. 5» e «mq. 80» non spezzano. */
const FRASI = /(?<=[.!?;])\s+(?=[A-ZÀ-Ý«"'(])/;

/** La nostra descrizione senza le frasi che parlano di occupazione o di conformità. null se non resta niente. */
export function senzaOccupazioneEConformita(testo: string | null | undefined): string | null {
  if (!testo) return null;
  const tenute = testo.split(FRASI).filter((f) => f.trim() && !RISERVATO.test(f));
  return tenute.join(" ").replace(/\s{2,}/g, " ").trim() || null;
}

/** Un testo breve preso dalla perizia (piano, stato di manutenzione…): se nomina occupazione o conformità non esce. */
const pulito = (t: string | null | undefined): string | null => (t && !RISERVATO.test(t) ? t : null);

export interface Contesto {
  /** foto ONLINE dell'asta (vedi fotoDichiarate) */
  nFoto: number;
  oggi: Date;
}

/**
 * Aste con una planimetria utilizzabile nella Scheda Analisi (Daniele, 21/12/2026): dal database arriva solo il numero
 * dell'asta, mai un file, un percorso o la provenienza. La tabella `planimetrie_pronte` la scrive il Mac mini: una riga
 * vuol dire «sì», nessuna riga «no». Se la tabella manca o la lettura fallisce l'insieme è vuoto: la voce «Planimetria»
 * resta spenta e il giro del sito non si ferma.
 */
export async function planimetriePronte(q: (sql: string) => Promise<{ id_annuncio: unknown }[]>): Promise<Set<string>> {
  try {
    const righe = await q("select id_annuncio from planimetrie_pronte");
    return new Set(righe.map((r) => String(r.id_annuncio)).filter((id) => /^[1-9][0-9]*$/.test(id)));
  } catch (err) {
    console.warn(`   ⚠️  planimetrie pronte non lette (${err instanceof Error ? err.message : err}): voce «Planimetria» spenta per questo giro`);
    return new Set();
  }
}

/** La tipologia come esce nei file pubblici: quella letta in perizia (ripulita) se c'è, altrimenti quella del PVP. */
export function tipologiaPubblica(r: Pick<Riga, "esito" | "tipologia_ai" | "tipologie_pvp" | "categoria">): string {
  const tipologiaAi = r.esito === "ok" ? pulito(r.tipologia_ai) : null;
  return tipologiaAi ? maiuscola(tipologiaAi) : nomeTipologia(r.tipologie_pvp, r.categoria);
}

/** La riga dell'indice (card, ricerca, maggiori ribassi) e la scheda completa di un'asta, come vanno nei file pubblici. */
export function datiPubblici(r: Riga, c: Contesto) {
  const letta = r.esito === "ok";
  // problema grave in perizia (abuso non sanabile, condono respinto, demolizione, ripristino): esce solo la descrizione
  // ufficiale del PVP, senza la nostra e senza dire perché (Daniele, 21/12/2026). Nessun campo lo segnala.
  const grave = letta && problemiGravi(r.testi_perizia).length > 0;
  const breve = {
    id: Number(r.id_annuncio),
    tip: tipologiaPubblica(r),
    cat: r.categoria,
    com: r.comune ?? null,
    pr: r.sigla_provincia,
    prov: r.provincia,
    reg: r.regione,
    trib: cittaTribunale(r.tribunale),
    ind: r.indirizzo,
    term: r.termine,
    rge: r.procedura ? `${r.procedura}${r.anno_procedura ? "/" + r.anno_procedura : ""}` : null,
    lotto: r.numero_lotto,
    off: num(r.offerta_minima),
    base: num(r.prezzo_base),
    data: r.vendita,
    foto: c.nFoto,
    mq: r.mq,
    cam: r.camere,
    bagni: r.bagni,
    kw: parole(r.descrizione, (r.pertinenze ?? []).join(" ")),
    stima: num(r.valore_stima),
    // ammessa alla classifica dei maggiori ribassi: solo «sì» (true); assente negli altri casi, senza dire perché
    rib: ammessaAiRibassi({
      valoreStima: num(r.valore_stima), offertaMinima: num(r.offerta_minima), prezzoBase: num(r.prezzo_base),
      descrizione: r.descrizione, numeroLotto: r.numero_lotto, lottiInVendita: r.lotti_in_vendita ?? 1,
      esitoLotto: r.esito_lotto ?? null, valoreMercato: num(r.valore_mercato ?? null), categoria: r.categoria, mq: r.mq,
    }) ? true : undefined,
    fl: bandiera({ dataVendita: new Date(r.vendita), pubblicata: r.data_pubblicazione, oggi: c.oggi }),
    pub: r.data_pubblicazione ? isoData(r.data_pubblicazione) : null,
  };
  const scheda = {
    ...breve,
    descr: senzaNomi(r.descrizione?.trim()), // descrizione ufficiale del PVP: via solo nomi e recapiti (10/12), il resto non si tocca
    rialzo: num(r.rialzo_minimo),
    mod: modalita(r.modalita_vendita),
    tipoVendita: r.tipo_vendita,
    termine: r.termine,
    ...(r.termine_da_verificare ? { termVer: true } : {}), // «Termine da verificare sul Portale delle Vendite Pubbliche»
    vani: r.vani_catastali != null ? Number(r.vani_catastali) : null,
    loc: r.locali,
    mqTipo: pulito(r.mq_tipo),
    piano: pulito(r.piano),
    asc: r.ascensore,
    pert: (r.pertinenze ?? []).filter((p) => !RISERVATO.test(p)),
    stato: pulito(r.stato_manutenzione),
    anno: r.anno_costruzione,
    ape: r.classe_energetica,
    unita: r.unita,
    risc: pulito(r.riscaldamento),
    pianiEd: r.piani_edificio,
    // la NOSTRA descrizione: senza nomi e senza le frasi su occupazione e conformità
    descrAi: grave ? null : senzaOccupazioneEConformita(senzaNomi(r.descrizione_ai)),
    perizia: letta ? (r.perizia_letta_il ? isoData(r.perizia_letta_il) : null) : null,
    // perizia presa da un sito di pubblicità: come prima del 19/12, così la frase della scheda resta vera; le citazioni
    // di provenienza si tolgono con la PR dedicata (Daniele 19/12 22:30, punto 2)
    perEst: r.esito === "ok" && !!r.perizia_esterna,
    noPer: !r.ha_perizia, // nessuna perizia pubblicata (né sul PVP né sui siti che usiamo)
    // planimetria: solo «c'è» (true) per la voce con il lucchetto; assente negli altri casi. Mai nome, indirizzo o file.
    plan: r.planimetria_pronta === true ? true : undefined,
    // storia dei ribassi: solo «c'è» (true), per la voce con il lucchetto. Gli avvisi di vendita sono pubblici.
    storia: r.storia_ribassi === true ? true : undefined,
    geo: r.lat != null && r.lon != null ? [r.lat, r.lon] : null,
    agg: r.ultimo_controllo ? r.ultimo_controllo.toISOString() : null,
  };
  // il link all'asta sul Portale sta solo nella Scheda Analisi (Daniele, 28/12/2026): via da ogni testo dei due file
  return { breve: senzaLinkPvpOvunque(breve), scheda: senzaLinkPvpOvunque(scheda) };
}

/** Campi che non devono esistere in nessun file pubblico, a nessun livello. */
export const CAMPI_VIETATI = ["occ", "ab", "stato_occupazione", "abusi", "occupazione", "occupazione_pvp", "conformita", "difformita",
  "costo_regolarizzazione", "spese_condominiali_insolute", "punti", "planimetria", "planimetrie",
  // Daniele, 21/12/2026: i punti di attenzione sono solo a pagamento, numero compreso; nessun segnale di problema grave
  "npa", "punti_attenzione", "grave", "gravi", "problema", "problemi", "problema_grave", "problemi_gravi", "testi_perizia",
  "abusi_nota", "sintesi",
  // Daniele, 28/12/2026: il link all'asta sul Portale delle Vendite Pubbliche sta solo nella Scheda Analisi a pagamento
  "pvp", "link_pvp", "linkPvp"];
/** Indirizzi del Portale delle Vendite Pubbliche: non devono comparire in nessun file pubblico, nemmeno dentro un testo. */
export const RX_LINK_PVP = /(?:https?:\/\/)?(?:[\w-]+\.)*pvp\.giustizia\.it(?:[/?#](?:[^\s"'<>)]*[^\s"'<>).,;:])?)?/gi;
/** Il testo senza gli indirizzi del Portale (capita che la descrizione ufficiale ne riporti uno). */
export function senzaLinkPvp<T extends string | null | undefined>(testo: T): T {
  // un testo senza indirizzi resta com'è, carattere per carattere
  if (typeof testo !== "string" || !new RegExp(RX_LINK_PVP.source, "i").test(testo)) return testo;
  return testo.replace(RX_LINK_PVP, "").replace(/[ \t]{2,}/g, " ").replace(/ ([.,;:])/g, "$1").trim() as T;
}
/** Lo stesso file, con ogni testo ripulito dagli indirizzi del Portale. */
export function senzaLinkPvpOvunque<T>(o: T): T {
  if (typeof o === "string") return senzaLinkPvp(o) as T;
  if (Array.isArray(o)) return o.map(senzaLinkPvpOvunque) as T;
  if (o && typeof o === "object" && !(o instanceof Date))
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, senzaLinkPvpOvunque(v)])) as T;
  return o;
}
/** L'unico campo di testo che può nominare occupazione e conformità: la descrizione ufficiale del PVP. */
const TESTO_UFFICIALE = new Set(["descr"]);
/** Campi dell'annuncio ufficiale (luoghi, tribunale, lotto): non vengono dalla perizia, non si controllano. */
const DELL_ANNUNCIO = new Set(["com", "pr", "prov", "reg", "trib", "ind", "rge", "lotto", "tipoVendita", "mod", "cat", "kw"]);

/**
 * Controllo sul file pubblico già costruito (indice o scheda): torna l'elenco di ciò che non dovrebbe esserci.
 * Vuoto = va bene. L'esportazione lo chiama per ogni asta e, se trova qualcosa, si ferma prima di scrivere e di caricare.
 */
export function verificaPubblico(file: Record<string, unknown>, r?: Pick<Riga, "esito" | "testi_perizia">): string[] {
  const problemi: string[] = [];
  const visita = (o: unknown, percorso: string) => {
    if (Array.isArray(o)) return o.forEach((x, i) => visita(x, `${percorso}[${i}]`));
    if (o && typeof o === "object") {
      for (const [k, v] of Object.entries(o)) {
        const dove = percorso ? `${percorso}.${k}` : k;
        if (CAMPI_VIETATI.includes(k)) problemi.push(`campo vietato «${dove}»`);
        else if (!TESTO_UFFICIALE.has(k) && !DELL_ANNUNCIO.has(k)) visita(v, dove);
      }
      return;
    }
    if (typeof o === "string" && RISERVATO.test(o)) problemi.push(`«${percorso}» parla di occupazione o conformità`);
  };
  visita(file, "");
  // nessun indirizzo del Portale delle Vendite Pubbliche, in nessun campo (Daniele, 28/12/2026)
  if (new RegExp(RX_LINK_PVP.source, "i").test(JSON.stringify(file))) problemi.push("link al Portale delle Vendite Pubbliche");
  if ("plan" in file && file.plan !== undefined && file.plan !== true) problemi.push("plan può essere solo true o assente");
  if ("storia" in file && file.storia !== undefined && file.storia !== true) problemi.push("storia può essere solo true o assente");
  if ("rib" in file && file.rib !== undefined && file.rib !== true) problemi.push("rib può essere solo true o assente");
  // asta con problema grave: la nostra descrizione non deve uscire (resta solo quella ufficiale del PVP)
  if (r && r.esito === "ok" && file.descrAi && problemiGravi(r.testi_perizia).length > 0)
    problemi.push("asta con problema grave: la nostra descrizione non deve uscire");
  return problemi;
}
