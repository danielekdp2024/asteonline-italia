/**
 * Foto dalle schede di www.astalegale.net, con la sessione PRO (contratto: acquisizione e pubblicazione delle foto,
 * confermato da Daniele il 17/12/2026). Qui solo le regole pure (indirizzi, foto, blocchi): la lettura delle pagine
 * è in src/foto-astalegale.ts, dal Chrome dedicato del servizio.
 *
 * Struttura della scheda letta il 19/12 (asta 4645771): vedi ESTRAI_SCHEDA_AL. Prove di sola lettura su 5 e 295 aste
 * il 19/12 (foto trovate = dichiarate ovunque).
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
export type Candidato = { u: string; w: number; h: number; galleria: boolean; daLink: boolean; testo?: string };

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

/**
 * Planimetria, non foto (Daniele, 18/12): si conta a parte e non va mai nella galleria delle foto. Gli indirizzi di
 * astalegale sono codici (…/2518288-C): la si riconosce dal testo che la pagina mette sull'immagine (testo
 * alternativo, titolo, didascalia) e, se c'è, dal nome del file (19/12).
 */
export const RX_PLANIMETRIA = /planimetri|pianta[-_ ]|piantina|\bpianta\b|floor ?plan/i;
export function ePlanimetria(indirizzo: string): boolean {
  try {
    return RX_PLANIMETRIA.test(decodeURIComponent(new URL(indirizzo).pathname));
  } catch {
    return RX_PLANIMETRIA.test(indirizzo);
  }
}

export type Planimetria = { u: string; testo: string; da: "testo" | "indirizzo" };

/**
 * Foto e planimetrie della scheda, separate (19/12). Il testo di un'immagine è l'unione di tutti i testi trovati per
 * lo stesso indirizzo nella pagina (l'immagine e il link che la apre possono averne uno ciascuno).
 */
export function immaginiDaCandidati(candidati: Candidato[]): { foto: string[]; planimetrie: Planimetria[] } {
  const chiave = (x: string) => {
    try {
      const u = new URL(x);
      return u.origin + u.pathname;
    } catch {
      return x;
    }
  };
  const testi = new Map<string, Set<string>>();
  for (const c of candidati) {
    if (!c.testo) continue;
    const k = chiave(c.u);
    if (!testi.has(k)) testi.set(k, new Set());
    for (const t of c.testo.split(" | ")) if (t.trim()) testi.get(k)!.add(t.trim());
  }
  const testoDi = (u: string) => [...(testi.get(chiave(u)) ?? [])].join(" | ").slice(0, 300);
  const planimetrie: Planimetria[] = [];
  const foto: string[] = [];
  const vistePl = new Set<string>();
  // le planimetrie si cercano fra tutte le immagini buone, anche fuori dalla galleria
  for (const u of fotoDaCandidati(candidati, false)) {
    const t = testoDi(u);
    const da = RX_PLANIMETRIA.test(t) ? "testo" : ePlanimetria(u) ? "indirizzo" : null;
    if (da && !vistePl.has(chiave(u))) {
      vistePl.add(chiave(u));
      planimetrie.push({ u, testo: t, da });
    }
  }
  for (const u of fotoDaCandidati(candidati)) if (!vistePl.has(chiave(u))) foto.push(u);
  return { foto, planimetrie };
}

export function fotoDaCandidati(candidati: Candidato[], soloGalleria = true): string[] {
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
  const scelte = soloGalleria && buone.some((c) => c.galleria) ? buone.filter((c) => c.galleria) : buone;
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
  // testo che la pagina mette sull'immagine: testo alternativo, titolo, didascalia, link che la apre (19/12, planimetrie)
  const testoDi = (el) => {
    const parti = [];
    const attr = (e) => { if (e) for (const n of ['alt', 'title', 'aria-label', 'data-caption', 'data-title', 'data-sub-html', 'download']) parti.push(e.getAttribute(n)); };
    attr(el); attr(el.closest('a'));
    const fig = el.closest('figure'); if (fig) { const fc = fig.querySelector('figcaption'); if (fc) parti.push(fc.innerText); }
    const box = el.closest('[class*="slide" i],[class*="item" i],[class*="card" i],li');
    if (box) for (const d of box.querySelectorAll('[class*="caption" i],[class*="didascal" i],[class*="descri" i],[class*="title" i],[class*="nome" i]')) parti.push(d.innerText);
    return [...new Set(parti.filter(Boolean).map(x => String(x).replace(/\\s+/g, ' ').trim()).filter(x => x && x.length < 200))].join(' | ').slice(0, 300);
  };
  const out = [];
  for (const img of document.querySelectorAll('img')) {
    const srcset = (img.getAttribute('srcset') || img.getAttribute('data-srcset') || '').split(',').map(x => x.trim().split(' ')[0]).filter(Boolean);
    const sorgenti = [img.currentSrc, img.getAttribute('src'), img.getAttribute('data-src'), img.getAttribute('data-lazy'), img.getAttribute('data-original'), img.getAttribute('data-full'), srcset[srcset.length - 1]];
    const t = testoDi(img);
    for (const s of sorgenti) if (s && !s.startsWith('data:')) out.push({ u: assoluto(s), w: img.naturalWidth || 0, h: img.naturalHeight || 0, galleria: galleria(img), daLink: false, testo: t });
  }
  for (const a of document.querySelectorAll('a[href]')) {
    const h = a.getAttribute('href') || '';
    if (/\\.(jpe?g|png|webp)(\\?|$)/i.test(h) || /documents\\.astalegale\\.net\\/(images|file)\\//.test(h)) out.push({ u: assoluto(h), w: 0, h: 0, galleria: galleria(a), daLink: true, testo: testoDi(a) });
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

/** Numero d'ordine delle planimetrie-immagine in `immagini` (tipo 'planimetria'): subito dopo le foto, mai insieme. */
export function ordinePlanimetriaAl(n: number): number {
  return 2_100_000_100 + Math.min(Math.max(0, Math.floor(n)), 99);
}

/**
 * Id (negativo) di un file astalegale in `allegati` e nel nome su Drive: -(3·10^15 + asta·1000 + k), k = 0…199
 * (foto 1–99, planimetrie 100–199). Unico per asta e lontano da Fallco (~ -1,8·10^12); sotto 2^53.
 */
export function idFileAl(idAnnuncio: number, ordine: number): number {
  return -(3_000_000_000_000_000 + idAnnuncio * 1000 + (ordine - 2_100_000_000));
}

/** Foto salvate al massimo per asta (Daniele, 19/12): le stesse 8 che il sito mostra. */
export const FOTO_PER_ASTA_AL = 8;

/**
 * Foto «piccola» (Daniele, 19/12): sotto gli 800 px di larghezza. Prima si cerca la versione grande: è l'indirizzo
 * senza w/h/zl/format (fotoGrande), cioè il file originale che astalegale conserva; nei dati della scheda ogni foto ha un
 * solo indirizzo (controllato il 19/12 su 4648367 e 4648481: 360×800 anche senza parametri). Se anche quella è sotto gli
 * 800 px, la foto si salva col segno «piccola» (immagini.piccola, 0028) e non va nella galleria del sito.
 */
export const LARGHEZZA_MIN_AL = 800;
export const ePiccolaAl = (larghezza: number | undefined) => !larghezza || larghezza < LARGHEZZA_MIN_AL;

/** Che file è, dai primi byte (non dal nome né dalle intestazioni). */
export type TipoFile = "jpg" | "png" | "webp" | "pdf" | "html" | "altro";
export function tipoFile(b: Buffer): TipoFile {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (b.length >= 12 && b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP") return "webp";
  // %PDF può essere preceduto da qualche byte (ammesso dalle specifiche): si cerca nei primi 1024
  if (b.subarray(0, 1024).includes(Buffer.from("%PDF-"))) return "pdf";
  if (/^\s*(<!doctype html|<html|<head|<body)/i.test(b.subarray(0, 512).toString("latin1"))) return "html";
  return "altro";
}
export const eImmagineAl = (t: TipoFile) => t === "jpg" || t === "png" || t === "webp";

/**
 * Esito di un file letto dalla scheda: si salva, si salta (tolto o non immagine), oppure ci si ferma (blocco, sessione
 * PRO caduta: al posto del file arriva una pagina). Mai ritentativi.
 */
export function esitoFile(status: number | null, b: Buffer): { tipo: "ok"; file: TipoFile } | { tipo: "salta"; motivo: string } | { tipo: "blocco"; motivo: string } | { tipo: "senza_sessione" } {
  if (status === 401 || status === 403 || status === 429) return { tipo: "blocco", motivo: `HTTP ${status} su un file` };
  if (status !== 200) return { tipo: "salta", motivo: `HTTP ${status ?? "?"}` };
  const f = tipoFile(b);
  if (f === "html") {
    const testo = b.subarray(0, 20000).toString("utf8");
    const m = RX_BLOCCO_AL.exec(testo);
    if (m) return { tipo: "blocco", motivo: `al posto del file la pagina dice «${m[0]}»` };
    if (/type=["']?password|\/(account\/)?(login|accedi)\b/i.test(testo)) return { tipo: "senza_sessione" };
    return { tipo: "salta", motivo: "pagina al posto del file" };
  }
  if (f === "altro") return { tipo: "salta", motivo: "file non riconosciuto" };
  return { tipo: "ok", file: f };
}

/**
 * Scheda astalegale (19/12, lettura della 4645771). La pagina ha tre sezioni:
 * - «Foto»: galleria di documents.astalegale.net/images/… in uno slider «virtuale» (in pagina ci sono solo 3 foto e
 *   4 miniature, il contatore «1 / N» e il testo alternativo «Foto N» dicono quante sono in tutto);
 * - «Planimetria»: immagini di documents.astalegale.net/file/… in un secondo slider;
 * - «Documenti»: elenco di allegati scaricabili (/file/…?cd=true) con il nome (Avviso di Vendita, Ordinanza, Perizia,
 *   Documento con foto…): non si prendono e non contano come immagini, tranne quelli col nome «planimetria».
 * L'elenco completo della galleria si cerca nei dati dello slider dentro la pagina (nessuna richiesta in più).
 */
export const ESTRAI_SCHEDA_AL = `(() => {
  const base = (s) => { try { const u = new URL(s, location.href); return u.origin + u.pathname } catch { return '' } };
  const RXI = /https:\\/\\/documents\\.astalegale\\.net\\/images\\/0\\/[0-9a-f]{32}\\/[0-9A-Za-z_-]+/g;
  const pulisci = (t) => (t || '').replace(/\\s+/g, ' ').trim();
  // sezione di un elemento: risalendo, il primo titolo o pulsante di scheda che lo precede
  const sezione = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const pane = e.getAttribute && (e.getAttribute('aria-labelledby') || (e.id && document.querySelector('[aria-controls="' + e.id + '"],[data-bs-target="#' + e.id + '"],[href="#' + e.id + '"]') && e.id));
      if (pane) { const t = document.getElementById(e.getAttribute('aria-labelledby')) || document.querySelector('[aria-controls="' + e.id + '"],[data-bs-target="#' + e.id + '"],[href="#' + e.id + '"]'); if (t) return pulisci(t.innerText).slice(0, 60); }
      for (let p = e.previousElementSibling, k = 0; p && k < 3; p = p.previousElementSibling, k++) {
        const t = pulisci(p.innerText);
        if (/^(h[1-6]|button)$/i.test(p.tagName) || (t && t.length < 40 && /foto|planimetr|document/i.test(t))) return t.slice(0, 60);
      }
    }
    return '';
  };
  const contatore = (el) => { for (let e = el; e && e !== document.body; e = e.parentElement) { const m = pulisci(e.innerText).match(/^\\d+ \\/ (\\d+)$/); if (m) return Number(m[1]); } return null; };
  // galleria
  const imgG = [...document.querySelectorAll('img')].filter(i => /documents\\.astalegale\\.net\\/images\\//.test(i.currentSrc || i.src));
  const inPagina = [...new Set(imgG.map(i => base(i.currentSrc || i.src)))];
  let dichiarate = imgG.length ? contatore(imgG[0]) : null;
  const daAlt = Math.max(0, ...imgG.map(i => { const m = (i.alt || '').match(/^Foto (\\d+)$/); return m ? Number(m[1]) : 0 }));
  if (!dichiarate && daAlt) dichiarate = daAlt;
  // elenco completo: dati dei componenti Vue sopra lo slider (nessuna richiesta in più)
  const dalloSlider = new Set(); let fonte = '';
  try {
    const visti = new WeakSet(); let passi = 0;
    const scan = (v, d) => {
      if (passi++ > 200000 || d > 8 || v == null) return;
      if (typeof v === 'string') { for (const m of v.match(RXI) || []) dalloSlider.add(m); return; }
      if (typeof v !== 'object' || visti.has(v) || v instanceof Node || v === window) return;
      visti.add(v);
      for (const k of Object.keys(v).slice(0, 500)) { if (k === 'parent' || k === 'root' || k === 'appContext' || k === 'vnode' || k === 'subTree') continue; try { scan(v[k], d + 1) } catch {} }
    };
    const sw = imgG.length ? imgG[0].closest('.swiper') : null;
    let c = sw && (sw.__vueParentComponent || (sw.parentElement && sw.parentElement.__vueParentComponent));
    for (let k = 0; c && k < 6 && dalloSlider.size < 2; k++, c = c.parent) { scan(c.props, 0); scan(c.setupState, 0); scan(c.data, 0); }
    if (dalloSlider.size) fonte = 'dati dello slider';
    if (sw && sw.swiper && sw.swiper.virtual && Array.isArray(sw.swiper.virtual.slides)) { scan(sw.swiper.virtual.slides, 0); fonte = fonte || 'slider'; }
  } catch (e) { fonte = 'errore: ' + e }
  // ordine della galleria: quello dei dati dello slider quando li contengono tutte (in pagina ce ne sono solo 3, a rotazione)
  const trovate = inPagina.every(u => dalloSlider.has(u)) && dalloSlider.size ? [...dalloSlider] : [...new Set([...inPagina, ...dalloSlider])];
  // planimetrie e altri allegati
  const imgF = [...document.querySelectorAll('img')].filter(i => /documents\\.astalegale\\.net\\/file\\//.test(i.currentSrc || i.src));
  const planimetrie = []; const vistiP = new Set();
  for (const i of imgF) { const u = base(i.currentSrc || i.src); if (vistiP.has(u)) continue; vistiP.add(u); planimetrie.push({ u, sezione: sezione(i), dichiarate: contatore(i) }); }
  const allegati = []; const vistiA = new Set();
  for (const a of document.querySelectorAll('a[href*="documents.astalegale.net/file/"]')) {
    const u = base(a.href); if (vistiA.has(u)) continue; vistiA.add(u);
    const voce = a.closest('.list-group-item, li') || a.parentElement;
    // indizi sul tipo di file, senza richieste: icone, attributi del link, nome del file se scritto in pagina
    const indizi = [a.getAttribute('download'), a.getAttribute('type'), a.getAttribute('title'), ...[...(voce || a).querySelectorAll('i,svg,img,span,use')].map(x => [x.getAttribute('class'), x.getAttribute('href'), x.getAttribute('xlink:href'), x.getAttribute('src'), x.getAttribute('alt')].join(' '))].filter(Boolean).join(' ').replace(/\\s+/g, ' ').slice(0, 300);
    allegati.push({ u, nome: pulisci(voce ? voce.innerText : a.innerText).replace(/\\s*\\(.*?\\)\\s*$/, '').slice(0, 80), indizi });
  }
  const api = performance.getEntriesByType('resource').map(r => r.name).filter(n => /\\/api\\//.test(n) && !/media\\/file/.test(n)).slice(0, 30);
  return { galleria: { dichiarate, inPagina: inPagina.length, trovate, fonte }, planimetrie, allegati, api };
})()`;

export type SchedaAL = {
  galleria: { dichiarate: number | null; inPagina: number; trovate: string[]; fonte: string };
  planimetrie: { u: string; sezione: string; dichiarate: number | null }[];
  allegati: { u: string; nome: string; indizi?: string }[];
  api: string[];
};

/** Planimetrie: immagini /file/ della sezione «Planimetria» e allegati il cui nome dice planimetria. Il resto si ignora. */
export function dividiSchedaAL(s: SchedaAL) {
  type Tipo = "immagine" | "pdf" | "sconosciuto";
  const pl = new Map<string, { u: string; da: string; tipo: Tipo }>();
  // la sezione «Planimetria» le mostra come immagini nella pagina
  for (const p of s.planimetrie) if (RX_PLANIMETRIA.test(p.sezione)) pl.set(p.u, { u: p.u, da: `sezione «${p.sezione}»`, tipo: "immagine" });
  for (const a of s.allegati) {
    if (!RX_PLANIMETRIA.test(a.nome) || pl.has(a.u)) continue;
    const i = a.indizi ?? "";
    const tipo: Tipo = /pdf/i.test(i) ? "pdf" : /jpe?g|png|webp|file-image|\bimage\b|immagine/i.test(i) ? "immagine" : "sconosciuto";
    pl.set(a.u, { u: a.u, da: `allegato «${a.nome}»`, tipo });
  }
  const ignorati = s.allegati.filter((a) => !pl.has(a.u));
  const senzaSezione = s.planimetrie.filter((p) => !RX_PLANIMETRIA.test(p.sezione));
  return { foto: s.galleria.trovate, planimetrie: [...pl.values()], ignorati, senzaSezione };
}
