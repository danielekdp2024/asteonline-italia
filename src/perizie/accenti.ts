/**
 * Accenti nei testi scritti dall'AI (Daniele, 28/12/2026: Scheda Analisi dell'asta 4652161 con «difformita», «unita»,
 * «agibilita», «e regolarizzabile»).
 *
 * Causa: in circa una lettura su otto il modello scrive tutto il testo senza lettere accentate, anche quando la perizia
 * le ha (nelle letture salvate: «difformita» 1.091 volte contro «difformità» 10.284; in 419 casi con l'apostrofo,
 * «difformita'»). Non dipende dal PDF né dall'estrazione del testo: succede uguale leggendo il testo o le pagine.
 *
 * Qui si rimettono gli accenti SOLO dove non ci sono dubbi:
 *   · parole che senza accento non esistono («difformita», «piu», «perche», «puo»): sempre;
 *   · parole che senza accento sono un'altra parola («unita», «necessita», «meta», «vetusta»): solo se il contesto dice
 *     che è il nome («l'unita immobiliare», «la necessita di»), oppure se c'è l'apostrofo al posto dell'accento («unita'»);
 *   · «e» al posto di «è»: solo «e'», «non e», «c'e» e pochi costrutti sicuri («l'immobile e composto», «che e stato»).
 *     Una «e» semplice resta com'è: nella maggior parte dei casi è la congiunzione.
 * Il resto lo deve fare il modello: la regola è scritta anche nelle istruzioni della lettura (estrazione.ts).
 */

/** Finiscono in «-ità» e senza accento non sono un'altra parola (dalle letture salvate, più le più comuni nelle perizie). */
const IN_ITA = `difformita conformita agibilita inagibilita abitabilita proprieta comproprieta localita umidita disponibilita
  indisponibilita attivita societa qualita quantita regolarita irregolarita viabilita prossimita sanabilita criticita
  accessibilita citta legittimita illegittimita densita formalita possibilita impossibilita disabilita idoneita inidoneita
  edificabilita inedificabilita compatibilita incompatibilita morosita panoramicita entita opponibilita inopponibilita
  funzionalita indennita liberta titolarita cotitolarita commerciabilita incommerciabilita capacita divisibilita
  indivisibilita modalita ruralita difficolta elettricita attualita profondita fattibilita autorita totalita appetibilita
  utilita validita invalidita luminosita vivibilita nullita annualita mensilita priorita pubblicita responsabilita
  salubrita insalubrita tipicita unicita facolta volonta novita parita specificita onerosita esigibilita usucapibilita
  abusivita precarieta contiguita continuita fruibilita praticabilita vendibilita trasferibilita cedibilita integrita
  identita complessita ammissibilita finalita generalita particolarita peculiarita rarita realta sommita
  estremita`.split(/\s+/);

/** Altre parole che senza accento non esistono (o quasi mai, in una perizia). */
const ALTRE: Record<string, string> = {
  piu: "più", gia: "già", cosi: "così", cioe: "cioè", puo: "può", cio: "ciò",
  perche: "perché", poiche: "poiché", anziche: "anziché", pressoche: "pressoché", nonche: "nonché", affinche: "affinché",
  purche: "purché", finche: "finché", benche: "benché", sicche: "sicché", giacche: "giacché", fuorche: "fuorché",
  servitu: "servitù", virtu: "virtù", gioventu: "gioventù",
};

/** Futuri: solo in minuscolo («Sara» con la maiuscola può essere un nome). */
const FUTURI: Record<string, string> = {
  sara: "sarà", dovra: "dovrà", potra: "potrà", andra: "andrà", verra: "verrà", avra: "avrà", rimarra: "rimarrà", restera: "resterà",
};

/** Senza accento sono un'altra parola: si correggono solo con l'apostrofo o in un contesto sicuro. */
const AMBIGUE: Record<string, string> = {
  unita: "unità", necessita: "necessità", meta: "metà", vetusta: "vetustà", stabilita: "stabilità", eredita: "eredità", eta: "età",
  gratuita: "gratuità", pero: "però", ne: "né", e: "è",
};

const SICURE: Record<string, string> = { ...Object.fromEntries(IN_ITA.map((p) => [p, p.slice(0, -1) + "à"])), ...ALTRE };

const L = "A-Za-zÀ-ÖØ-öø-ÿ"; // lettere, accentate comprese (\b di JavaScript non le conosce)
const APOSTROFI = "'’`´";
// inizio di parola: non dopo una lettera, e non dopo una virgoletta d'apertura («'citta'» è una parola tra apici e non si
// tocca). Dopo un'elisione sì: «l'agibilita», «dell'unita».
const PRIMA = `(?<![${L}])(?<!(?<![${L}])[${APOSTROFI}])`;
const DOPO = `(?![${L}])`;

/** Rimette maiuscole e minuscole come nella parola di partenza: «DIFFORMITA» → «DIFFORMITÀ», «Piu» → «Più». */
function comeLOriginale(originale: string, corretta: string): string {
  if (originale.length > 1 && originale === originale.toUpperCase()) return corretta.toUpperCase();
  if (originale[0] === originale[0].toUpperCase()) return corretta[0].toUpperCase() + corretta.slice(1);
  return corretta;
}

const RX_SICURE = new RegExp(`${PRIMA}(${Object.keys(SICURE).join("|")})([${APOSTROFI}]?)${DOPO}`, "gi");
const RX_FUTURI = new RegExp(`${PRIMA}(${Object.keys(FUTURI).join("|")})[${APOSTROFI}]?${DOPO}`, "g");
// a inizio frase, seguiti da una parola in minuscolo: «Sara necessario» è il verbo, «Sara Rossi» no
const RX_FUTURI_INIZIO = new RegExp(`(?<=^|[.;:!?] )(${Object.keys(FUTURI).map((f) => f[0].toUpperCase() + f.slice(1)).join("|")})(?= [a-zà-ù])`, "g");
const RX_VIRGOLETTA_APERTA = new RegExp(`(?<=^|[\\s(«"])[${APOSTROFI}](?=[${L}])`, "g");
// con l'apostrofo al posto dell'accento non ci sono dubbi. Non dopo un'altra virgoletta («'unita'» è una parola tra apici).
const RX_APOSTROFO = new RegExp(`${PRIMA}(${Object.keys(AMBIGUE).join("|")})[${APOSTROFI}]${DOPO}`, "gi");

// «unità» nome: dopo articolo, numero o quantità, oppure prima di un aggettivo tipico
const PRIMA_DI_UNITA = `(?:l[${APOSTROFI}]|un[${APOSTROFI}]|dell[${APOSTROFI}]|all[${APOSTROFI}]|nell[${APOSTROFI}]|sull[${APOSTROFI}]|dall[${APOSTROFI}]|(?:le|la|delle|della|alle|alla|nelle|sulle|dalle|due|tre|quattro|cinque|sei|più|piu|ogni|ciascuna|singola|singole|stessa|stesse|altra|altre|unica|sola|sole|seguenti|predette|suddette|entrambe le|n\\.|\\d+) )`;
const DOPO_DI_UNITA = `(?: (?:immobiliar|abitativ|negozial|catastal|residenzial|commercial|produttiv|principal|pertinenzial|accessori|edilizi|collabent|urban|in corso|indipendent|autonom|oggetto|pignorat|staggit|facent|costituent|compost|ubicat|sit[ae] |post[ae] |a destinazione|ad uso|di cui))`;
const RX_UNITA = new RegExp(`(?:(?<=${PRIMA}${PRIMA_DI_UNITA})(unita)${DOPO}|${PRIMA}(unita)(?=${DOPO_DI_UNITA}))`, "gi");

// «necessità», «metà», «vetustà», «età» nomi: dopo articolo o preposizione. «L'immobile necessita di lavori» (verbo) e
// «di vetusta costruzione» (aggettivo) restano come sono.
const PRIMA_DEL_NOME = `(?:la|della|alla|dalla|nella|sulla|una|per|di|a|senza|con) `;
const RX_NOMI = new RegExp(`(?<=${PRIMA}${PRIMA_DEL_NOME})(necessita|meta|vetusta|eta)${DOPO}(?! (?:costruzione|epoca|realizzazione|edificazione|fattura|data)${DOPO})`, "gi");

// «è»: i casi sicuri
const PREDICATO = `(?:stat[oaie] (?:[${L}]+(?:at|it|ut|ss|tt|st|rt|lt|nt|s)[oaie]|oggetto|possibile|necessario)|regolarizzabil[ei]|sanabil[ei]|conform[ei]|difform[ei]|present[ei]|assent[ei]|possibile|necessari[oae]|occupat[oaie]|liber[oaie]|compost[oa]|costituit[oa]|ubicat[oa]|dotat[oa]|priv[oa]|sprovvist[oa]|accessibile|abitabile|agibile|inagibile|raggiungibile|suddivis[oa]|distribuit[oa]|sit[oa] (?:in|a|al|nel|nella|ad)|in (?:buon|pessim|discret|cattiv|ottim|mediocr|normal|corso|stato)|pari a|di proprietà|da (?:regolarizzare|sanare|demolire|ristrutturare|verificare|ritenersi))`;
const SOGGETTO = `(?:immobile|bene|lotto|unità|fabbricato|appartamento|edificio|abitazione|villa|villetta|locale|terreno|box|garage|cantina|negozio|capannone|magazzino|ufficio|compendio|cespite|accesso|ingresso|difformità|situazione|agibilità|abitabilità|impianto|riscaldamento|ascensore|tetto|struttura|quota|esso|essa|questo|questa|che|dove|ove|complesso|area|zona|planimetria|pratica|sanatoria|abuso|opera|immobiliare|abitativa|pignorat[oa]|stima|vendita|esame|oggetto|terra|primo|secondo|terzo|rialzato|seminterrato)`;
const RX_E_DOPO_SOGGETTO = new RegExp(`(?<=${PRIMA}${SOGGETTO},? )e(?= ${PREDICATO}${DOPO})`, "gi");
const RX_E_INIZIO = new RegExp(`(?<=^|[.;:!?] )E(?= ${PREDICATO}${DOPO})`, "g");
const RX_NON_E = new RegExp(`(?<=${PRIMA}non )e${DOPO}(?![${APOSTROFI}])`, "gi");
const RX_C_E = new RegExp(`(?<=${PRIMA}(?:c|dov|com|cos)[${APOSTROFI}])e[${APOSTROFI}]?${DOPO}`, "gi");

/** Il testo con gli accenti rimessi dove non ci sono dubbi. Tutto il resto resta identico. */
export function conAccenti(testo: string): string {
  if (!testo || !/[a-zA-Z]/.test(testo)) return testo;
  return testo
    .replace(RX_SICURE, (_t, parola: string, apostrofo: string, dove: number, tutto: string) => {
      // dentro un testo tra apici («in località 'La Citta' con…») l'apostrofo dopo la parola chiude gli apici: resta
      const traApici = apostrofo && (tutto.slice(0, dove).match(RX_VIRGOLETTA_APERTA) ?? []).length % 2 === 1;
      return comeLOriginale(parola, SICURE[parola.toLowerCase()]) + (traApici ? apostrofo : "");
    })
    .replace(RX_FUTURI, (_t, parola: string) => FUTURI[parola])
    .replace(RX_FUTURI_INIZIO, (_t, parola: string) => comeLOriginale(parola, FUTURI[parola.toLowerCase()]))
    .replace(RX_APOSTROFO, (_t, parola: string) => comeLOriginale(parola, AMBIGUE[parola.toLowerCase()]))
    .replace(RX_UNITA, (_t, a?: string, b?: string) => comeLOriginale((a ?? b)!, "unità"))
    .replace(RX_NOMI, (_t, parola: string) => comeLOriginale(parola, AMBIGUE[parola.toLowerCase()]))
    .replace(RX_NON_E, (e) => (e === "E" ? "È" : "è"))
    .replace(RX_C_E, "è")
    .replace(RX_E_DOPO_SOGGETTO, "è")
    .replace(RX_E_INIZIO, "È");
}

/** Gli stessi dati con gli accenti rimessi in ogni testo. Nomi dei campi, numeri, vero/falso e null restano come sono. */
export function conAccentiOvunque<T>(dati: T): T {
  if (typeof dati === "string") return conAccenti(dati) as unknown as T;
  if (Array.isArray(dati)) return dati.map((x) => conAccentiOvunque(x)) as unknown as T;
  if (dati && typeof dati === "object") return Object.fromEntries(Object.entries(dati).map(([k, v]) => [k, conAccentiOvunque(v)])) as T;
  return dati;
}

/** Campi scritti dall'AI leggendo la perizia che finiscono sul sito (nomi delle colonne nell'esportazione). */
export const CAMPI_LETTI_PUBBLICATI = ["tipologia_ai", "mq_tipo", "piano", "pertinenze", "stato_manutenzione", "riscaldamento", "descrizione_ai"] as const;

/**
 * Letture già salvate senza accenti (977 su 10.012 al 28/12/2026): si correggono al momento della pubblicazione, senza
 * scrivere sul database e senza rileggere nulla (Daniele, 28/12/2026). Solo i campi scritti dall'AI: i dati dell'annuncio
 * ufficiale (comune, indirizzo, descrizione del PVP) restano come sono («Comune di Meta» non diventa «Metà»).
 * Corregge la riga che riceve e la restituisce.
 */
export function conAccentiNeiCampiLetti<T extends object>(riga: T): T {
  const r = riga as Record<string, unknown>;
  for (const campo of CAMPI_LETTI_PUBBLICATI) if (r[campo] != null) r[campo] = conAccentiOvunque(r[campo]);
  return riga;
}

/** true se `conAccenti` cambierebbe qualcosa (per i conteggi, senza cambiare nulla). */
export function mancanoAccenti(testo: string): boolean {
  return conAccenti(testo) !== testo;
}
