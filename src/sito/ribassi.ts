/**
 * «I maggiori ribassi rispetto alla perizia»: quali aste possono entrare nella classifica della home.
 *
 * La classifica guarda un solo dato, la differenza tra valore di stima e offerta minima. Quel confronto è sbagliato quando
 * i due importi non parlano della stessa cosa o uno dei due è stato letto male: una quota con la stima dell'intero, un
 * lotto tra tanti con la stima di tutto il compendio, una stima in lire o con tre zeri in più. Il 21/12/2026, senza
 * queste regole, 36 dei primi 50 ribassi d'Italia erano dati così (a Roma il primo era una quota di 1/24).
 *
 * Regole approvate da Daniele il 22/12/2026: escludono i dati sbagliati, non quelli scomodi. Un'asta esclusa resta
 * nell'elenco, nella ricerca e nella sua pagina con gli stessi importi di prima: non entra soltanto nella classifica.
 * Nell'indice pubblico esce solo `rib: true` per le aste ammesse; il motivo dell'esclusione non esce mai.
 * Nessuna regola guarda occupazione, conformità o problemi gravi della perizia.
 *
 * Tetto del 60% (Daniele, 22/12/2026, dopo aver controllato a mano i ribassi più alti rimasti): entrano solo le aste con un
 * ribasso NON superiore al 60% del valore di stima. Sopra quella soglia il dato è quasi sempre da verificare di persona,
 * anche quando nessuna delle sette regole lo segnala. Come le escluse dalle regole, queste aste restano in elenco, nella
 * ricerca e nella loro pagina: non entrano soltanto nella classifica.
 */

/** Ribasso massimo ammesso in classifica: (valore di stima − offerta minima) / valore di stima. */
export const RIBASSO_MASSIMO = 0.6;

export interface DatiRibasso {
  valoreStima: number | null;
  offertaMinima: number | null;
  prezzoBase: number | null;
  /** descrizione ufficiale dell'avviso sul PVP */
  descrizione: string | null;
  numeroLotto: string | null;
  /** lotti della stessa procedura in vendita adesso (questo compreso) */
  lottiInVendita: number;
  /** esito del controllo «la perizia letta parla proprio di questo lotto» (`_metodo_lotto.esito`) */
  esitoLotto: string | null;
  /** valore di mercato indicato dalla stessa perizia, se c'è */
  valoreMercato: number | null;
  categoria: string;
  mq: number | null;
}

/** Quota, nuda proprietà, usufrutto, diritto di superficie o di abitazione, bene indiviso: detti nell'avviso. */
export const QUOTA_O_DIRITTO_PARZIALE =
  /\bquot[ae]\b|\b\d+\/\d+\b\s*(?:di|della|del)?\s*(?:piena\s+)?(?:propriet|indivis)|nuda\s+propriet|usufrutt|diritto\s+di\s+(?:superficie|abitazione)|indivis/i;

const LOTTO_UNICO = new Set(["", "LOTTO UNICO", "UNICO", "1"]);

/** Perché l'asta non entra nella classifica. Elenco vuoto = nessun segnale di dato sbagliato. Uso interno e prove. */
export function motiviEsclusione(d: DatiRibasso): string[] {
  const motivi: string[] = [];
  const stima = d.valoreStima ?? 0, off = d.offertaMinima ?? 0, base = d.prezzoBase ?? 0;
  // 1. l'offerta minima sta tra il 50% e il 100% del prezzo base: fuori di lì uno dei due importi è sbagliato
  if (!base || off / base < 0.5 || off / base > 1.001) motivi.push("offerta minima fuori dal 50-100% del prezzo base");
  // 2. importi simbolici o letti male
  if ((base && base < 1000) || off < 1000) motivi.push("importo sotto 1.000 €");
  // 3. si vende una quota o un diritto parziale: la stima di solito è dell'intero
  if (QUOTA_O_DIRITTO_PARZIALE.test(d.descrizione ?? "")) motivi.push("quota o diritto parziale nell'avviso");
  // 4. procedura con più lotti e perizia non confermata su questo lotto: la stima può essere di un altro lotto o di tutti
  const unico = LOTTO_UNICO.has((d.numeroLotto ?? "").trim().toUpperCase()) && d.lottiInVendita <= 1;
  if (!unico && d.esitoLotto !== "confermato") motivi.push("più lotti, lotto non confermato");
  // 5. stima e valore di mercato della stessa perizia lontani più di tre volte
  const vm = d.valoreMercato ?? 0;
  if (vm > 0 && stima > 0 && (stima / vm > 3 || vm / stima > 3)) motivi.push("stima e valore di mercato incoerenti");
  // 6. stima al metro quadro impossibile per una casa
  if (d.categoria === "residenziale" && d.mq && d.mq > 0 && (stima / d.mq > 15000 || stima / d.mq < 80)) motivi.push("stima al m² impossibile");
  // 7. stima oltre venti volte il prezzo base
  if (base && stima / base > 20) motivi.push("stima oltre 20 volte il prezzo base");
  return motivi;
}

/** Il ribasso non supera il tetto. Mezzo centesimo di tolleranza: un 60% esatto non deve cadere per un arrotondamento. */
export function entroIlTetto(valoreStima: number, offertaMinima: number): boolean {
  return valoreStima - offertaMinima <= valoreStima * RIBASSO_MASSIMO + 0.005;
}

/** L'asta può entrare nella classifica: ha i due importi, l'offerta minima è sotto la stima, il ribasso non supera il 60%
 *  e non c'è nessun segnale di dato sbagliato. */
export function ammessaAiRibassi(d: DatiRibasso): boolean {
  const stima = d.valoreStima ?? 0, off = d.offertaMinima ?? 0;
  return stima > 0 && off > 0 && off < stima && entroIlTetto(stima, off) && motiviEsclusione(d).length === 0;
}

/** Quanti lotti in vendita ha ogni procedura (tribunale, numero, anno), contati sulle aste che si esportano. */
export function lottiPerProcedura(righe: { tribunale: string | null; procedura: string | null; anno_procedura: number | null }[]): (r: (typeof righe)[number]) => number {
  const chiave = (r: (typeof righe)[number]) => (r.tribunale && r.procedura ? `${r.tribunale}|${r.procedura}|${r.anno_procedura ?? ""}` : null);
  const conta = new Map<string, number>();
  for (const r of righe) {
    const k = chiave(r);
    if (k) conta.set(k, (conta.get(k) ?? 0) + 1);
  }
  return (r) => {
    const k = chiave(r);
    return k ? (conta.get(k) ?? 1) : 1;
  };
}
