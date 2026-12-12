/**
 * Dati pubblici del sito: solo informazioni oggettive dell'asta (niente PDF, niente nomi,
 * niente valutazioni). Etichette prudenti come deciso con Daniele (HANDOFF della landing, sez. 5):
 * un dato non trovato non diventa mai verde.
 */

/** Tipologia leggibile dalla prima tipologia PVP riconosciuta. */
const NOMI_TIPOLOGIA: [RegExp, string][] = [
  [/^VILLA$|ABITAZIONE_IN_VILLE|CASTELL/, "Villa"],
  [/ABITAZIONE_IN_VILLINI/, "Villino"],
  [/^APPARTAMENTO$|^ABITAZION/, "Appartamento"],
  [/FABBRICATO_RURALE/, "Casale"],
  [/NEGOZ/, "Negozio"],
  [/UFFIC/, "Ufficio"],
  [/ALBERG/, "Albergo"],
  [/FABBRICATI_COMMERCIALI/, "Immobile commerciale"],
  [/LOTTO_EDIFICABILE/, "Terreno edificabile"],
  [/TERRENO/, "Terreno"],
  [/OPIFIC|ESIGENZE_IND/, "Capannone"],
  [/LABORATOR/, "Laboratorio"],
  [/MAGAZZIN|DEPOSITO/, "Magazzino"],
  [/GARAGE|STALLE/, "Box"],
  [/POSTO_AUTO/, "Posto auto"],
  [/CANTINA/, "Cantina"],
  [/FABBRICATO|PORZIONE/, "Fabbricato"],
];

const PER_CATEGORIA: Record<string, string> = {
  residenziale: "Abitazione",
  commerciale: "Immobile commerciale",
  terreni: "Terreno",
  box: "Box",
  industriale: "Immobile industriale",
  altro: "Immobile",
};

export function nomeTipologia(tipologie: string[], categoria: string): string {
  // prima le abitazioni e i negozi: un lotto "appartamento + box" è un appartamento
  for (const [re, nome] of NOMI_TIPOLOGIA) if (tipologie.some((t) => re.test(t))) return nome;
  return PER_CATEGORIA[categoria] ?? "Immobile";
}

export type Occupazione = "libero" | "occupato" | null;

/** "Libero" solo se la perizia lo dice; occupato in tutti gli altri casi letti; null = da verificare. */
export function occupazione(stato: string | null | undefined): Occupazione {
  if (!stato) return null;
  if (stato === "libero") return "libero";
  if (stato === "altro") return null;
  return "occupato";
}

/** Parole utili alla ricerca a parole ("con giardino", "con box"…), dalla perizia e dall'annuncio. */
const PAROLE: [RegExp, string][] = [
  [/giardin/i, "giardino"],
  [/terrazz/i, "terrazzo"],
  [/balcon/i, "balcone"],
  [/\bbox\b|garage|autorimessa/i, "box"],
  [/posto auto|posti auto/i, "posto auto"],
  [/cantin/i, "cantina"],
  [/piscin/i, "piscina"],
  [/mansard/i, "mansarda"],
  [/attico/i, "attico"],
  [/corte|cortile/i, "corte"],
];

export function parole(...testi: (string | null | undefined)[]): string[] {
  const t = testi.filter(Boolean).join(" ");
  return PAROLE.filter(([re]) => re.test(t)).map(([, p]) => p);
}

/** Etichetta della card: una sola, la più utile. */
export function bandiera(o: { dataVendita: Date; pubblicata: Date | null; oggi: Date }): "nuova" | "scadenza" | null {
  const giorni = (a: Date, b: Date) => (a.getTime() - b.getTime()) / 86_400_000;
  if (giorni(o.dataVendita, o.oggi) <= 14) return "scadenza";
  if (o.pubblicata && giorni(o.oggi, o.pubblicata) <= 7) return "nuova";
  return null;
}

/** "Tribunale di Roma" → "Roma". */
export function cittaTribunale(t: string | null | undefined): string | null {
  return t ? t.replace(/^tribunale\s+(ordinario\s+)?di\s+/i, "").trim() : null;
}

/** "Asincrona Telematica" → "Telematica asincrona". */
export function modalita(m: string | null | undefined): string | null {
  if (!m) return null;
  const parole = m.toLowerCase().split(/\s+/);
  if (parole.includes("telematica") && parole.length === 2) {
    const altra = parole.find((p) => p !== "telematica")!;
    return `Telematica ${altra}`;
  }
  return m.charAt(0).toUpperCase() + m.slice(1).toLowerCase();
}

/**
 * Toglie dalle descrizioni pubblicate i nomi di persone (periti, custodi, delegati, curatori) e i loro recapiti
 * (Daniele, 10/12). Le frasi con un recapito (email, «tel.», «cell.», «mob.») si tolgono intere; altrove si toglie
 * «titolo + nome» con la sua preposizione («a firma dell'Arch. Rossi», «redatta dal Geom. Bianchi»).
 * Non tocca i nomi di strade («via Ing. Ceci») né le sigle catastali («Sez. AVV.»). I ruoli senza nome
 * («occupato dal debitore», «relazione del CTU») restano: non identificano nessuno.
 */
const TITOLO = String.raw`(?:[Aa]rch|ARCH|[Ii]ng|ING|[Gg]eom|GEOM|[Aa]vv|AVV|[Dd]ott(?:\.?ssa)?|DOTT(?:\.?SSA)?|Dr|[Pp]rof|PROF|[Rr]ag|RAG|[Nn]otaio|NOTAIO|[Aa]gr|AGR|[Dd]r\.ssa|[Ss]ig(?:\.?ra)?|SIG|Per\.\s?Ind|P\.\s?I)(?:\.|(?=\s))`; // dopo il titolo un punto o uno spazio: «AVVISO» non è «AVV.»
const NOME = String.raw`[A-ZÀ-Ý](?:[A-Za-zÀ-ÿ'’]|\.(?=[A-Z]))+`;
const CONNETTIVO = String.raw`(?:(?:a firma|redatt[ao]|a cura|predispost[ao]|elaborat[ao]|A FIRMA|REDATT[AO]|A CURA)\s+)?(?:dell['’]\s?|della\s+|dello\s+|del\s+|dall['’]\s?|dalla\s+|dal\s+|al\s+|all['’]\s?|alla\s+|il\s+|la\s+|l['’]\s?|DELL['’]\s?|DELLA\s+|DEL\s+|DALL['’]\s?|DAL\s+)?`;
const PERSONA = new RegExp(String.raw`(\s*)${CONNETTIVO}(?<!\b(?:via|viale|piazza|piazzale|corso|largo|vicolo|strada|contrada|località|loc\.|sez\.)\s+)\b(?:${TITOLO}\s*){1,2}(?:${NOME})(?:\s+(?:[Dd][aei]\s+|[Dd]e\s?l\s+|D['’])?${NOME}){0,2}`, "g");
const RECAPITO = /[\w.+-]+@[\w-]+\.[\w.]+|\b(?:tel|telefono|cell|mob|fax)\b\.?\s*:?\s*\+?\d[\d\s./-]{5,}/i;
const VIA_PRIMA = /\b(?:via|viale|piazza|piazzale|corso|largo|vicolo|strada|contrada|località|loc\.|sez\.)\s*$/i;

export function senzaNomi(testo: string | null | undefined): string | null {
  if (!testo) return null;
  // 1. frasi con recapiti di persone: via intere
  // (non si spezza dopo un titolo o un'abbreviazione: «Dott. Rossi», «n. 5», «Sez. AVV.»)
  const frasi = testo.split(/(?<!\b(?:Agr|agr|AGR|Arch|ARCH|arch|Ing|ING|Geom|GEOM|geom|Avv|AVV|avv|Dott|DOTT|dott|ssa|Dr|Prof|prof|Rag|rag|Sig|sig|ra|Not|Ind|n|N|nn|p|pag|Sez|sez|Fg|fg|F|sub|Sub|part|mq|ss|art|ca|Cl|cl|Cat|loc|Loc|Rif|rif|Proc|G|E|Es|es|R|C|T|U|S|P|A|L|V|Vol|vol|Rep|rep|tel|Tel|cell|mob|fax|ecc|Spa|spa|Srl|srl|S\.p|S\.r)\.)(?<=[.!?;])\s+|(?<=[a-zà-ù0-9])(?=[A-Z][a-z]+ (?:e custode|delegat))|(?<=[a-zà-ù0-9)]\.)(?=(?:Per|Info|Contatt|Gli interessati|Professionista|Delegato|Custode|Curatore|Liquidatore)\b)|(?<=\S)(?=Per (?:ulteriori |maggiori )?informazioni)/); // anche «n. 28.Per ulteriori informazioni…» senza spazio
  let t = frasi.filter((f) => !RECAPITO.test(f)).join(" ");
  // 2. titolo + nome, con la sua preposizione
  t = t.replace(PERSONA, (m, spazio: string, offset: number, tutto: string) => {
    const prima = tutto.slice(Math.max(0, offset - 20), offset + spazio.length);
    const testa = m.slice(spazio.length);
    if (VIA_PRIMA.test(prima) || /^(?:via|viale|piazza)\b/i.test(testa)) return m;
    return spazio ? " " : "";
  });
  return t.replace(/\s+([,.;:)])/g, "$1").replace(/\(\s*\)/g, "").replace(/\s{2,}/g, " ").trim() || null;
}

/** Limite di aste con foto nuove per giro (variabile FOTO_PER_NOTTE): vuota o non valida = nessun limite. */
export function limiteFoto(valore: string | undefined): number {
  const n = Number(valore);
  return valore && Number.isInteger(n) && n > 0 ? n : Infinity;
}

/** Foto da dichiarare nell'indice e nella scheda: tutte se sono online o pronte per il caricamento, altrimenti 0.
 *  manifestNoto = false (esportazione locale senza --pubblica): non si sa cosa c'è online, si dichiarano tutte. */
export function fotoDichiarate(totali: number, o: { online: boolean; pronte: boolean; manifestNoto: boolean }): number {
  if (!totali) return 0;
  return o.online || o.pronte || !o.manifestNoto ? totali : 0;
}
