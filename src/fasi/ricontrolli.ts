/**
 * Tempi della raccolta (30/12/2026): ricontrolli in parti uguali e tempo riservato alle perizie.
 *
 * PRIMA. Un'asta futura tornava da ricontrollare quando l'ultimo controllo aveva più di 7 giorni (7 × 24 ore).
 * Le aste erano entrate a blocchi (una regione per volta), quindi tornavano a blocchi: il 23/12 ne sono state
 * controllate 6.042, il 24/12 solo 46. Nelle notti dell'ondata i ricontrolli occupavano tutti i 330 minuti e la
 * lettura delle perizie, che veniva dopo, saltava per intero (23/12 e 19/12).
 *
 * DOPO. Tre regole, tutte in questo file e senza database, così la simulazione usa lo stesso codice del giro:
 *
 * 1. PARTI UGUALI. Ogni notte tocca a un settimo delle aste già note (la «quota»). Se quelle che scadono stanotte
 *    sono meno della quota, si anticipano le prossime a scadere: prima il gruppo controllato da più notti e, dentro
 *    il gruppo, prima le aste con la vendita più vicina. Così un'ondata si spiana da sola in una settimana o due.
 *    Nella quota contano le aste già ricontrollate oggi (cambiate, un giro precedente): un secondo giro nello stesso
 *    giorno non anticipa niente. Le aste arrivate oggi non sono ricontrolli: non entrano nel conto. (Contarle
 *    lasciava le notti senza margine per anticipare, e l'ondata tornava quasi uguale la settimana dopo: simulazione
 *    del 30/12/2026.)
 * 2. NESSUNA ASTA ASPETTA PIÙ DI PRIMA. Si può solo anticipare, mai rimandare: chi ha l'ultimo controllo da 7 notti
 *    o più passa sempre, anche oltre la quota, fino al tetto del giro (5.000, come prima), e passa PRIMA delle
 *    anticipate. Si conta in notti (date di Roma) e non in ore: un'asta controllata alle 07:30 torna dopo 7 notti,
 *    non dopo 8 come succedeva quando il giro successivo partiva prima delle 07:30.
 * 3. TEMPO PER LE PERIZIE. Gli ultimi MINUTI_PERIZIE del giro sono della lettura delle perizie: i ricontrolli si
 *    fermano prima, in ordine, e quelli rimasti passano alla notte dopo (sono i più lontani dalla vendita).
 *    Se le perizie finiscono prima, i ricontrolli rimasti riprendono fino alla fine del tempo.
 *
 * Le aste sparite dall'elenco del PVP e quelle cambiate si riaprono sempre, come prima: non sono ricontrolli di
 * routine ma segnali (sospensione, revoca, prezzo o data cambiati).
 */
import { TempoScaduto } from "./contesto.js";

/** Tetto di ricontrolli per giro: quello di sempre. */
export const TETTO_RICONTROLLI = 5000;
/** Minuti del giro riservati alla lettura delle perizie nuove (0 = nessuna riserva, come prima del 30/12/2026). */
export const MINUTI_PERIZIE = 20;

/** Un'asta futura già nota, con la scheda completa. */
export interface AstaFutura {
  id: number;
  /** Notti passate dall'ultimo controllo, in date di Roma (0 = controllata oggi); null = mai controllata. */
  notti: number | null;
  /** Data e ora della vendita in forma ordinabile (es. «2027-01-15 10:00»). */
  vendita: string;
  /** Arrivata oggi (scaricata in questo giro o in uno precedente di oggi): non è un ricontrollo. */
  nuova?: boolean;
}

export interface Turno {
  /** Aste da riaprire, nell'ordine di lavoro: prima le obbligatorie, poi le anticipate; in ogni gruppo prima la vendita più vicina. */
  ids: number[];
  /** Un settimo delle aste già note (non arrivate oggi) presenti nell'elenco del PVP. */
  quota: number;
  /** Ultimo controllo da `giorni` notti o più, oppure mai controllate. */
  scadute: number;
  /** Non più nell'elenco del PVP (solo se l'elenco è stato letto per intero). */
  sparite: number;
  /** Non ancora scadute, portate avanti per riempire la quota. */
  anticipate: number;
  /** Già ricontrollate oggi o in lavorazione come «cambiate»: contano nella quota. Le aste arrivate oggi no. */
  giaOggi: number;
  /** Obbligatorie rimaste fuori dal tetto del giro: passano alla notte dopo. */
  oltreTetto: number;
}

/** Quante aste toccano a ogni notte perché in `giorni` notti passino tutte. */
export function quotaPerNotte(aste: number, giorni: number): number {
  return Math.ceil(Math.max(0, aste) / Math.max(1, Math.floor(giorni)));
}

const perVendita = (a: AstaFutura, b: AstaFutura) => (a.vendita < b.vendita ? -1 : a.vendita > b.vendita ? 1 : a.id - b.id);

/**
 * Sceglie le aste da riaprire stanotte tra tutte le aste future note.
 * `visti`: annunci presenti nell'elenco del PVP, solo se l'elenco è stato letto per intero.
 * `cambiate`: aste che l'elenco dà per cambiate; le riapre chi chiama, qui contano solo nella quota.
 */
export function scegliRicontrolli(
  aste: AstaFutura[],
  opz: { giorni: number; tetto?: number; visti?: Set<number>; cambiate?: Iterable<number>; forza?: boolean },
): Turno {
  const tetto = Math.max(0, opz.tetto ?? TETTO_RICONTROLLI);
  const giorni = Math.max(1, Math.floor(opz.giorni));
  if (opz.forza) {
    const tutte = [...aste].sort(perVendita);
    return {
      ids: tutte.slice(0, tetto).map((a) => a.id),
      quota: quotaPerNotte(aste.length, giorni),
      scadute: Math.min(tutte.length, tetto),
      sparite: 0,
      anticipate: 0,
      giaOggi: 0,
      oltreTetto: Math.max(0, tutte.length - tetto),
    };
  }
  const cambiate = new Set(opz.cambiate ?? []);
  const sparita = (a: AstaFutura) => !!opz.visti && !opz.visti.has(a.id);
  const scaduta = (a: AstaFutura) => a.notti === null || a.notti >= giorni;

  // le aste da tenere in turno: nell'elenco del PVP e già note prima di oggi. Un'asta arrivata oggi è appena stata
  // scaricata (notti 0): esce solo dal conto della quota, mai dai ricontrolli obbligatori
  const inElenco = aste.filter((a) => !sparita(a) && !(a.nuova && a.notti === 0));
  const quota = quotaPerNotte(inElenco.length, giorni);
  const giaOggi = inElenco.filter((a) => cambiate.has(a.id) || a.notti === 0).length;

  // obbligatorie: come prima del 30/12, sparite e scadute insieme, prima la vendita più vicina
  const obbligatorie = aste.filter((a) => !cambiate.has(a.id) && (sparita(a) || scaduta(a))).sort(perVendita);
  const scelte = obbligatorie.slice(0, tetto);
  const sparite = scelte.filter(sparita).length;
  const scadute = scelte.length - sparite;

  // anticipate: quanto manca alla quota, contando chi è già nel gruppo di oggi e le scadute di stanotte
  const scaduteInElenco = obbligatorie.filter((a) => !sparita(a)).length;
  const posto = Math.max(0, Math.min(quota - giaOggi - scaduteInElenco, tetto - scelte.length));
  const anticipate = posto
    ? inElenco
        .filter((a) => !cambiate.has(a.id) && !scaduta(a) && a.notti !== 0)
        .sort((a, b) => (b.notti as number) - (a.notti as number) || perVendita(a, b))
        .slice(0, posto)
        .sort(perVendita)
    : [];

  return {
    ids: [...scelte, ...anticipate].map((a) => a.id),
    quota,
    scadute,
    sparite,
    anticipate: anticipate.length,
    giaOggi,
    oltreTetto: obbligatorie.length - scelte.length,
  };
}

export interface Tempi {
  /** Fino a qui lavorano elenco, aste nuove, ricontrolli e siti di pubblicità. */
  fineRaccolta: number;
  /** Fine del giro: l'ultimo tratto è della lettura delle perizie. */
  fine: number;
  /** Minuti riservati davvero alle perizie. */
  riserva: number;
}

/**
 * Divide il tempo del giro. La riserva per le perizie non supera mai metà del giro: un valore sbagliato nella
 * variabile non può lasciare la raccolta senza tempo. Valori vuoti, negativi o non numerici: nessuna riserva.
 */
export function pianoTempi(inizio: number, minutiMax: number, minutiPerizie: number): Tempi {
  const riserva = Number.isFinite(minutiPerizie) ? Math.min(Math.max(0, minutiPerizie), Math.max(0, minutiMax) / 2) : 0;
  const fine = inizio + minutiMax * 60_000;
  return { fineRaccolta: fine - riserva * 60_000, fine, riserva };
}

/**
 * Lavora la coda un'asta alla volta finché c'è tempo. Si ferma in ordine: allo scadere del tempo (anche se scade a
 * metà di un'asta, che resta in testa alla coda) non è un errore. Quello che resta in `coda` non è stato fatto.
 */
export async function lavoraCoda(
  coda: number[],
  scadenza: number,
  lavoro: (id: number) => Promise<unknown>,
  adesso: () => number = Date.now,
): Promise<number> {
  let fatte = 0;
  while (coda.length) {
    if (adesso() > scadenza) break;
    try {
      await lavoro(coda[0]);
    } catch (err) {
      if (err instanceof TempoScaduto) break;
      throw err;
    }
    coda.shift();
    fatte++;
  }
  return fatte;
}

export interface EsitoManutenzione {
  /** Aste riaperte in tutto (prima e dopo le perizie). */
  ricontrollate: number;
  /** Di cui riaperte dopo le perizie, nel tempo avanzato. */
  riprese: number;
  /** Ricontrolli non fatti: passano alla notte dopo. */
  rimaste: number;
  /** La lettura delle perizie è arrivata alla fine del tempo senza finire. */
  perizieInterrotte: boolean;
}

/**
 * La parte del giro dopo le aste nuove: ricontrolli fino a `fineRaccolta`, poi (solo se i ricontrolli sono finiti e
 * c'è ancora tempo) i siti di pubblicità, poi le perizie fino a `fine`; se le perizie finiscono prima, i ricontrolli
 * rimasti riprendono. `scadenza` sposta il limite di tempo che le fasi controllano da sole (ctx.scadenza).
 */
export async function manutenzione(p: {
  coda: number[];
  tempi: Pick<Tempi, "fineRaccolta" | "fine">;
  scadenza: (t: number) => void;
  ricontrolla: (id: number) => Promise<unknown>;
  fonti?: () => Promise<unknown>;
  perizie?: () => Promise<unknown>;
  adesso?: () => number;
}): Promise<EsitoManutenzione> {
  const adesso = p.adesso ?? Date.now;
  p.scadenza(p.tempi.fineRaccolta);
  let ricontrollate = await lavoraCoda(p.coda, p.tempi.fineRaccolta, p.ricontrolla, adesso);

  if (p.fonti && !p.coda.length && adesso() <= p.tempi.fineRaccolta) {
    try {
      await p.fonti();
    } catch (err) {
      if (!(err instanceof TempoScaduto)) throw err; // tempo finito sui siti di pubblicità: si passa alle perizie
    }
  }

  p.scadenza(p.tempi.fine);
  let perizieInterrotte = false;
  if (p.perizie) {
    try {
      if (adesso() > p.tempi.fine) throw new TempoScaduto("Tempo finito prima della lettura delle perizie.");
      await p.perizie();
    } catch (err) {
      if (!(err instanceof TempoScaduto)) throw err;
      perizieInterrotte = true;
    }
  }

  let riprese = 0;
  if (p.coda.length && !perizieInterrotte) {
    riprese = await lavoraCoda(p.coda, p.tempi.fine, p.ricontrolla, adesso);
    ricontrollate += riprese;
  }
  return { ricontrollate, riprese, rimaste: p.coda.length, perizieInterrotte };
}
