import { deflateSync } from "node:zlib";
import { crc32 } from "node:zlib";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { eApng, fotogrammiApng } from "../src/foto/apng.js";
import { estraiFoto, genereFonteFoto } from "../src/foto/estrai.js";
import { immaginiPdf } from "../src/foto/pdf.js";
import { riquadriFoto, sembraDisegno } from "../src/foto/ritaglio.js";

function blocco(tipo: string, dati: Buffer) {
  const t = Buffer.from(tipo, "latin1");
  const l = Buffer.alloc(4);
  l.writeUInt32BE(dati.length);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc32(Buffer.concat([t, dati])) >>> 0);
  return Buffer.concat([l, t, dati, c]);
}

/** APNG 4x2 RGB a n fotogrammi, ognuno di un colore pieno. */
function apng(colori: [number, number, number][]) {
  const W = 4, H = 2;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const actl = Buffer.alloc(8);
  actl.writeUInt32BE(colori.length, 0);
  const parti = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), blocco("IHDR", ihdr), blocco("acTL", actl)];
  let seq = 0;
  colori.forEach((c, i) => {
    const fctl = Buffer.alloc(26);
    fctl.writeUInt32BE(seq++, 0);
    fctl.writeUInt32BE(W, 4);
    fctl.writeUInt32BE(H, 8);
    parti.push(blocco("fcTL", fctl));
    const righe = Buffer.concat(Array.from({ length: H }, () => Buffer.from([0, ...Array.from({ length: W }, () => c).flat()])));
    const z = deflateSync(righe);
    if (i === 0) parti.push(blocco("IDAT", z));
    else {
      const s = Buffer.alloc(4);
      s.writeUInt32BE(seq++);
      parti.push(blocco("fdAT", Buffer.concat([s, z])));
    }
  });
  parti.push(blocco("IEND", Buffer.alloc(0)));
  return Buffer.concat(parti);
}

/** Foto finta: rumore colorato (molti colori, niente bianco). */
async function fotoFinta(w: number, h: number) {
  const px = Buffer.alloc(w * h * 3);
  let seme = 12345;
  for (let i = 0; i < px.length; i++) {
    seme = (seme * 1103515245 + 12345) & 0x7fffffff;
    px[i] = 30 + (seme % 180);
  }
  return sharp(px, { raw: { width: w, height: h, channels: 3 } }).jpeg().toBuffer();
}

describe("PNG animati", () => {
  it("si riconoscono dal blocco acTL e se ne leggono tutti i fotogrammi, non solo la copertina", async () => {
    const b = apng([[255, 0, 0], [0, 255, 0], [0, 0, 255]]);
    expect(eApng(b)).toBe(true);
    const f = await fotogrammiApng(b);
    expect(f).toHaveLength(3);
    expect([...f[2].rgba.subarray(0, 4)]).toEqual([0, 0, 255, 255]);
  });
  it("un PNG normale non è animato", async () => {
    const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: "#fff" } }).png().toBuffer();
    expect(eApng(png)).toBe(false);
  });
});

describe("quali allegati sono fonti di foto", () => {
  const pdf = Buffer.from("%PDF-1.4");
  it("PDF di foto, perizie e PDF generici sì; avvisi, ordinanze, mappe e planimetrie no", () => {
    expect(genereFonteFoto("Foto-PV-EI-405-2024-lotto 1.pdf", "ALTRO", pdf)).toBe("pdf-foto");
    expect(genereFonteFoto("Perizia.pdf", "PERIZ", pdf)).toBe("perizia");
    expect(genereFonteFoto("lotto 03 (sub 125).pdf", "ALTRO", pdf)).toBe("pdf-altro");
    expect(genereFonteFoto("Avviso.pdf", "AVEND", pdf)).toBeNull();
    expect(genereFonteFoto("San Giorgio Mappa 1168.pdf", "ALTRO", pdf)).toBeNull();
    expect(genereFonteFoto("planimetria.pdf", "ALTRO", pdf)).toBeNull();
    expect(genereFonteFoto("Allegato_3_Fotografie_e_planimetrie.pdf", "ALTRO", pdf)).toBe("pdf-foto");
  });
  it("un PNG animato è una fonte, un JPG no (resta una foto come prima)", () => {
    expect(genereFonteFoto("Allegato 1.3 Documentazione Fotografica.png", null, apng([[1, 2, 3], [4, 5, 6]]))).toBe("apng");
    expect(genereFonteFoto("foto.jpg", null, Buffer.from([0xff, 0xd8, 0xff]))).toBeNull();
  });
});

describe("ritaglio delle foto da una pagina", () => {
  it("trova le due foto e lascia fuori intestazione e righe di testo", async () => {
    const W = 600, H = 850;
    const foto = await sharp(await fotoFinta(400, 250)).raw().toBuffer();
    const pagina = await sharp({ create: { width: W, height: H, channels: 3, background: "#ffffff" } })
      .composite([
        { input: foto, raw: { width: 400, height: 250, channels: 3 }, left: 100, top: 120 },
        { input: foto, raw: { width: 400, height: 250, channels: 3 }, left: 100, top: 480 },
        // «intestazione»: righe sottili scure
        ...[20, 40, 60].map((y) => ({ input: { create: { width: 300, height: 2, channels: 3 as const, background: "#000" } }, left: 50, top: y })),
      ])
      .removeAlpha()
      .raw()
      .toBuffer();
    const r = await riquadriFoto({ larghezza: W, altezza: H, canali: 3, dati: pagina });
    expect(r).toHaveLength(2);
    expect(r[0].y).toBeGreaterThan(100);
    expect(Math.abs(r[0].w - 400)).toBeLessThan(15);
    expect(r[1].y).toBeGreaterThan(460);
  });
  it("una pagina bianca con un disegno a tratti è un disegno, una foto in bianco e nero no", async () => {
    const bianco = await sharp({ create: { width: 300, height: 300, channels: 3, background: "#fff" } }).raw().toBuffer();
    expect((await sembraDisegno({ larghezza: 300, altezza: 300, canali: 3, dati: bianco })).disegno).toBe(true);
    const g1 = await sharp(await fotoFinta(300, 300)).grayscale().raw().toBuffer();
    const grigia = Buffer.alloc(300 * 300 * 3);
    for (let i = 0; i < 300 * 300; i++) grigia.fill(g1[i], i * 3, i * 3 + 3);
    expect((await sembraDisegno({ larghezza: 300, altezza: 300, canali: 3, dati: grigia })).disegno).toBe(false);
  });
});

describe("PDF di foto", () => {
  it("legge le immagini con la loro posizione e riunisce le strisce", async () => {
    const doc = await PDFDocument.create();
    const p = doc.addPage([600, 800]);
    const a = await doc.embedJpg(await fotoFinta(500, 200));
    const b = await doc.embedJpg(await fotoFinta(500, 200));
    // due strisce attaccate: formano una sola foto 500x400
    p.drawImage(a, { x: 50, y: 500, width: 500, height: 200 });
    p.drawImage(b, { x: 50, y: 300, width: 500, height: 200 });
    const p2 = doc.addPage([600, 800]);
    p2.drawImage(await doc.embedJpg(await fotoFinta(400, 300)), { x: 100, y: 100, width: 400, height: 300 });
    const buf = Buffer.from(await doc.save());
    const { pagine, immagini } = await immaginiPdf(buf);
    expect(pagine).toBe(2);
    expect(immagini).toHaveLength(2);
    expect(immagini[0]).toMatchObject({ pagina: 1, larghezza: 500, altezza: 400 });
    expect(immagini[0].y).toBeCloseTo(100 / 800, 2);
    const foto = await estraiFoto("Foto.pdf", buf);
    expect(foto.filter((f) => !f.scarto)).toHaveLength(2);
  });
});

describe("case di confronto e copie", () => {
  it("le pagine di indagine di mercato, comparabili, annunci e quotazioni non sono l'immobile in asta", async () => {
    const { paginaDiConfronto, esitoConfronto } = await import("../src/foto/estrai.js");
    expect(paginaDiConfronto("Indagine di Mercato - Riferimento n.1 Indagine di Mercato - Riferimento n.2")).toMatch(/casa di confronto/);
    // un indizio solo non basta: la foto si ferma come «da verificare»
    expect(paginaDiConfronto("Banca dati delle quotazioni immobiliari - Risultato")).toBeNull();
    expect(esitoConfronto("Banca dati delle quotazioni immobiliari - Risultato")?.esito).toBe("da verificare");
    expect(esitoConfronto("Foto 2 - riferimento n. 1 della planimetria")?.esito).toBe("da verificare");
    expect(esitoConfronto("Annuncio n. 4 - prezzo richiesto 120.000")?.esito).toBe("confronto");
    expect(esitoConfronto("Immobili comparabili")?.esito).toBe("confronto");
    // pagina mista: descrizione del bene con la sua foto, poi la stima (Daniele, 27/12: nel dubbio da verificare)
    expect(esitoConfronto("descrizione consistenza ex centrale termica ... quotazioni OMI, prezzo €/mq")?.esito).toBe("da verificare");
    expect(paginaDiConfronto("PREZZO € /MQ REDDITO € /MQ x MESE SAGGIO ANNUO")).toMatch(/casa di confronto/);
    expect(paginaDiConfronto("Foto 3 - Cucina")).toBeNull();
    expect(paginaDiConfronto("")).toBeNull();
  });
  it("tra due copie della stessa foto si tiene la più grande", async () => {
    const { senzaDoppie } = await import("../src/foto/doppie.js");
    // una «scena» con forme grandi (come una stanza), non rumore: l'impronta deve reggere il rimpicciolimento
    const scena = (w: number, h: number, giro: boolean) => {
      const px = Buffer.alloc(w * h * 3);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const v = giro ? Math.round((255 * y) / h) : Math.round((255 * x) / w) ^ (((x / w) * 4) | 0) * 40;
          px.fill(v, (y * w + x) * 3, (y * w + x) * 3 + 3);
        }
      return sharp(px, { raw: { width: w, height: h, channels: 3 } }).jpeg().toBuffer();
    };
    const grande = await scena(800, 600, false);
    const piccola = await sharp(grande).resize(200, 150).jpeg().toBuffer();
    const altra = await scena(800, 600, true);
    const tenute = await senzaDoppie([
      { jpeg: piccola, larghezza: 200, altezza: 150 },
      { jpeg: grande, larghezza: 800, altezza: 600 },
      { jpeg: altra, larghezza: 800, altezza: 600 },
    ]);
    expect(tenute).toEqual([1, 2]);
  });
  it("tra due copie vince quella a colori, anche se più piccola (Daniele, 27/12)", async () => {
    const { gruppiDoppie } = await import("../src/foto/doppie.js");
    const sharp = (await import("sharp")).default;
    const w = 480, h = 360, rgb = Buffer.alloc(w * h * 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      rgb[i] = (x * 255) / w; rgb[i + 1] = (y * 255) / h; rgb[i + 2] = ((x + y) % 97) * 2;
    }
    const colore = await sharp(rgb, { raw: { width: w, height: h, channels: 3 } }).resize(240).jpeg().toBuffer();
    const bn = await sharp(rgb, { raw: { width: w, height: h, channels: 3 } }).greyscale().toColourspace("srgb").jpeg().toBuffer();
    const g = await gruppiDoppie([
      { jpeg: bn, larghezza: 480, altezza: 360 },
      { jpeg: colore, larghezza: 240, altezza: 180 },
    ]);
    expect(g).toHaveLength(1);
    expect(g[0].tenuta).toBe(1);
    expect(g[0].grandeBn).toBe(0);
  });
});
