/**
 * Lettura di una scheda pubblica di Fallco Aste (fallcoaste.it), uno dei siti di pubblicità
 * indicati dal PVP. Ne prendiamo solo la perizia e le foto dell'immobile.
 */
export interface DocFallco {
  etichetta: string; // es. "Perizia beni"
  nome: string; // es. "PERIZIA.pdf"
  url: string;
  id: number; // numero del file sul CDN di Fallco
}
export interface SchedaFallco {
  documenti: DocFallco[];
  perizie: DocFallco[];
  foto: { url: string; id: number }[];
}

const CDN = /^https:\/\/[a-z0-9]+\.cloudfront\.net\/[\d/]+\/(\d+)\.(pdf|jpe?g|png|webp)$/i;

/** Accetta solo indirizzi di fallcoaste.it (anche sottodomini). */
export function eUrlFallco(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && (u.hostname === "fallcoaste.it" || u.hostname.endsWith(".fallcoaste.it"));
  } catch {
    return false;
  }
}

const decodifica = (s: string) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .trim();

export function eDocPerizia(d: Pick<DocFallco, "etichetta" | "nome">): boolean {
  return /perizi|stima/i.test(d.etichetta) || /perizi|stima|\bctu\b/i.test(d.nome);
}

export function leggiSchedaFallco(html: string): SchedaFallco {
  const documenti = new Map<number, DocFallco>();
  const reDoc = /<p[^>]*font-weight-bold[^>]*>\s*([^<]+?)\s*:?\s*<\/p>\s*<a\b([^>]*)>/gi;
  for (const m of html.matchAll(reDoc)) {
    const attr = m[2];
    const href = attr.match(/href="([^"]+)"/i)?.[1];
    const c = href?.match(CDN);
    if (!href || !c || c[2].toLowerCase() !== "pdf") continue;
    const nome = decodifica(attr.match(/title="([^"]*)"/i)?.[1] ?? `${c[1]}.pdf`);
    documenti.set(Number(c[1]), { etichetta: decodifica(m[1]).replace(/:$/, ""), nome, url: href, id: Number(c[1]) });
  }
  // galleria dell'immobile: <figure class="item img-container …" data-src="…jpg">
  const foto = new Map<number, string>();
  for (const m of html.matchAll(/<figure[^>]*class="[^"]*img-container[^"]*"[^>]*data-src="([^"]+)"/gi)) {
    const c = m[1].match(CDN);
    if (c && c[2].toLowerCase() !== "pdf") foto.set(Number(c[1]), m[1]);
  }
  const docs = [...documenti.values()];
  return { documenti: docs, perizie: docs.filter(eDocPerizia), foto: [...foto].map(([id, url]) => ({ id, url })) };
}
