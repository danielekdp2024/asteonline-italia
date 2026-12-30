/** Foto escluse una per una: immagini Google e viste dall'alto (Daniele, 28/12/2026). */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fotoDichiarate } from "../src/sito/dati.js";
import { fotoGalleria, leggiFotoEscluse, senzaEscluse } from "../src/sito/foto.js";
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
  it("l'elenco vero: 108 immagini del 28/12 (72 online e 36 oltre l'ottava foto) più 4681481/01 del 30/12, nessun doppione", () => {
    const testo = readFileSync("elenchi/foto-escluse.txt", "utf8");
    const s = leggiFotoEscluse(testo);
    expect(s.size).toBe(109);
    expect(testo.split("\n").filter((r) => r.includes("non online")).length).toBe(36);
  });
  it("l'elenco delle aste con immagini Google online: 57 aste", () => {
    expect(leggiElenco(readFileSync("elenchi/2026-12-28_aste-con-immagini-google-online.txt", "utf8"))).toHaveLength(57);
  });
  it("gallerie già online identiche, numero di foto compreso (Daniele, 29/12): le escluse contano solo per le aste nuove", () => {
    const g = "g1234567890";
    const otto = ["a", "b", g, "c", "d", "e", "f", "h"].map((x) => (x.length > 1 ? x : x.repeat(11)));
    const escluse = new Set([g]);
    // asta online: stesse foto e stesso numero di prima (come main, senza l'elenco delle escluse)
    expect(fotoGalleria(otto, escluse, true, 8)).toEqual(otto);
    const prima = (n: number, contate: number | null) => fotoDichiarate(n, { online: true, manifestNoto: true, contate });
    for (const contate of [null, 8, 5]) expect(prima(fotoGalleria(otto, escluse, true, 8).length, contate)).toBe(prima(otto.length, contate));
    // anche con sole immagini Google: la galleria online non passa a 0 foto
    expect(fotoGalleria([g], escluse, true, 8)).toEqual([g]);
    expect(prima(fotoGalleria([g], escluse, true, 8).length, 1)).toBe(1);
    // asta nuova: le escluse restano fuori
    expect(fotoGalleria(otto, escluse, false, 8)).toEqual(otto.filter((x) => x !== g));
  });
  it("la scelta della galleria usa fotoGalleria per le aste online", () => {
    // con la #141 la scelta passa da sceltaGalleria, che per le aste online usa fotoGalleria(…, true, …)
    const s = readFileSync("src/sito/foto.ts", "utf8");
    expect(s).toContain("tutte: fotoGalleria((foto ?? []).map((f) => f.drive_file_id), escluse, true, quante)");
  });
});
