/** Via da Aruba le foto prese da siti diversi dal PVP (Daniele, 19/12/2026). */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { leggiElenco, manifestSenza, RX_FOTO } from "../src/sito/togli-foto-esterne.js";

describe("togli-foto-esterne", () => {
  it("cancella solo le foto preparate dal giro", () => {
    for (const n of ["1.webp", "12.webp", "1-p.webp"]) expect(RX_FOTO.test(n)).toBe(true);
    for (const n of ["indice.json", "1.jpg", "perizia.pdf", ".htaccess", "a1.webp"]) expect(RX_FOTO.test(n)).toBe(false);
  });
  it("legge l'elenco e rifiuta righe strane", () => {
    expect(leggiElenco("# commento\n4403627\n\n4587700\n4403627\n")).toEqual([4403627, 4587700]);
    expect(() => leggiElenco("4403627\n../x\n")).toThrow(/riga non valida/);
  });
  it("il manifest perde solo le aste tolte (foto, fotoN, file delle foto)", () => {
    const m = {
      cartella: "/www.x.it",
      foto: [1, 2, 3],
      fotoN: { "1": 2, "2": 1, "3": 4 },
      file: { "dati/foto/1/1.webp": "a", "dati/foto/1/1-p.webp": "b", "dati/foto/2/1.webp": "c", "dati/aste/1.json": "d", "dati/foto/12/1.webp": "e", "index.html": "f" },
    };
    const n = manifestSenza(m, [1, 3]);
    expect(n.foto).toEqual([2]);
    expect(n.fotoN).toEqual({ "2": 1 });
    expect(Object.keys(n.file).sort()).toEqual(["dati/aste/1.json", "dati/foto/12/1.webp", "dati/foto/2/1.webp", "index.html"]);
    expect(n.cartella).toBe("/www.x.it");
    expect(m.foto).toEqual([1, 2, 3]); // l'originale non cambia
  });
  it("l'elenco del 19/12: 1.578 aste, tutte numeri", () => {
    const ids = leggiElenco(readFileSync("elenchi/2026-12-19_aste-foto-fallco-su-aruba.txt", "utf8"));
    expect(ids.length).toBe(1578);
  });
  it("il workflow cancella solo con «togli» e sta nel gruppo della raccolta", () => {
    const y = readFileSync(".github/workflows/togli-foto-esterne.yml", "utf8");
    expect(y).toMatch(/group: raccolta-pvp/);
    expect(y).toMatch(/default: false/);
    expect(y).toMatch(/inputs\.togli == 'true' && '--togli' \|\| ''/);
    expect(y).not.toMatch(/schedule|push:|pull_request/);
  });
});
