/**
 * «Storia dei ribassi» (Daniele, 21/12/2026): la voce con il lucchetto nella pagina di un'asta esce solo se la Scheda
 * Analisi di quell'asta avrà davvero la sezione, e solo se il prezzo base è sceso.
 *
 * La regola è la stessa del servizio (repo asteonline-abbinamento, consegna.storia_vendita_db e scheda.storia_vendita):
 * avvisi precedenti dello stesso lotto (tribunale, registro, procedura, anno, numero di lotto) con la vendita già passata.
 * Nel dubbio niente voce: comune diverso, due avvisi lo stesso giorno, prezzo mancante, prezzo base che risale.
 * Sono dati degli avvisi di vendita, pubblici: nessun dato della perizia.
 */
export interface Precedente {
  /** giorno della vendita, YYYY-MM-DD */
  d: string | null;
  /** prezzo base */
  b: number | string | null;
  /** stesso comune dell'asta di oggi */
  c: boolean | null;
}

export function sqlPrecedenti(inVendita: string): string {
  return `select a.id_annuncio, a.prezzo_base, to_char(a.data_ora_vendita, 'YYYY-MM-DD') giorno,
            jsonb_agg(jsonb_build_object('d', to_char(b.data_ora_vendita, 'YYYY-MM-DD'), 'b', b.prezzo_base,
                                         'c', b.cod_comune is not distinct from a.cod_comune) order by b.data_ora_vendita) prec
     from aste a
     join aste b on b.cod_tribunale = a.cod_tribunale and b.registro is not distinct from a.registro
                and b.procedura = a.procedura and b.anno_procedura = a.anno_procedura
                and b.numero_lotto is not distinct from a.numero_lotto and b.id_annuncio <> a.id_annuncio
                and b.data_ora_vendita < a.data_ora_vendita
                and b.data_ora_vendita < (now() at time zone 'Europe/Rome')
     where ${inVendita} and a.data_ora_vendita >= (now() at time zone 'Europe/Rome')
     group by a.id_annuncio, a.prezzo_base, a.data_ora_vendita`;
}

const numero = (x: unknown): number | null => {
  const n = typeof x === "number" ? x : typeof x === "string" && x.trim() !== "" ? Number(x) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** true solo se la Scheda Analisi avrà la «Storia della vendita» e il prezzo base di oggi è più basso del primo avviso. */
export function haRibassi(precedenti: unknown, baseOggi: unknown, giornoOggi: unknown): boolean {
  const base = numero(baseOggi);
  if (!Array.isArray(precedenti) || !precedenti.length || base == null || typeof giornoOggi !== "string" || !giornoOggi) return false;
  const righe = precedenti as Precedente[];
  if (righe.some((r) => !r || typeof r !== "object" || r.c !== true || typeof r.d !== "string" || !r.d || numero(r.b) == null)) return false;
  const ordinate = [...righe].sort((x, y) => String(x.d).localeCompare(String(y.d)));
  const giorni = ordinate.map((r) => String(r.d).slice(0, 10));
  if (new Set(giorni).size !== giorni.length || giorni[giorni.length - 1] >= giornoOggi.slice(0, 10)) return false;
  const prezzi = [...ordinate.map((r) => numero(r.b)!), base];
  for (let i = 1; i < prezzi.length; i++) if (prezzi[i] > prezzi[i - 1]) return false; // il prezzo base non risale
  return prezzi[0] > base;
}

/**
 * Le aste in vendita che hanno una storia di ribassi. Lettura a parte e tollerante, come per le planimetrie: se fallisce
 * l'insieme è vuoto, la voce resta spenta e il giro del sito non si ferma.
 */
export async function asteConRibassi(
  q: (sql: string) => Promise<{ id_annuncio: unknown; prezzo_base: unknown; giorno: unknown; prec: unknown }[]>,
  inVendita: string,
): Promise<Set<string>> {
  try {
    const righe = await q(sqlPrecedenti(inVendita));
    return new Set(righe.filter((r) => haRibassi(r.prec, r.prezzo_base, r.giorno)).map((r) => String(r.id_annuncio)));
  } catch (err) {
    console.warn(`   ⚠️  storia dei ribassi non letta (${err instanceof Error ? err.message : err}): voce spenta per questo giro`);
    return new Set();
  }
}
