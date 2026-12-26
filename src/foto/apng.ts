/**
 * PNG animati (APNG). Alcuni allegati PVP sono un solo PNG con dentro più pagine (es. la documentazione fotografica
 * delle aste di Nemi): un normale lettore d'immagini ne mostra solo il primo fotogramma, cioè la copertina.
 * Si riconoscono dal blocco `acTL`; qui si estraggono tutti i fotogrammi, già composti come li mostrerebbe un browser.
 */
import { crc32 } from "node:zlib";
import sharp from "sharp";

const FIRMA = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

interface Blocco {
  tipo: string;
  dati: Buffer;
}

function blocchi(b: Buffer): Blocco[] {
  if (b.length < 8 || !b.subarray(0, 8).equals(FIRMA)) return [];
  const out: Blocco[] = [];
  let p = 8;
  while (p + 12 <= b.length) {
    const len = b.readUInt32BE(p);
    const tipo = b.toString("latin1", p + 4, p + 8);
    if (p + 12 + len > b.length) break;
    out.push({ tipo, dati: b.subarray(p + 8, p + 8 + len) });
    p += 12 + len;
    if (tipo === "IEND") break;
  }
  return out;
}

/** È un PNG animato? (c'è il blocco acTL prima dei dati dell'immagine) */
export function eApng(b: Buffer): boolean {
  for (const k of blocchi(b)) {
    if (k.tipo === "acTL") return true;
    if (k.tipo === "IDAT") return false;
  }
  return false;
}

function blocco(tipo: string, dati: Buffer): Buffer {
  const t = Buffer.from(tipo, "latin1");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(dati.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, dati])) >>> 0);
  return Buffer.concat([len, t, dati, crc]);
}

interface Fotogramma {
  w: number;
  h: number;
  x: number;
  y: number;
  dispose: number;
  blend: number;
  dati: Buffer[];
}

/**
 * Tutti i fotogrammi di un APNG, composti sulla tela (dispose/blend come da specifica), in RGBA grezzo.
 * Per un PNG normale restituisce un solo fotogramma.
 */
export async function fotogrammiApng(b: Buffer): Promise<{ larghezza: number; altezza: number; rgba: Buffer }[]> {
  const bl = blocchi(b);
  const ihdr = bl.find((k) => k.tipo === "IHDR");
  if (!ihdr) throw new Error("PNG senza IHDR");
  if (!eApng(b)) {
    const { data, info } = await sharp(b).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return [{ larghezza: info.width, altezza: info.height, rgba: data }];
  }
  const W = ihdr.dati.readUInt32BE(0);
  const H = ihdr.dati.readUInt32BE(4);
  // blocchi da copiare in ogni fotogramma (tavolozza, trasparenza, colore)
  const comuni = bl.filter((k) => ["PLTE", "tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "sBIT"].includes(k.tipo));
  const fot: Fotogramma[] = [];
  let corrente: Fotogramma | null = null;
  for (const k of bl) {
    if (k.tipo === "fcTL") {
      corrente = {
        w: k.dati.readUInt32BE(4),
        h: k.dati.readUInt32BE(8),
        x: k.dati.readUInt32BE(12),
        y: k.dati.readUInt32BE(16),
        dispose: k.dati[24],
        blend: k.dati[25],
        dati: [],
      };
      fot.push(corrente);
    } else if (k.tipo === "IDAT" && corrente) {
      corrente.dati.push(k.dati);
    } else if (k.tipo === "fdAT" && corrente) {
      corrente.dati.push(k.dati.subarray(4)); // i primi 4 byte sono il numero di sequenza
    }
  }
  const tela = Buffer.alloc(W * H * 4);
  const out: { larghezza: number; altezza: number; rgba: Buffer }[] = [];
  for (const f of fot) {
    if (!f.dati.length || f.x + f.w > W || f.y + f.h > H) continue;
    const testa = Buffer.from(ihdr.dati);
    testa.writeUInt32BE(f.w, 0);
    testa.writeUInt32BE(f.h, 4);
    const png = Buffer.concat([
      FIRMA,
      blocco("IHDR", testa),
      ...comuni.map((k) => blocco(k.tipo, k.dati)),
      ...f.dati.map((d) => blocco("IDAT", d)),
      blocco("IEND", Buffer.alloc(0)),
    ]);
    const { data: px } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const prima = f.dispose === 2 ? Buffer.from(tela) : null;
    for (let r = 0; r < f.h; r++) {
      for (let c = 0; c < f.w; c++) {
        const s = (r * f.w + c) * 4;
        const d = ((f.y + r) * W + f.x + c) * 4;
        const a = px[s + 3] / 255;
        if (f.blend === 0 || a === 1) {
          px.copy(tela, d, s, s + 4);
        } else if (a > 0) {
          const ad = tela[d + 3] / 255;
          const ao = a + ad * (1 - a);
          for (let i = 0; i < 3; i++) tela[d + i] = Math.round((px[s + i] * a + tela[d + i] * ad * (1 - a)) / ao);
          tela[d + 3] = Math.round(ao * 255);
        }
      }
    }
    out.push({ larghezza: W, altezza: H, rgba: Buffer.from(tela) });
    if (f.dispose === 1) {
      for (let r = 0; r < f.h; r++) tela.fill(0, ((f.y + r) * W + f.x) * 4, ((f.y + r) * W + f.x + f.w) * 4);
    } else if (prima) {
      prima.copy(tela);
    }
  }
  return out;
}
