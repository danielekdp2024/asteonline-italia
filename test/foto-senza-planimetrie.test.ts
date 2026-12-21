import { mkdtempSync, readdirSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { preparaFoto, senzaFoto } from "../src/sito/foto.js";
import { nomeCopia } from "../src/sito/togli-foto-esterne.js";

const LINEE = Array.from({ length: 12 }, (_, i) => `<line x1="${60 + i * 50}" y1="80" x2="${60 + i * 50}" y2="900" stroke="black" stroke-width="3"/>`).join("");
const PIANTA = `<rect x="100" y="200" width="500" height="400" fill="none" stroke="black" stroke-width="4"/>`;
const TESTO = Array.from({ length: 30 }, (_, i) => `<text x="60" y="${80 + i * 28}" font-size="18" fill="black">Relazione di stima, pagina di solo testo, riga ${i + 1} della perizia</text>`).join("");

/** Una «foto» vera: grana e mezzitoni (pixel a caso fra 60 e 200). */
async function grana(w: number, h: number, seme = 1): Promise<Buffer> {
  const b = Buffer.alloc(w * h * 3);
  let x = seme;
  for (let i = 0; i < b.length; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; b[i] = 60 + (x % 140); }
  return sharp(b, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}
async function pagina(contenuto: string, fotoIn?: { x: number; y: number; w: number; h: number }): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><rect width="800" height="1000" fill="white"/>${contenuto}</svg>`;
  const base = sharp(Buffer.from(svg));
  if (!fotoIn) return base.jpeg().toBuffer();
  return base.composite([{ input: await grana(fotoIn.w, fotoIn.h), left: fotoIn.x, top: fotoIn.y }]).jpeg().toBuffer();
}
const planimetria = () => pagina(LINEE + PIANTA);
const soloTesto = () => pagina(TESTO);
const foto = async () => sharp(await grana(800, 600)).jpeg().toBuffer();
/** Pagina di perizia: una foto con la didascalia sotto. */
const paginaConFoto = () => pagina(`<text x="200" y="700" font-size="20">Foto 3 - soggiorno</text>`, { x: 200, y: 250, w: 400, h: 400 });
/** Pagina mista: pianta e una foto. */
const mista = () => pagina(LINEE + PIANTA, { x: 450, y: 650, w: 260, h: 220 });

describe("gallerie: fuori solo le pagine SENZA foto (Daniele, 21/12 sera)", () => {
  it("fuori: planimetria e pagina di solo testo", async () => {
    expect(await senzaFoto(sharp(await planimetria()))).toBe(true);
    expect(await senzaFoto(sharp(await soloTesto()))).toBe(true);
  });
  it("restano: foto, pagina di perizia con una foto e didascalia, pagina mista (foto più pianta)", async () => {
    expect(await senzaFoto(sharp(await foto()))).toBe(false);
    expect(await senzaFoto(sharp(await paginaConFoto()))).toBe(false);
    expect(await senzaFoto(sharp(await mista()))).toBe(false);
  });
  it("il nome del file non conta: l'esportazione non esclude più «planimetria» o «catastale» per nome", () => {
    expect(readFileSync("src/sito/esporta.ts", "utf8")).not.toMatch(/!~\*\s*'[^']*(planim|catast)/i);
  });
  it("preparazione: la pagina senza foto resta fuori senza lasciare buchi; solo planimetrie = nessuna cartella", async () => {
    const p = await planimetria(), f = await foto(), m = await mista();
    const dir = join(mkdtempSync(join(tmpdir(), "plan-")), "4649918");
    const avvisi: string[] = [];
    const r = await preparaFoto(async (id) => (id.startsWith("p") ? p : id === "m" ? m : f), dir, ["a", "p1", "m"], (t) => avvisi.push(t));
    expect(r).toEqual({ nuove: 2, totale: 2 });
    expect(readdirSync(dir).sort()).toEqual(["1-p.webp", "1.webp", "2.webp"]);
    expect(avvisi).toEqual(["foto 2: planimetria, mappa o pagina di solo testo, fuori dalla galleria"]);
    const vuota = join(mkdtempSync(join(tmpdir(), "plan-")), "1");
    expect(await preparaFoto(async () => p, vuota, ["p1", "p2"])).toEqual({ nuove: 0, totale: 0 });
    expect(existsSync(vuota)).toBe(false);
  });
  it("copia del manifest: quella del 19/12 resta, le planimetrie ne hanno una loro", () => {
    expect(nomeCopia(undefined, false)).toBe("manifest-prima-di-togliere-foto-esterne.json");
    expect(nomeCopia("planimetrie", true)).toBe("manifest-prima-di-togliere-planimetrie.json");
    expect(() => nomeCopia("../x", true)).toThrow();
    expect(() => nomeCopia(undefined, true)).toThrow();
  });
});
