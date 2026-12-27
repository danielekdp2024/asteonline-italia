/**
 * Foto doppie: la stessa foto compare spesso due volte (miniatura nelle prime pagine della perizia e copia grande nella
 * documentazione fotografica, oppure nel PDF di foto e nella perizia). Tra due copie si tiene sempre la più grande.
 * Le miniature sono spesso ritagliate in modo diverso (26/12, 4659864: p004_8 693x459 è un ritaglio di p039_1
 * 1386x1040), quindi oltre all'impronta si cerca la foto piccola DENTRO quella grande, a più scale.
 */
import sharp from "sharp";

/** Impronta della foto (dHash 8x8, insensibile alla misura). */
export async function impronta(jpeg: Buffer): Promise<bigint> {
  const px = await sharp(jpeg).greyscale().resize(9, 8, { fit: "fill" }).raw().toBuffer();
  let h = 0n;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (px[y * 9 + x] > px[y * 9 + x + 1]) h |= 1n << BigInt(y * 8 + x);
  return h;
}

function distanza(a: bigint, b: bigint): number {
  let d = a ^ b, n = 0;
  while (d) {
    n += Number(d & 1n);
    d >>= 1n;
  }
  return n;
}

interface Grigia {
  w: number;
  h: number;
  px: Float32Array;
  ist: number[];
}

export async function grigia(jpeg: Buffer, w: number, hMax?: number): Promise<Grigia> {
  let { data, info } = await sharp(jpeg).greyscale().resize({ width: w }).raw().toBuffer({ resolveWithObject: true });
  if (hMax && info.height > hMax && info.height <= hMax * 1.04) {
    // stessa proporzione a meno di un arrotondamento: si porta all'altezza della foto grande invece di saltarla
    ({ data, info } = await sharp(jpeg).greyscale().resize(w, hMax, { fit: "fill" }).raw().toBuffer({ resolveWithObject: true }));
  }
  const px = Float32Array.from(data);
  const ist = new Array(16).fill(0);
  for (const v of data) ist[v >> 4]++;
  return { w: info.width, h: info.height, px, ist: ist.map((n) => n / data.length) };
}

/** Miglior correlazione normalizzata della piccola P dentro la grande G (P più piccola o uguale in entrambi i lati). */
export function nccMassima(G: Grigia, P: Grigia): number {
  const n = P.w * P.h;
  let mp = 0;
  for (const v of P.px) mp += v;
  mp /= n;
  let sp = 0;
  for (const v of P.px) sp += (v - mp) ** 2;
  if (sp < 1e-6) return 0;
  let migliore = -1;
  for (let oy = 0; oy + P.h <= G.h; oy += 2)
    for (let ox = 0; ox + P.w <= G.w; ox += 2) {
      let mg = 0;
      for (let y = 0; y < P.h; y++) for (let x = 0; x < P.w; x++) mg += G.px[(oy + y) * G.w + ox + x];
      mg /= n;
      let sg = 0, sx = 0;
      for (let y = 0; y < P.h; y++)
        for (let x = 0; x < P.w; x++) {
          const g = G.px[(oy + y) * G.w + ox + x] - mg;
          sg += g * g;
          sx += g * (P.px[y * P.w + x] - mp);
        }
      if (sg > 1e-6) migliore = Math.max(migliore, sx / Math.sqrt(sg * sp));
    }
  return migliore;
}

const LARGO = 64;

/** La foto piccola è una copia (anche ritagliata) di quella grande? */
export async function eCopiaDi(piccola: Buffer, grande: Buffer): Promise<boolean> {
  const G = await grigia(grande, LARGO);
  const P0 = await grigia(piccola, LARGO);
  // filtro veloce: distribuzione dei grigi troppo diversa = foto diverse
  let comune = 0;
  for (let i = 0; i < 16; i++) comune += Math.min(G.ist[i], P0.ist[i]);
  // (le miniature hanno spesso toni diversi: 0,59 sulla 4659864, quindi soglia bassa)
  if (comune < 0.4) return false;
  for (const k of [1, 0.9, 0.8, 0.7, 0.6]) {
    const P = await grigia(piccola, Math.round(LARGO * k), G.h);
    if (P.h > G.h || P.w > G.w) continue;
    if (nccMassima(G, P) >= 0.9) return true;
  }
  return false;
}

/** Foto a colori? (le scansioni in bianco e nero hanno i tre canali quasi uguali) */
export async function aColori(jpeg: Buffer): Promise<boolean> {
  const { data, info } = await sharp(jpeg).removeAlpha().resize(64, 64, { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
  const c = info.channels;
  if (c < 3) return false;
  let somma = 0;
  for (let i = 0; i < data.length; i += c) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    somma += Math.max(r, g, b) - Math.min(r, g, b);
  }
  return somma / (data.length / c) >= 12;
}

export interface GruppoDoppie {
  /** foto tenuta: a colori se ce n'è una, altrimenti la più grande */
  tenuta: number;
  /** le altre copie della stessa foto */
  copie: number[];
  /** la copia più grande in bianco e nero, se è più grande della tenuta a colori (per riportarvi i colori) */
  grandeBn?: number;
}

/**
 * Raggruppa le copie della stessa foto. In ogni gruppo vince quella a colori; a parità di colore, la più grande.
 */
export async function gruppiDoppie(foto: { jpeg: Buffer; larghezza: number; altezza: number }[], soglia = 6): Promise<GruppoDoppie[]> {
  const area = (i: number) => foto[i].larghezza * foto[i].altezza;
  const imp = await Promise.all(foto.map((f) => impronta(f.jpeg)));
  const colore = await Promise.all(foto.map((f) => aColori(f.jpeg)));
  const ordine = foto.map((_, i) => i).sort((a, b) => area(b) - area(a));
  const capi: number[] = [];
  const gruppo = new Map<number, number[]>();
  for (const i of ordine) {
    let capo = capi.find((t) => distanza(imp[t], imp[i]) <= soglia);
    if (capo === undefined)
      for (const t of capi) {
        // la ricerca dentro la foto grande serve solo per le miniature: le copie della stessa misura le prende l'impronta
        if (area(t) / area(i) >= 1.3 && (await eCopiaDi(foto[i].jpeg, foto[t].jpeg))) { capo = t; break; }
      }
    if (capo === undefined) { capi.push(i); gruppo.set(i, [i]); }
    else gruppo.get(capo)!.push(i);
  }
  return capi.map((capo) => {
    const membri = gruppo.get(capo)!; // dal più grande al più piccolo
    const tenuta = membri.find((i) => colore[i]) ?? membri[0];
    const g: GruppoDoppie = { tenuta, copie: membri.filter((i) => i !== tenuta) };
    if (colore[tenuta] && !colore[membri[0]] && area(membri[0]) / area(tenuta) >= 1.3) g.grandeBn = membri[0];
    return g;
  });
}

/** Indici delle foto da tenere (una per gruppo di copie), nell'ordine originale. */
export async function senzaDoppie(foto: { jpeg: Buffer; larghezza: number; altezza: number }[], soglia = 6): Promise<number[]> {
  return (await gruppiDoppie(foto, soglia)).map((g) => g.tenuta).sort((a, b) => a - b);
}
