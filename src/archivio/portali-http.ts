/**
 * Aste Giudiziarie e Fallco nell'archivio interno (19/12/2026): scheda pubblica letta con una richiesta HTTP diretta
 * (nessun browser, nessun accesso), User-Agent dichiarato e sempre lo stesso, poi TUTTE le foto della galleria.
 * Ogni richiesta (scheda o foto) passa dalla Cortesia: 8 s, tetto 1.500, niente 01:00–06:30.
 * Al primo 401/403/429, captcha o pagina di verifica: Bloccato (chi chiama spegne il portale e avvisa Daniele).
 * Mai aggirare: niente cambi di IP, profilo o User-Agent, niente captcha, niente ritentativi.
 */
import { leggiFotoAg, lottoAg, RX_VERIFICA_AG } from "../fonti/astegiudiziarie.js";
import { leggiSchedaFallco } from "../fonti/fallco.js";
import { USER_AGENT } from "../pvp/client.js";
import { salvaNellArchivio, type Destinazione, type Salvato } from "./archivio.js";
import type { Cortesia } from "./cortesia.js";
import type { ArchivioDb, Portale } from "./db.js";

export class Bloccato extends Error {}

/**
 * Pagina di verifica, captcha o blocco (Aste Giudiziarie, Cloudflare e simili).
 * NON basta la parola «recaptcha» (19/12 sera, Daniele): Fallco carica in OGNI scheda lo script invisibile di
 * reCAPTCHA v3 (api.js?render=…, RecaptchaManager per «info referente» e filtri di ricerca) e lo cita nella nota
 * privacy, senza bloccare la pagina. Ci si ferma solo se la verifica appare davvero: un riquadro captcha da risolvere
 * (g-recaptcha, h-captcha, data-sitekey, iframe di sfida) o le pagine di sfida note.
 */
export const RX_VERIFICA = new RegExp(
  RX_VERIFICA_AG.source +
    "|just a moment|attention required|cf-browser-verification|uso eccessivo|troppe richieste|rate limit" +
    "|class=[\"'][^\"']*\\b(?:g-recaptcha|h-captcha)\\b|data-sitekey=|recaptcha/api2/(?:anchor|bframe)|hcaptcha\\.com/captcha",
  "i",
);

const TIMEOUT_MS = 60_000;
const MB_MAX = 15;

export type Risposta = { status: number; corpo: Buffer; tipo: string };
export type Lettore = (url: string, accetta: string) => Promise<Risposta>;

/** Lettura vera: fetch con User-Agent dichiarato, nessun ritentativo. */
export const leggiHttp: Lettore = async (url, accetta) => {
  const r = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: accetta }, redirect: "follow", signal: AbortSignal.timeout(TIMEOUT_MS) });
  const corpo = Buffer.from(await r.arrayBuffer());
  if (corpo.length > MB_MAX * 1024 * 1024) return { status: 413, corpo: Buffer.alloc(0), tipo: "" };
  return { status: r.status, corpo, tipo: r.headers.get("content-type") ?? "" };
};

/** Blocco? (stato HTTP o testo della pagina). Lancia Bloccato. */
export function controllaBlocco(r: Risposta, url: string) {
  if (r.status === 401 || r.status === 403 || r.status === 429) throw new Bloccato(`HTTP ${r.status} su ${url}`);
  const testa = r.corpo.subarray(0, 60000).toString("utf8");
  if (/text\/html/i.test(r.tipo) || /^\s*</.test(testa)) {
    const m = RX_VERIFICA.exec(testa);
    if (m) throw new Bloccato(`pagina di verifica o blocco («${m[0]}») su ${url}`);
  }
}

export type EsitoAsta = { esito: "con_foto" | "solo_foto_piccole" | "senza_foto" | "non_trovata"; dichiarate: number; salvati: Salvato[]; saltati: { u: string; motivo: string }[]; richieste: number };

/** Indirizzi delle foto della galleria della scheda (tutte, nell'ordine della pagina). */
export function fotoDellaScheda(p: Portale, url: string, html: string): string[] | null {
  if (p === "astegiudiziarie.it") {
    const lotto = lottoAg(url);
    return lotto == null ? null : leggiFotoAg(html, lotto).map((f) => f.url);
  }
  if (p === "fallcoaste.it") return leggiSchedaFallco(html).foto.map((f) => f.url);
  throw new Error(`${p}: non si legge via HTTP`);
}

export async function salvaAstaHttp(
  p: Portale,
  a: { id: number; url: string; provincia: string | null },
  c: { db: ArchivioDb; dest: Destinazione | null; cortesia: Cortesia; leggi?: Lettore },
): Promise<EsitoAsta> {
  const leggi = c.leggi ?? leggiHttp;
  let richieste = 0;
  const chiedi = (u: string, accetta: string) => c.cortesia.richiesta(async () => {
    richieste++;
    const r = await leggi(u, accetta);
    controllaBlocco(r, u);
    return r;
  });
  const pag = await chiedi(a.url, "text/html,application/xhtml+xml");
  if (pag.status === 404 || pag.status === 410) return { esito: "non_trovata", dichiarate: 0, salvati: [], saltati: [], richieste };
  if (pag.status !== 200) throw new Error(`HTTP ${pag.status} sulla scheda ${a.url}`);
  const foto = fotoDellaScheda(p, a.url, pag.corpo.toString("utf8"));
  if (foto == null) return { esito: "non_trovata", dichiarate: 0, salvati: [], saltati: [], richieste };
  const salvati: Salvato[] = [];
  const saltati: { u: string; motivo: string }[] = [];
  if (!c.dest) return { esito: foto.length ? "con_foto" : "senza_foto", dichiarate: foto.length, salvati, saltati, richieste }; // prova: solo conta
  let n = 0;
  // TUTTE le foto della galleria, senza tetto per asta (Daniele, 19/12 17:29)
  for (const u of foto) {
    const r = await chiedi(u, "image/avif,image/webp,image/*,*/*;q=0.8");
    if (r.status !== 200) {
      saltati.push({ u, motivo: `HTTP ${r.status}` });
      continue;
    }
    const s = await salvaNellArchivio(c.db, c.dest, { portale: p, idAnnuncio: a.id, provincia: a.provincia, url: u, tipo: "foto", n: n + 1, contenuto: r.corpo });
    if (!s) {
      saltati.push({ u, motivo: "non è un'immagine" });
      continue;
    }
    n++;
    salvati.push(s);
  }
  const grandi = salvati.filter((s) => !s.piccola).length;
  return { esito: grandi ? "con_foto" : salvati.length ? "solo_foto_piccole" : "senza_foto", dichiarate: foto.length, salvati, saltati, richieste };
}
