/**
 * Di quale lotto sono le foto di un PDF? (Daniele, 29/12/2026, interruttore C, punto B1)
 *
 * Lo stesso PDF di foto compare spesso in più aste (4679174 e 4679220 hanno lo stesso «FOTO IMMOBILI VIA CANALI.pdf»,
 * 102 foto, in 7 lotti della stessa procedura) oppure riguarda più lotti. Le foto entrano nella galleria di un'asta
 * solo se il lotto è certo: dal nome del file, dalla didascalia delle pagine o perché la procedura ha un solo lotto e il
 * file non è in altre aste. Altrimenti si fermano «da guardare»: nessuna va online da sola.
 *
 * Parti senza database né Drive, provate nei test.
 */

/** Numero di un lotto scritto in un testo («2», «02», «Lotto n. 2», «LOTTO 2 bis» → 2). */
export function numeroLotto(v: string | number | null | undefined): number | null {
  const m = /\d+/.exec(String(v ?? ""));
  return m ? Number(m[0]) : null;
}

const RX_LOTTI = /(?<![a-z])lott[oi][\s_.\-]*(?:n(?:r|um)?\.?[\s_]*°?[\s_]*|numero[\s_]*)?((?:\d{1,3}(?:[\s_]*(?:,|e|-|\/|\+|ed|y)[\s_]*)?)+)/gi;

/** I lotti nominati in un testo («lotto 1», «lotti 1 e 2», «LOTTO N. 3»), in ordine, senza ripetizioni. */
const PAROLE = ["uno", "due", "tre", "quattro", "cinque", "sei", "sette", "otto", "nove", "dieci"];
const ORDINALI = ["primo", "secondo", "terzo", "quarto", "quinto", "sesto", "settimo", "ottavo", "nono", "decimo"];
const RX_PAROLA = new RegExp(`(?<![a-z])(lott[oi][\\s_.\\-]*(?:n\\.?\\s*)?)(${[...PAROLE, ...ORDINALI].join("|")})(?![a-z])`, "gi");

export function lottiNelTesto(testo: string): number[] {
  const out: number[] = [];
  // «Lotto Due», «lotto primo» → «lotto 2», «lotto 1»
  const t = testo.replace(RX_PAROLA, (_, l: string, w: string) => `${l}${(PAROLE.indexOf(w.toLowerCase()) + 1 || ORDINALI.indexOf(w.toLowerCase()) + 1)}`);
  for (const m of t.matchAll(RX_LOTTI)) {
    for (const n of m[1].match(/\d{1,3}/g) ?? []) {
      const k = Number(n);
      if (k > 0 && k < 200 && !out.includes(k)) out.push(k);
    }
  }
  return out;
}

export interface LottoPdf {
  /** «certo»: tutte le pagine sono dell'asta; «pagine»: solo `pagine`; «incerto»: nessuna, foto da guardare. */
  esito: "certo" | "pagine" | "incerto";
  /** Con esito «pagine»: le pagine del lotto dell'asta (da 1). */
  pagine?: number[];
  motivo: string;
}

/**
 * Decide di quale lotto è il PDF.
 *  - `nome`: nome del file; `testi`: testo di ogni pagina (didascalie, intestazioni), da immaginiPdf;
 *  - `lottoAsta`: numero_lotto dell'asta; `lottiProcedura`: aste della stessa procedura in vendita (lei compresa);
 *  - `asteStessoFile`: aste che hanno lo stesso file (stessa impronta sha256), lei compresa.
 */
export function lottoDelPdf(o: {
  nome: string;
  testi: Map<number, string>;
  lottoAsta: string | null;
  lottiProcedura: number;
  asteStessoFile: number;
}): LottoPdf {
  const mio = numeroLotto(o.lottoAsta);
  const nelNome = lottiNelTesto(o.nome);
  if (mio != null && nelNome.length === 1 && nelNome[0] === mio) return { esito: "certo", motivo: `il nome del file dice lotto ${mio}` };
  // «LOTTO UNICO»: la procedura vende un solo immobile. Le altre aste della stessa procedura con lo stesso file sono
  // annunci dello stesso lotto (nuovo esperimento di vendita), quindi le foto sono comunque di questo immobile.
  if (/unico/i.test(o.lottoAsta ?? "") && !nelNome.length) return { esito: "certo", motivo: "lotto unico della procedura" };
  const solo = o.asteStessoFile <= 1 && o.lottiProcedura <= 1;
  if (solo && !nelNome.length) return { esito: "certo", motivo: "procedura con un solo lotto in vendita e file solo in questa asta" };

  // didascalie: ogni pagina appartiene all'ultimo lotto nominato da lì in su (le intestazioni «LOTTO 2» aprono una sezione)
  const pagine = [...o.testi.keys()].sort((a, b) => a - b);
  let corrente: number[] | null = null;
  const delMio: number[] = [];
  let conLotto = 0;
  for (const p of pagine) {
    const qui = lottiNelTesto(o.testi.get(p) ?? "");
    if (qui.length) corrente = qui;
    if (corrente) conLotto++;
    if (mio != null && corrente?.length === 1 && corrente[0] === mio) delMio.push(p);
  }
  if (delMio.length) return { esito: "pagine", pagine: delMio, motivo: `didascalie: ${delMio.length} pagine del lotto ${mio}` };
  const perche =
    o.asteStessoFile > 1
      ? `lo stesso file è in ${o.asteStessoFile} aste`
      : nelNome.length
        ? `il nome del file dice lott${nelNome.length > 1 ? "i" : "o"} ${nelNome.join(", ")}${mio != null ? `, l'asta è il lotto ${mio}` : ""}`
        : `la procedura ha ${o.lottiProcedura} lotti in vendita e il nome non dice quale`;
  return { esito: "incerto", motivo: `${perche}${conLotto ? "; le didascalie non nominano questo lotto" : "; nessuna didascalia con il lotto"}` };
}
