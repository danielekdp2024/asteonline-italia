/** Nessuna citazione di provenienza dei dati dove la vede il cliente (Daniele, 19/12/2026), avviso unico col link al PVP. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const AVVISO = "Le informazioni sono elaborate con l'ausilio dell'intelligenza artificiale e possono contenere errori. Prima di presentare un'offerta verifica sempre la documentazione ufficiale dell'asta sul ";
// app.js senza commenti: solo ciò che può finire sulla pagina
const app = readFileSync("sito/app.js", "utf8").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ [^'\n]*$/gm, "");
const index = readFileSync("sito/index.html", "utf8");
const VIETATE = [/Fallco/i, /astalegale/i, /astegiudiziarie|Aste Giudiziarie/, /fonti pubbliche/i, /ripresa dal sito/i, /dati dal PVP/i, /dal Portale/i,
  /pubblicata sul PVP/i, /Descrizione ricavata/i, /Descrizione dall/i, /Fonte:/];

describe("sito senza citazioni di provenienza", () => {
  it("nessuna frase vietata in app.js e index.html", () => {
    for (const rx of VIETATE) {
      expect([String(rx), rx.test(app)]).toEqual([String(rx), false]);
      expect([String(rx), rx.test(index)]).toEqual([String(rx), false]);
    }
  });
  it("l'avviso è quello esatto, col link al Portale delle Vendite Pubbliche", () => {
    expect(index.split(AVVISO).length - 1).toBe(3); // domande, documenti ufficiali (sostituito nella scheda), piè di pagina
    expect(index).toContain(AVVISO + '<a href="https://pvp.giustizia.it" target="_blank" rel="noopener">Portale delle Vendite Pubbliche</a>.');
    expect(app.replace(/\\'/g, "'")).toContain(AVVISO + '<a href="');
    expect(app).toContain("https://pvp.giustizia.it/pvp/it/detail_annuncio.page?idAnnuncio=");
  });
  it("la scheda mette l'avviso con il link all'asta", () => {
    expect(app).toMatch(/\$\('sc-avvertenza'\)\.innerHTML = avvertenza\(a\.id\)/);
    expect(index).toMatch(/id="sc-avvertenza"/);
  });
});
