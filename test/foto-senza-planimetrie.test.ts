import { mkdtempSync, readdirSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { eDisegno, preparaFoto, RX_NOME_PLANIMETRIA } from "../src/sito/foto.js";
import { nomeCopia } from "../src/sito/togli-foto-esterne.js";

/** Una «planimetria»: foglio bianco con qualche linea nera sottile. */
async function disegno(): Promise<Buffer> {
  const linee = Array.from({ length: 12 }, (_, i) => `<line x1="${60 + i * 50}" y1="80" x2="${60 + i * 50}" y2="900" stroke="black" stroke-width="3"/>`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><rect width="800" height="1000" fill="white"/>${linee}<rect x="100" y="200" width="500" height="400" fill="none" stroke="black" stroke-width="4"/></svg>`;
  return sharp(Buffer.from(svg)).jpeg().toBuffer();
}
/** Una «foto»: colori e mezzitoni ovunque. */
async function foto(): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><defs><linearGradient id="g"><stop offset="0" stop-color="#3a6ea5"/><stop offset="1" stop-color="#c8a060"/></linearGradient></defs><rect width="800" height="600" fill="url(#g)"/></svg>`;
  return sharp(Buffer.from(svg)).jpeg().toBuffer();
}

describe("planimetrie fuori dalle gallerie (Daniele, 21/12)", () => {
  it("il nome del file: planimetrie e mappe catastali, non le foto", () => {
    const rx = new RegExp(RX_NOME_PLANIMETRIA, "i");
    for (const n of ["planimetria appartamento.jpg", "all.2_planimetrie_catastali.jpg", "x Planimetria catastale - Box_page-0001.jpg", "Estratto CATASTALE.png"])
      expect(rx.test(n)).toBe(true);
    for (const n of ["foto1.jpg", "IMG_2045.jpeg", "facciata.jpg"]) expect(rx.test(n)).toBe(false);
  });
  it("l'esportazione esclude per nome del file, guardando solo il nome e non le cartelle", () => {
    const sql = readFileSync("src/sito/esporta.ts", "utf8");
    expect(sql).toContain("regexp_replace(split_part(i.url_pvp, '?', 1), '^.*/', '') !~* '${RX_NOME_PLANIMETRIA}'");
  });
  it("i pixel: un disegno è riconosciuto, una foto no", async () => {
    expect(await eDisegno(sharp(await disegno()))).toBe(true);
    expect(await eDisegno(sharp(await foto()))).toBe(false);
  });
  it("preparazione: il disegno resta fuori senza lasciare buchi; solo disegni = nessuna cartella", async () => {
    const d = await disegno(), f = await foto();
    const dir = join(mkdtempSync(join(tmpdir(), "plan-")), "4649918");
    const avvisi: string[] = [];
    const r = await preparaFoto(async (id) => (id.startsWith("p") ? d : f), dir, ["a", "p1", "b"], (t) => avvisi.push(t));
    expect(r).toEqual({ nuove: 2, totale: 2 });
    expect(readdirSync(dir).sort()).toEqual(["1-p.webp", "1.webp", "2.webp"]);
    expect(avvisi).toEqual(["foto 2: planimetria o pagina di documento, fuori dalla galleria"]);
    const vuota = join(mkdtempSync(join(tmpdir(), "plan-")), "1");
    expect(await preparaFoto(async () => d, vuota, ["p1", "p2"])).toEqual({ nuove: 0, totale: 0 });
    expect(existsSync(vuota)).toBe(false);
  });
  it("copia del manifest: quella del 19/12 resta, le planimetrie ne hanno una loro", () => {
    expect(nomeCopia(undefined, false)).toBe("manifest-prima-di-togliere-foto-esterne.json");
    expect(nomeCopia("planimetrie", true)).toBe("manifest-prima-di-togliere-planimetrie.json");
    expect(() => nomeCopia("../x", true)).toThrow();
    expect(() => nomeCopia(undefined, true)).toThrow();
  });
});
