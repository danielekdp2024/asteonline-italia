/**
 * Da una pagina (scansione, fotogramma di un APNG, pagina di PDF) alle singole foto che contiene.
 * Le foto sono blocchi pieni di colore; intestazioni, piè di pagina, didascalie e timbri sono tratti sottili su fondo
 * bianco e restano fuori. Ogni foto si ritaglia alla risoluzione originale.
 */
import sharp from "sharp";

export interface Riquadro {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Immagine grezza RGB o RGBA. */
export interface Grezza {
  larghezza: number;
  altezza: number;
  canali: 3 | 4;
  dati: Buffer;
}

const LATO_PICCOLO = 600; // la ricerca dei blocchi si fa su una copia ridotta

/** Pixel "di fondo": quasi bianco (o trasparente). */
function fondo(d: Buffer, i: number, canali: number): boolean {
  if (canali === 4 && d[i + 3] < 30) return true;
  return d[i] > 228 && d[i + 1] > 228 && d[i + 2] > 228;
}

/**
 * Riquadri delle foto in una pagina, in pixel dell'immagine originale, dall'alto in basso e da sinistra a destra.
 * Se l'immagine è tutta una foto restituisce un solo riquadro grande quanto lei.
 */
export async function riquadriFoto(img: Grezza): Promise<Riquadro[]> {
  const f = Math.min(1, LATO_PICCOLO / Math.max(img.larghezza, img.altezza));
  const w = Math.max(1, Math.round(img.larghezza * f));
  const h = Math.max(1, Math.round(img.altezza * f));
  const { data: d } = await sharp(img.dati, { raw: { width: img.larghezza, height: img.altezza, channels: img.canali } })
    .resize(w, h, { kernel: "linear" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const pieno = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) pieno[p] = fondo(d, p * img.canali, img.canali) ? 0 : 1;
  // densità su una finestra 7x7: il testo è rado, le foto sono piene
  const R = 3;
  const integ = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let riga = 0;
    for (let x = 0; x < w; x++) {
      riga += pieno[y * w + x];
      integ[(y + 1) * (w + 1) + x + 1] = integ[y * (w + 1) + x + 1] + riga;
    }
  }
  const denso = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - R), y1 = Math.min(h, y + R + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - R), x1 = Math.min(w, x + R + 1);
      const s = integ[y1 * (w + 1) + x1] - integ[y0 * (w + 1) + x1] - integ[y1 * (w + 1) + x0] + integ[y0 * (w + 1) + x0];
      denso[y * w + x] = s / ((y1 - y0) * (x1 - x0)) >= 0.85 ? 1 : 0;
    }
  }
  // componenti connesse dei pixel densi
  const visto = new Uint8Array(w * h);
  const trovati: (Riquadro & { n: number })[] = [];
  const coda = new Int32Array(w * h);
  for (let p0 = 0; p0 < w * h; p0++) {
    if (!denso[p0] || visto[p0]) continue;
    let testa = 0, fine = 0;
    coda[fine++] = p0;
    visto[p0] = 1;
    let minx = w, miny = h, maxx = 0, maxy = 0, n = 0;
    while (testa < fine) {
      const p = coda[testa++];
      const x = p % w, y = (p - x) / w;
      n++;
      if (x < minx) minx = x;
      if (x > maxx) maxx = x;
      if (y < miny) miny = y;
      if (y > maxy) maxy = y;
      for (const q of [p - 1, p + 1, p - w, p + w]) {
        if (q < 0 || q >= w * h || visto[q] || !denso[q]) continue;
        if ((q === p - 1 && x === 0) || (q === p + 1 && x === w - 1)) continue;
        visto[q] = 1;
        coda[fine++] = q;
      }
    }
    trovati.push({ x: minx, y: miny, w: maxx - minx + 1, h: maxy - miny + 1, n });
  }
  const area = w * h;
  const buoni = trovati.filter(
    (r) => r.w * r.h >= area * 0.025 && Math.min(r.w, r.h) >= Math.min(w, h) * 0.12 && r.n / (r.w * r.h) >= 0.5,
  );
  buoni.sort((a, b) => (Math.abs(a.y - b.y) < h * 0.03 ? a.x - b.x : a.y - b.y));
  const k = 1 / f;
  return buoni.map((r) => {
    const x = Math.max(0, Math.floor(r.x * k)), y = Math.max(0, Math.floor(r.y * k));
    return {
      x,
      y,
      w: Math.min(img.larghezza - x, Math.ceil(r.w * k)),
      h: Math.min(img.altezza - y, Math.ceil(r.h * k)),
    };
  });
}

/**
 * La foto è in realtà un disegno, una pagina di testo o una pagina bianca? (planimetrie, tabelle, mappe catastali)
 * Le foto hanno pochi pixel quasi bianchi e molti colori; i disegni sono fondo bianco con tratti.
 */
export async function sembraDisegno(img: Grezza): Promise<{ disegno: boolean; bianco: number; dettaglio: number }> {
  const { data: d, info } = await sharp(img.dati, { raw: { width: img.larghezza, height: img.altezza, channels: img.canali } })
    .resize(200, 200, { fit: "inside" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const n = info.width * info.height;
  let bianchi = 0;
  const livelli = new Set<number>();
  const grigi = new Set<number>();
  for (let p = 0; p < n; p++) {
    const r = d[p * 3], g = d[p * 3 + 1], b = d[p * 3 + 2];
    if (r > 228 && g > 228 && b > 228) bianchi++;
    livelli.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
    grigi.add((r * 299 + g * 587 + b * 114) / 1000 | 0);
  }
  const bianco = bianchi / n;
  // le foto in bianco e nero hanno pochi colori ma tanti grigi: contano entrambi
  const povera = livelli.size < 60 && grigi.size < 120;
  return { disegno: bianco > 0.45 || povera, bianco, dettaglio: Math.max(livelli.size, grigi.size) };
}

export async function ritaglia(img: Grezza, r: Riquadro): Promise<Grezza> {
  const { data, info } = await sharp(img.dati, { raw: { width: img.larghezza, height: img.altezza, channels: img.canali } })
    .extract({ left: r.x, top: r.y, width: r.w, height: r.h })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { larghezza: info.width, altezza: info.height, canali: info.channels as 3 | 4, dati: data };
}

export function jpeg(img: Grezza): Promise<Buffer> {
  return sharp(img.dati, { raw: { width: img.larghezza, height: img.altezza, channels: img.canali } })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer();
}
