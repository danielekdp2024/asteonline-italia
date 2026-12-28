/** Foto escluse una per una: immagini Google e viste dall'alto (Daniele, 28/12/2026). */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { leggiFotoEscluse, senzaEscluse } from "../src/sito/foto.js";
import { leggiElenco } from "../src/sito/togli-foto-esterne.js";

describe("foto escluse", () => {
  it("legge gli id e ignora commenti e righe vuote", () => {
    const s = leggiFotoEscluse("# titolo\n\n1QsZZ6k41ZdlVZHlBf6kMu96CB5NtsjPH  # 4635993/01 — Google certo\n");
    expect([...s]).toEqual(["1QsZZ6k41ZdlVZHlBf6kMu96CB5NtsjPH"]);
    expect(() => leggiFotoEscluse("../x\n")).toThrow(/riga non valida/);
  });
  it("toglie solo le foto escluse: le altre restano, nello stesso ordine", () => {
    expect(senzaEscluse(["a1234567890", "g1234567890", "b1234567890"], new Set(["g1234567890"]))).toEqual(["a1234567890", "b1234567890"]);
  });
  it("l'elenco vero: 108 immagini (72 online e 36 oltre l'ottava foto), nessun doppione", () => {
    const testo = readFileSync("elenchi/foto-escluse.txt", "utf8");
    const s = leggiFotoEscluse(testo);
    expect(s.size).toBe(108);
    expect(testo.split("\n").filter((r) => r.includes("non online")).length).toBe(36);
  });
  it("l'elenco delle aste con immagini Google online: 57 aste", () => {
    expect(leggiElenco(readFileSync("elenchi/2026-12-28_aste-con-immagini-google-online.txt", "utf8"))).toHaveLength(57);
  });
});
