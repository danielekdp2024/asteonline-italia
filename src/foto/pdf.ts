/**
 * Immagini contenute in un PDF, con la loro posizione nella pagina.
 * Si usa pdf.js (lo stesso motore di unpdf) con i decodificatori WebAssembly: così si leggono JPEG, Flate, JBIG2 e
 * JPEG 2000 (JPX), che unpdf da solo non decodifica (es. le foto dell'asta 4669930).
 * Le immagini spezzate in strisce (stessa larghezza, una sotto l'altra) si riuniscono.
 */
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { Grezza } from "./ritaglio.js";

const require = createRequire(import.meta.url);
const WASM = join(dirname(require.resolve("pdfjs-dist/package.json")), "wasm") + "/";

export interface ImmaginePdf extends Grezza {
  pagina: number;
  /** Posizione in frazioni della pagina (0..1, origine in alto a sinistra). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Gradi in senso orario per vederla come nella pagina (rotazione della pagina e dell'immagine). */
  rotazione: 0 | 90 | 180 | 270;
}

type M = [number, number, number, number, number, number];
const per = (a: M, b: M): M => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];

function aGrezza(o: { width: number; height: number; kind?: number; data?: Uint8Array | Uint8ClampedArray }): Grezza | null {
  if (!o?.data || !o.width || !o.height) return null;
  const { width: w, height: h, kind } = o;
  if (kind === 2) return { larghezza: w, altezza: h, canali: 3, dati: Buffer.from(o.data.buffer, o.data.byteOffset, w * h * 3) };
  if (kind === 3) return { larghezza: w, altezza: h, canali: 4, dati: Buffer.from(o.data.buffer, o.data.byteOffset, w * h * 4) };
  if (kind === 1) {
    // 1 bit per pixel, righe allineate al byte: sono quasi sempre testo o disegni, ma le converto lo stesso
    const riga = (w + 7) >> 3;
    const out = Buffer.alloc(w * h * 3);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const v = (o.data[y * riga + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0;
        out.fill(v, (y * w + x) * 3, (y * w + x) * 3 + 3);
      }
    return { larghezza: w, altezza: h, canali: 3, dati: out };
  }
  return null;
}

function prendi(objs: { get(n: string, cb: (o: unknown) => void): void }, nome: string): Promise<unknown> {
  return new Promise((ok) => objs.get(nome, ok));
}

/** Unisce le strisce: stessa larghezza in pixel, stesse x, una attaccata sotto l'altra. */
function unisciStrisce(imm: ImmaginePdf[]): ImmaginePdf[] {
  const ord = [...imm].sort((a, b) => a.y - b.y);
  const out: ImmaginePdf[] = [];
  for (const i of ord) {
    const sopra = out.find(
      (o) =>
        o.larghezza === i.larghezza &&
        o.canali === i.canali &&
        o.rotazione === 0 &&
        i.rotazione === 0 &&
        Math.abs(o.x - i.x) < 0.005 &&
        Math.abs(o.w - i.w) < 0.005 &&
        Math.abs(o.y + o.h - i.y) < 0.005,
    );
    if (!sopra) {
      out.push(i);
      continue;
    }
    sopra.dati = Buffer.concat([sopra.dati, i.dati]);
    sopra.altezza += i.altezza;
    sopra.h = i.y + i.h - sopra.y;
  }
  return out;
}

/** Tutte le immagini del PDF, pagina per pagina. `pagine` limita il lavoro (es. perizie lunghe). */
export async function immaginiPdf(contenuto: Buffer, opz: { pagine?: number[]; avvisa?: (t: string) => void } = {}) {
  const compito = getDocument({
    data: new Uint8Array(contenuto),
    wasmUrl: WASM,
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });
  const doc = await compito.promise;
  const pagine = doc.numPages;
  const out: ImmaginePdf[] = [];
  /** Testo di ogni pagina (vuoto se la pagina è solo una scansione): serve a riconoscere le case di confronto. */
  const testi = new Map<number, string>();
  try {
    const quali = opz.pagine ?? Array.from({ length: doc.numPages }, (_, i) => i + 1);
    for (const n of quali) {
      if (n < 1 || n > doc.numPages) continue;
      const pag = await doc.getPage(n);
      const [vx0, vy0, vx1, vy1] = pag.view;
      const PW = vx1 - vx0, PH = vy1 - vy0;
      const ops = await pag.getOperatorList();
      const pila: M[] = [];
      let ctm: M = [1, 0, 0, 1, 0, 0];
      const qui: ImmaginePdf[] = [];
      for (let k = 0; k < ops.fnArray.length; k++) {
        const fn = ops.fnArray[k];
        const arg = ops.argsArray[k] as unknown[];
        if (fn === OPS.save) pila.push(ctm);
        else if (fn === OPS.restore) ctm = pila.pop() ?? [1, 0, 0, 1, 0, 0];
        else if (fn === OPS.transform) ctm = per(ctm, arg as M);
        else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) {
          let obj: unknown;
          try {
            obj =
              fn === OPS.paintInlineImageXObject
                ? arg[0]
                : await prendi(String(arg[0]).startsWith("g_") ? pag.commonObjs : pag.objs, String(arg[0]));
          } catch (e) {
            opz.avvisa?.(`pagina ${n}: immagine ${arg[0]} non leggibile (${(e as Error).message})`);
            continue;
          }
          const g = aGrezza(obj as never);
          if (!g) {
            opz.avvisa?.(`pagina ${n}: immagine ${arg[0]} in un formato non gestito`);
            continue;
          }
          const xs = [ctm[4], ctm[0] + ctm[4], ctm[2] + ctm[4], ctm[0] + ctm[2] + ctm[4]];
          const ys = [ctm[5], ctm[1] + ctm[5], ctm[3] + ctm[5], ctm[1] + ctm[3] + ctm[5]];
          const x0 = (Math.min(...xs) - vx0) / PW, x1 = (Math.max(...xs) - vx0) / PW;
          const y0 = 1 - (Math.max(...ys) - vy0) / PH, y1 = 1 - (Math.min(...ys) - vy0) / PH;
          // dove punta il «su» dell'immagine nella pagina: (c, d) della matrice; diritta se punta in alto
          const su = Math.round((Math.atan2(ctm[3], ctm[2]) * 180) / Math.PI / 90) * 90;
          const rotazione = ((((90 - su + (pag.rotate ?? 0)) % 360) + 360) % 360) as 0 | 90 | 180 | 270;
          qui.push({ ...g, pagina: n, x: x0, y: y0, w: x1 - x0, h: y1 - y0, rotazione });
        }
      }
      out.push(...unisciStrisce(qui));
      if (qui.length) {
        const tc = await pag.getTextContent();
        testi.set(n, tc.items.map((i) => ("str" in i ? i.str : "")).join(" ").replace(/\s+/g, " ").trim());
      }
      pag.cleanup();
    }
  } finally {
    await compito.destroy();
  }
  return { pagine, immagini: out, testi };
}
