/**
 * Seconda lettura per la pagina della perizia (PR 4): la citazione serve solo al controllo e non esce mai.
 * Testi inventati: nessun dato di una perizia vera.
 */
import { describe, expect, it } from "vitest";
import { ARGOMENTI, TETTO_TOKEN, leggiPagine, normalizza, pagineVerificate, testoConPagine, type FilePerizia } from "../src/perizie/pagine.js";

const FILE: FilePerizia[] = [{ pagine: [
  { n: 5, testo: "QUESITO 4. Stato di occupazione.\nL'immobile risulta abitato\ndall'esecutato e dalla sua famiglia." },
  { n: 6, testo: "QUESITO 5. Conformità.\nLa planimetria catastale non è conforme allo stato dei luoghi per una diversa distribuzione interna." },
  { n: 9, testo: "Indice. Occupazione pag. 5. Conformità pag. 6." },
] }];
const finto = (pagine: unknown[], stop = "end_turn") => {
  const viste: any[] = [];
  const client = { messages: { parse: async (p: unknown) => { viste.push(p); return { stop_reason: stop, parsed_output: { pagine }, usage: { input_tokens: 100, output_tokens: 20 } }; } } };
  return { client: client as any, viste };
};

describe("pagina della perizia: seconda lettura", () => {
  it("i marcatori portano il numero della pagina nel file, anche quando si manda solo una parte delle pagine", () => {
    expect(testoConPagine(FILE[0])).toContain("=== pagina 5 ===\nQUESITO 4");
    expect(testoConPagine(FILE[0])).toContain("=== pagina 9 ===\nIndice");
    expect(testoConPagine(FILE[0])).not.toContain("=== pagina 1 ===");
  });

  it("una pagina resta solo se la citazione sta davvero in quella pagina; a capo, accenti e maiuscole non contano", () => {
    const risposta = { pagine: [
      { argomento: "occupazione" as const, file: 1, pagina: 5, citazione: "L'immobile risulta abitato dall'esecutato e dalla sua famiglia" },
      { argomento: "conformità catastale" as const, file: 1, pagina: 6, citazione: "la planimetria catastale non e conforme allo STATO dei luoghi" },
      { argomento: "agibilità" as const, file: 1, pagina: 6, citazione: "il certificato di agibilità non è stato rilasciato" },   // inventata
      { argomento: "formalità che restano" as const, file: 1, pagina: 7, citazione: "servitù di passaggio a favore del fondo" }, // pagina che non c'è
      { argomento: "spese condominiali" as const, file: 2, pagina: 5, citazione: "L'immobile risulta abitato dall'esecutato" },  // file che non c'è
      { argomento: "costi di regolarizzazione" as const, file: 1, pagina: 6, citazione: "non è conforme" },                     // troppo corta
    ] };
    const v = pagineVerificate(risposta, FILE);
    expect(v.pagine).toEqual([{ argomento: "occupazione", file: 1, pagina: 5 }, { argomento: "conformità catastale", file: 1, pagina: 6 }]);
    expect(v.scartate).toBe(4);
    // la citazione giusta ma nella pagina sbagliata (l'indice) non vale
    expect(pagineVerificate({ pagine: [{ argomento: "occupazione", file: 1, pagina: 9, citazione: "L'immobile risulta abitato dall'esecutato" }] }, FILE).pagine).toEqual([]);
    expect(normalizza("  L'immobile\nè  CONFORME. ")).toBe("l immobile e conforme");
  });

  it("la risposta non porta mai la citazione, e chiede solo gli argomenti che hanno un dato", async () => {
    const { client, viste } = finto([{ argomento: "occupazione", file: 1, pagina: 5, citazione: "L'immobile risulta abitato dall'esecutato e dalla sua famiglia" }]);
    const r = await leggiPagine(client, "2", FILE, { occupazione: "occupato dal debitore", agibilità: "  " });
    expect(r).toEqual({ pagine: [{ argomento: "occupazione", file: 1, pagina: 5 }], scartate: 0, stop: "end_turn", tokenIngresso: 100, tokenUscita: 20 });
    expect(JSON.stringify(r)).not.toMatch(/citazione|abitato|famiglia/);
    const ultimo = viste[0].messages[0].content.at(-1).text as string;
    expect(ultimo).toContain("Lotto: 2");
    expect(ultimo).toContain("- occupazione: occupato dal debitore");
    expect(ultimo).not.toContain("agibilità");
    expect(viste[0].max_tokens).toBe(TETTO_TOKEN);
    expect(TETTO_TOKEN).toBeGreaterThanOrEqual(4000);
  });

  it("niente da chiedere o niente pagine: nessuna chiamata; risposta interrotta: nessuna pagina", async () => {
    const a = finto([]);
    expect((await leggiPagine(a.client, null, FILE, {})).pagine).toEqual([]);
    expect((await leggiPagine(a.client, null, [{ pagine: [] }], { occupazione: "libero" })).pagine).toEqual([]);
    expect(a.viste).toHaveLength(0);
    const b = finto([{ argomento: "occupazione", file: 1, pagina: 5, citazione: "L'immobile risulta abitato dall'esecutato" }], "max_tokens");
    expect((await leggiPagine(b.client, null, FILE, { occupazione: "occupato" })).pagine).toEqual([]);
  });

  it("le formalità da cancellare e il valore di stima per ora non si chiedono", () => {
    expect(ARGOMENTI).toEqual(["occupazione", "conformità catastale", "conformità urbanistica", "costi di regolarizzazione", "formalità che restano", "spese condominiali", "agibilità"]);
  });
});
