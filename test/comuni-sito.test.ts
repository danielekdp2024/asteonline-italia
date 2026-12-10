import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { capoluoghi, chiave } from "../src/sito/comuni.js";

describe("elenco dei comuni del sito", () => {
  it("riconosce i capoluoghi, anche con nomi doppi e più capoluoghi", () => {
    const prov = [{ sigla: "VT", nome: "Viterbo" }, { sigla: "PU", nome: "Pesaro e Urbino" }, { sigla: "BT", nome: "Barletta-Andria-Trani" }];
    const com = [{ nome: "Viterbo", sigla: "VT" }, { nome: "Tuscania", sigla: "VT" }, { nome: "Pesaro", sigla: "PU" }, { nome: "Urbino", sigla: "PU" },
      { nome: "Andria", sigla: "BT" }, { nome: "Bisceglie", sigla: "BT" }];
    expect([...capoluoghi(prov, com)].sort()).toEqual(["BT|Andria", "PU|Pesaro", "PU|Urbino", "VT|Viterbo"]);
  });
  it("chiave senza accenti, apostrofi e spazi", () => {
    expect(chiave("Sant'Angelo a Cupolo")).toBe("santangeloacupolo");
    expect(chiave("Città di Castello")).toBe("cittadicastello");
  });
  it("il file pubblicato ha tutte le province con almeno un capoluogo", () => {
    const d = JSON.parse(readFileSync("sito/assets/comuni.json", "utf8")) as { p: Record<string, string[]>; c: [string, string, number][] };
    expect(d.c.length).toBeGreaterThan(7800);
    for (const s of Object.keys(d.p)) expect(d.c.some((c) => c[1] === s && c[2] === 1), `capoluogo di ${s}`).toBe(true);
  });
});
