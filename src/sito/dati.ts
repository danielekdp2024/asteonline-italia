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

/** Descrizione breve per la finestra del segnaposto: le prime parole dell'avviso, al massimo 160 caratteri. */
export function breveDescrizione(testo: string | null | undefined, max = 160): string | null {
  const t = (testo ?? "").replace(/\s+/g, " ").trim();
  if (!t) return null;
  if (t.length <= max) return t;
  const taglio = t.slice(0, max);
  const spazio = taglio.lastIndexOf(" ");
  return (spazio > max * 0.6 ? taglio.slice(0, spazio) : taglio).replace(/[\s,;:.\-–]+$/, "") + "…";
}
