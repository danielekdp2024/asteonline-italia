import { describe, expect, it } from "vitest";
import { bandiera, cittaTribunale, modalita, nomeTipologia, occupazione, parole } from "../src/sito/dati.js";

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

describe("regioni sul sito", () => {
  it("le regioni in caricamento (sulSito: false) restano fuori, le altre e quelle ignote entrano", async () => {
    const { regioneSulSito } = await import("../src/fasi/contesto.js");
    const { ZONE } = await import("../config/zone.js");
    for (const z of ZONE) expect(regioneSulSito(z.regione)).toBe(z.sulSito !== false);
    expect(regioneSulSito(null)).toBe(true);
    expect(regioneSulSito("LAZIO")).toBe(regioneSulSito("Lazio"));
  });
});
