/**
 * Quali foto di un PDF mandare al controllo (Daniele, 29/12/2026, interruttore C, punto B2): al massimo 12 per asta,
 * che mostrino l'esterno e stanze diverse, non solo le prime pagine, e senza doppioni.
 *
 * Che cosa mostra ogni foto lo dice Apple Vision in locale, gratis (scripts/controllo-foto/estrazione/stanze.swift):
 * qui le sue etichette diventano un «ambiente» (esterno, cucina, bagno…). Poi si sceglie a giro: prima un esterno
 * (la copertina della scheda), poi un ambiente diverso alla volta, prendendo le foto da pagine lontane tra loro.
 * Le foto che sembrano documenti, mappe o schermate passano per ultime: le scarta comunque il controllo (Google mai,
 * planimetrie e mappe fuori dalla galleria), qui servono solo a non occupare il posto di una stanza.
 *
 * Parti senza Vision né Drive, provate nei test.
 */

export type Ambiente = "esterno" | "cucina" | "soggiorno" | "camera" | "bagno" | "scale" | "box" | "documento" | "altro";

/** Etichette di Vision (VNClassifyImageRequest) per ambiente, in ordine di precedenza. */
const ETICHETTE: [Ambiente, RegExp][] = [
  ["documento", /^(document|printed_page|screenshot|text|diagram|map|blueprint|chart|illustrations|handwriting|receipt)$/],
  ["cucina", /^(kitchen|kitchen_room|stove|oven|refrigerator|microwave|countertop|kitchen_sink|cookware)$/],
  ["bagno", /^(bathroom|bathroom_room|toilet|bathtub|shower|bidet|washbasin|tile_bathroom)$/],
  ["camera", /^(bedroom|bed|crib|wardrobe)$/],
  ["soggiorno", /^(living_room|sofa|couch|fireplace|dining_room|television)$/],
  ["scale", /^(stairs|staircase|hallway|corridor|elevator)$/],
  ["box", /^(garage|parking_lot|carport|basement|cellar|warehouse)$/],
  ["esterno", /^(outdoor|sky|blue_sky|cloudy|building|house|facade|roof|garden|yard|street|road|courtyard|balcony|terrace|landscape|tree|grass|plant|land|field|fence|patio|villa)$/],
];

/** L'ambiente di una foto dalle etichette di Vision ([nome, fiducia]). «documento» vince se è tra le prime e sicura. */
export function ambienteDa(etichette: [string, number][] | null | undefined): Ambiente {
  const e = (etichette ?? []).filter(([, f]) => f >= 0.15);
  if (!e.length) return "altro";
  const [primo, f0] = e[0];
  if (ETICHETTE[0][1].test(primo) && f0 >= 0.4) return "documento";
  for (const [amb, rx] of ETICHETTE.slice(1)) if (e.some(([n, f]) => rx.test(n) && f >= 0.3)) return amb;
  return "altro";
}

export interface Candidata {
  /** chiave della foto nel PDF, es. «12795861/p004-2» */
  chiave: string;
  pagina: number;
  ambiente: Ambiente;
}

/** Ordine degli ambienti dopo l'esterno: le stanze che servono a chi compra, poi il resto. */
const GIRO: Ambiente[] = ["cucina", "soggiorno", "camera", "bagno", "esterno", "scale", "box", "altro"];

/**
 * Sceglie fino a `quante` foto (12) tra le candidate, già senza scarti, doppioni e pagine di altri lotti.
 * Prima un esterno, poi un ambiente alla volta (GIRO). Dentro ogni ambiente si prende la foto più lontana, come pagina,
 * da quelle già scelte. I documenti entrano solo se non resta altro.
 * Restituisce le chiavi nell'ordine della galleria: la prima è la copertina.
 */
export function scegliFoto(c: Candidata[], quante = 12): string[] {
  const per = new Map<Ambiente, Candidata[]>();
  for (const x of [...c].sort((a, b) => a.pagina - b.pagina || a.chiave.localeCompare(b.chiave))) {
    if (!per.has(x.ambiente)) per.set(x.ambiente, []);
    per.get(x.ambiente)!.push(x);
  }
  const scelte: Candidata[] = [];
  const lontana = (l: Candidata[]): Candidata => {
    if (!scelte.length) return l[0];
    let best = l[0], d = -1;
    for (const x of l) {
      const m = Math.min(...scelte.map((s) => Math.abs(s.pagina - x.pagina)));
      if (m > d) (best = x), (d = m);
    }
    return best;
  };
  const prendi = (amb: Ambiente) => {
    const l = per.get(amb);
    if (!l?.length) return false;
    const x = scelte.length ? lontana(l) : l[0];
    l.splice(l.indexOf(x), 1);
    scelte.push(x);
    return true;
  };
  prendi("esterno"); // la copertina: la prima foto dell'esterno, di solito la facciata
  while (scelte.length < quante) {
    let preso = false;
    for (const amb of GIRO) {
      if (scelte.length >= quante) break;
      preso = prendi(amb) || preso;
    }
    if (!preso) break;
  }
  while (scelte.length < quante && prendi("documento"));
  return scelte.map((s) => s.chiave);
}
