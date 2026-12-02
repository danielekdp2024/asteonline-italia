import { describe, expect, it } from "vitest";
import { bandiera, breveDescrizione, cittaTribunale, modalita, nomeTipologia, occupazione, parole } from "../src/sito/dati.js";

describe("dati pubblici del sito", () => {
  it("tipologia leggibile: l'abitazione vince sulle pertinenze", () => {
    expect(nomeTipologia(["GARAGE_AUTORIMESSA", "APPARTAMENTO"], "box")).toBe("Appartamento");
    expect(nomeTipologia(["ABITAZIONE_IN_VILLINI"], "residenziale")).toBe("Villino");
    expect(nomeTipologia(["NEGOZI_BOTTEGHE"], "commerciale")).toBe("Negozio");
    expect(nomeTipologia([], "terreni")).toBe("Terreno");
  });
  it("etichette prudenti: un dato mancante non diventa 'libero'", () => {
    expect(occupazione("libero")).toBe("libero");
    expect(occupazione("occupato senza titolo")).toBe("occupato");
    expect(occupazione("altro")).toBeNull();
    expect(occupazione(null)).toBeNull();
  });
  it("parole per la ricerca, tribunale, modalità e bandierina", () => {
    expect(parole("Villino con ampio giardino e box auto", "terrazzo")).toEqual(["giardino", "terrazzo", "box"]);
    expect(cittaTribunale("Tribunale di Civitavecchia")).toBe("Civitavecchia");
    expect(modalita("Asincrona Telematica")).toBe("Telematica asincrona");
    const oggi = new Date("2026-11-15T12:00:00");
    expect(bandiera({ dataVendita: new Date("2026-11-20"), pubblicata: null, oggi })).toBe("scadenza");
    expect(bandiera({ dataVendita: new Date("2027-01-20"), pubblicata: new Date("2026-11-12"), oggi })).toBe("nuova");
    expect(bandiera({ dataVendita: new Date("2027-01-20"), pubblicata: new Date("2026-10-01"), oggi })).toBeNull();
  });
});

describe("breveDescrizione (finestra del segnaposto sulla mappa)", () => {
  it("lascia com'è un testo corto e toglie gli spazi doppi", () => {
    expect(breveDescrizione("  Appartamento   al piano terra ")).toBe("Appartamento al piano terra");
  });
  it("niente testo, niente descrizione", () => {
    expect(breveDescrizione(null)).toBeNull();
    expect(breveDescrizione("   ")).toBeNull();
  });
  it("taglia a fine parola entro il limite e aggiunge i puntini", () => {
    const lungo = "Piena proprietà di appartamento ad uso abitativo sito in Roma, via di Torre Angela, composto da ingresso, soggiorno, cucina, due camere, bagno e balcone, oltre cantina al piano seminterrato";
    const b = breveDescrizione(lungo)!;
    expect(b.length).toBeLessThanOrEqual(161);
    expect(b.endsWith("…")).toBe(true);
    expect(lungo.startsWith(b.slice(0, -1))).toBe(true);
    expect(b).not.toMatch(/[ ,]…$/);
  });
});
