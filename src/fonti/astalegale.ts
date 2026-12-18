/**
 * Foto dalle schede di www.astalegale.net, con la sessione PRO (contratto: acquisizione e pubblicazione delle foto,
 * confermato da Daniele il 17/12/2026). Qui solo le regole pure (indirizzi, foto, blocchi): la lettura delle pagine
 * è in src/foto-astalegale.ts, dal Chrome dedicato del servizio.
 *
 * ATTENZIONE: la struttura della scheda non è ancora stata vista (prima prova da fare). Il riconoscimento delle foto
 * è prudente e generico; la prova di sola lettura stampa gli indirizzi trovati per controllarli a mano.
 */
export const PORTALE_AL = "astalegale.net";
export const SITO_AL = "astalegale";          // valore di fonti_esterne.sito e immagini.fonte
export const HOST_AL = "www.astalegale.net";

/** Solo schede su https://www.astalegale.net/Aste/... (né altri host, né altri siti del gruppo). */
export function eUrlAstalegale(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === HOST_AL && /^\/Aste\//i.test(u.pathname);
  } catch {
    return false;
  }
}

/** Blocco, captcha o avviso di uso eccessivo: ci si ferma e l'interruttore si spegne. */
export const RX_BLOCCO_AL = new RegExp(
  [
    "captcha", "recaptcha", "hcaptcha", "cf-chl", "cloudflare",
    "verifica (che sei|di essere) (un )?(essere )?umano", "are you (a )?(robot|human)",
    "troppe richieste", "too many requests", "rate limit",
    "uso (eccessivo|anomalo|improprio)", "utilizzo (eccessivo|anomalo|improprio)", "traffico (anomalo|sospetto)",
    "limite (giornaliero |orario )?(di )?(consultazion\\w+|richieste|visualizzazion\\w+|accessi|download)\\s+(raggiunto|superato)",
    "accesso (temporaneamente )?(bloccato|sospeso|negato|limitato)", "account (bloccato|sospeso|limitato)", "access denied",
  ].join("|"),
  "i",
);

export type EsitoPagina =
  | { tipo: "ok" }
  | { tipo: "blocco"; motivo: string }
  | { tipo: "senza_sessione" }
  | { tipo: "non_trovata"; motivo: string };

/** Classifica la pagina letta dal Chrome. `password` = nella pagina c'è un campo password visibile (modulo di accesso). */
export function classificaPagina(p: { status: number | null; url: string; titolo: string; testo: string; password: boolean }): EsitoPagina {
  if (p.status === 401 || p.status === 403 || p.status === 429) return { tipo: "blocco", motivo: `HTTP ${p.status}` };
  const inizio = `${p.titolo}\n${p.testo.slice(0, 4000)}`;
  const m = RX_BLOCCO_AL.exec(inizio);
  if (m) return { tipo: "blocco", motivo: `la pagina dice «${m[0]}»` };
  if (p.password || /\/(account\/)?(login|accedi)\b/i.test(new URL(p.url, "https://" + HOST_AL).pathname)) return { tipo: "senza_sessione" };
  if (p.status === 404 || p.status === 410) return { tipo: "non_trovata", motivo: `HTTP ${p.status}` };
  if (!eUrlAstalegale(p.url)) return { tipo: "non_trovata", motivo: `rimandato a ${p.url.slice(0, 120)}` };
  return { tipo: "ok" };
}

/** Un'immagine trovata nella pagina dal Chrome (vedi ESTRAI_CANDIDATI). */
export type Candidato = { u: string; w: number; h: number; galleria: boolean; daLink: boolean };

const RX_NON_FOTO = /logo|icon|sprite|banner|placeholder|avatar|social|flag|bandier|marker|loader|spinner|pixel|tracking|favicon|captcha|badge|qrcode|\.svg|\.gif/i;
const RX_EST_FOTO = /\.(jpe?g|png|webp)(\?|$)/i;

/**
 * Le foto della scheda tra le immagini della pagina: solo https e jpg/png/webp, niente loghi e icone, niente miniature
 * piccole; se ci sono immagini dentro una galleria si tengono solo quelle. Senza doppioni, nell'ordine della pagina.
 */
/**
 * Le foto degli immobili su astalegale stanno solo su documents.astalegale.net (/images/… e /file/…). Il resto della
 * pagina (banner «Astalegale PRO» in /api/media, avatar del chatbot in /_nuxt, riquadri della mappa OpenStreetMap)
 * non sono foto: la prova del 18/12 le contava in 128 aste su 295.
 */
export function eFotoAstalegale(indirizzo: string): boolean {
  try {
    const u = new URL(indirizzo);
    return u.protocol === "https:" && u.hostname === "documents.astalegale.net" && /^\/(images|file)\//.test(u.pathname);
  } catch {
    return false;
  }
}

/**
 * Versione grande della foto (18/12): le schede mostrano foto rimpicciolite da documents.astalegale.net/images/…
 * con parametri di ridimensionamento (w, h, zl, format). Senza quei parametri il server dà la foto intera.
 * Gli altri indirizzi restano come sono.
 */
export function fotoGrande(indirizzo: string): string {
  let u: URL;
  try {
    u = new URL(indirizzo);
  } catch {
    return indirizzo;
  }
  if (!eFotoAstalegale(indirizzo)) return indirizzo;
  for (const k of ["w", "h", "zl", "format"]) u.searchParams.delete(k);
  return u.toString();
}

/** Planimetria, non foto (Daniele, 18/12): si conta a parte e non va mai nella galleria delle foto. */
export const RX_PLANIMETRIA = /planimetri|pianta[-_ ]|piantina/i;
export function ePlanimetria(indirizzo: string): boolean {
  try {
    return RX_PLANIMETRIA.test(decodeURIComponent(new URL(indirizzo).pathname));
  } catch {
    return RX_PLANIMETRIA.test(indirizzo);
  }
}

export function fotoDaCandidati(candidati: Candidato[]): string[] {
  const buone = candidati.filter((c) => {
    let u: URL;
    try {
      u = new URL(c.u);
    } catch {
      return false;
    }
    if (u.protocol !== "https:") return false;
    if (!eFotoAstalegale(c.u)) return false;          // solo documents.astalegale.net (18/12)
    if (RX_NON_FOTO.test(u.pathname)) return false;
    if (!RX_EST_FOTO.test(u.pathname + u.search) && !(c.w >= 300 && c.h >= 200)) return false;
    if (c.w > 0 && c.h > 0 && (c.w < 200 || c.h < 150) && !c.daLink) return false;   // miniature e icone già disegnate
    return true;
  });
  const scelte = buone.some((c) => c.galleria) ? buone.filter((c) => c.galleria) : buone;
  const viste = new Set<string>();
  const out: string[] = [];
  for (const c of scelte) {
    const u = new URL(c.u);
    const chiave = u.origin + u.pathname;
    if (viste.has(chiave)) continue;
    viste.add(chiave);
    out.push(fotoGrande(u.toString()));
  }
  return out;
}

/** Codice JavaScript eseguito nella pagina: titolo, testo, campo password e tutte le immagini candidate. */
export const ESTRAI_CANDIDATI = `(() => {
  const galleria = (el) => !!el.closest('[class*="galler" i],[class*="carousel" i],[class*="swiper" i],[class*="slider" i],[class*="foto" i],[class*="photo" i],[class*="lightbox" i],[class*="fancybox" i],[id*="galler" i],[id*="foto" i]');
  const assoluto = (s) => { try { return new URL(s, location.href).href } catch { return '' } };
  const out = [];
  for (const img of document.querySelectorAll('img')) {
    const srcset = (img.getAttribute('srcset') || img.getAttribute('data-srcset') || '').split(',').map(x => x.trim().split(' ')[0]).filter(Boolean);
    const sorgenti = [img.currentSrc, img.getAttribute('src'), img.getAttribute('data-src'), img.getAttribute('data-lazy'), img.getAttribute('data-original'), img.getAttribute('data-full'), srcset[srcset.length - 1]];
    for (const s of sorgenti) if (s && !s.startsWith('data:')) out.push({ u: assoluto(s), w: img.naturalWidth || 0, h: img.naturalHeight || 0, galleria: galleria(img), daLink: false });
  }
  for (const a of document.querySelectorAll('a[href]')) {
    const h = a.getAttribute('href') || '';
    if (/\\.(jpe?g|png|webp)(\\?|$)/i.test(h)) out.push({ u: assoluto(h), w: 0, h: 0, galleria: galleria(a), daLink: true });
  }
  return { url: location.href, titolo: document.title, testo: document.body ? document.body.innerText.slice(0, 6000) : '',
           // solo un campo password VISIBILE: la pagina di astalegale ne ha sempre uno nascosto (modulo di accesso a
           // scomparsa), anche con la sessione PRO aperta (18/12)
           password: [...document.querySelectorAll('input[type="password"]')].some(e => { const r = e.getBoundingClientRect(); const st = getComputedStyle(e);
             return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none'; }), candidati: out };
})()`;

/**
 * Numero d'ordine in `immagini` (integer): sopra PVP (< 2·10^7), Fallco (~1,8·10^8) e Aste Giudiziarie (< 2·10^9).
 * 2,1·10^9 + n, con n < 100: unico per asta (la chiave è id_annuncio + ordine).
 */
export function ordineFotoAl(n: number): number {
  return 2_100_000_000 + Math.min(Math.max(0, Math.floor(n)), 99);
}
