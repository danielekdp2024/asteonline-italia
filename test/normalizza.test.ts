import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { categoriaInterna } from "../src/normalizza/categorie.js";
import { anagraficaDaFiltri, Geografia, slug } from "../src/normalizza/geografia.js";
import { righeDaDettaglio } from "../src/normalizza/asta.js";
import { dataOraPvp, statoAsta } from "../src/normalizza/stato.js";
import { Dettaglio, valida } from "../src/pvp/schemi.js";
import { urlAllegato } from "../src/pvp/dettaglio.js";

const fixture = (id: number) => JSON.parse(readFileSync(`test/fixtures/dettaglio-${id}.json`, "utf8"));
const geo = new Geografia(anagraficaDaFiltri(JSON.parse(readFileSync("test/fixtures/filtri.json", "utf8"))));

describe("categorie", () => {
  it("residenziale con cantina resta residenziale", () => {
    expect(categoriaInterna("IMMOBILI", "IMMOBILE_RESIDENZIALE", ["ABITAZIONE_TIPO_CIV", "CANTINA"])).toBe("residenziale");
  });
  it("solo garage/posto auto → box", () => {
    expect(categoriaInterna("IMMOBILI", "IMMOBILE_RESIDENZIALE", ["GARAGE_AUTORIMESSA"])).toBe("box");
    expect(categoriaInterna("IMMOBILI", "ALTRA_CATEGORIA", ["POSTO_AUTO", "CANTINA"])).toBe("box");
  });
  it("terreni, commerciale, industriale", () => {
    expect(categoriaInterna("IMMOBILI", "ALTRA_CATEGORIA", ["TERRENO"])).toBe("terreni");
    expect(categoriaInterna("IMMOBILI", "IMMOBILE_COMMERCIALE", ["NEGOZIO"])).toBe("commerciale");
    expect(categoriaInterna("IMMOBILI", "IMMOBILE_INDUSTRIALE", ["OPIFICI"])).toBe("industriale");
  });
  it("mobili, crediti, aziende", () => {
    expect(categoriaInterna("MOBILI", "AUTOVEICOLI_E_CICLI", ["AUTOVETTURE"])).toBe("beni_mobili");
    expect(categoriaInterna("VALORI/CREDITI", "CREDITI", [])).toBe("crediti_societa");
    expect(categoriaInterna("AZIENDE", "QUOTA_SOCIETARIA", [])).toBe("crediti_societa");
  });
});

describe("date e stato", () => {
  it("converte le date del PVP", () => {
    expect(dataOraPvp("18/02/2027", "14:00")).toBe("2027-02-18T14:00:00");
    expect(dataOraPvp("01/03/2027", "9:30")).toBe("2027-03-01T09:30:00");
  });
  it("asta conclusa deserta", () => {
    const d = valida(Dettaglio, fixture(4567080).dettaglio, "test");
    expect(statoAsta(d)).toBe("deserta");
  });
  it("asta futura in corso", () => {
    const d = valida(Dettaglio, fixture(4657704).dettaglio, "test");
    expect(statoAsta(d, "2026-11-09T12:00:00")).toBe("in_corso");
  });
});

describe("geografia", () => {
  it("slug SEO", () => {
    expect(slug("Sant'Angelo Romano")).toBe("sant-angelo-romano");
    expect(slug("Civita Castellana")).toBe("civita-castellana");
  });
  it("risolve da codici ISTAT e da nomi", () => {
    expect(geo.risolvi({ codProvincia: "RM", codComune: 58091 })).toMatchObject({
      sigla_provincia: "RM", comune: "Roma", regione: "Lazio",
    });
    expect(geo.risolvi({ provinciaTesto: "Viterbo", cittaTesto: "VITERBO" })).toMatchObject({
      sigla_provincia: "VT", comune: "Viterbo", regione: "Lazio", cod_regione: 8, // numerazione PVP, non ISTAT
    });
  });
});

describe("righe database", () => {
  it("mappa una scheda reale", () => {
    const f = fixture(4657704);
    const d = valida(Dettaglio, f.dettaglio, "test");
    const { asta, allegati, beni } = righeDaDettaglio(d, f.dettaglio, geo);
    expect(asta).toMatchObject({
      id_annuncio: 4657704,
      id_lotto: 2509425,
      tribunale: "Tribunale di Roma",
      procedura: "73",
      anno_procedura: 2025,
      prezzo_base: 285000,
      offerta_minima: 213750,
      data_ora_vendita: "2027-02-18T14:00:00",
      sigla_provincia: "RM",
      comune: "Roma",
      categoria: "residenziale",
      cap: "00189",
    });
    expect(allegati.map((a) => a.tipo).sort()).toEqual(["AVEND", "ORDIN"]);
    expect(beni.length).toBe(2);
  });
  it("URL allegato codificato", () => {
    expect(urlAllegato("https://resource-pvp.giustizia.it", "/allegati/1/Avviso di vendita.pdf?versionId=x")).toBe(
      "https://resource-pvp.giustizia.it/allegati/1/Avviso%20di%20vendita.pdf?versionId=x",
    );
  });
  it("URL allegato con un % letterale nel nome (caso reale: asta 4599437)", () => {
    expect(urlAllegato("https://h", "/a/1/quota 50%.pdf")).toBe("https://h/a/1/quota%2050%25.pdf");
  });
});

import { unici } from "../src/fasi/dettagli.js";
describe("doppioni (caso reale: asta 4622450 inclusa nelle sue stesse vendite precedenti)", () => {
  it("tiene una sola riga per chiave, l'ultima", () => {
    const st = [{ id_annuncio: 1, esito: null }, { id_annuncio: 2, esito: "ASDES" }, { id_annuncio: 1, esito: "AGGIU" }];
    expect(unici(st, (s) => s.id_annuncio)).toEqual([{ id_annuncio: 1, esito: "AGGIU" }, { id_annuncio: 2, esito: "ASDES" }]);
  });
});

describe("confronto elenco PVP / database", async () => {
  const { eCambiata } = await import("../src/fasi/nuove.js");
  const el = (x: object) => ({ id: 1, tipoLotto: "IMMOBILI", dataPubblicazione: "2026-11-01", ...x }) as any;
  const db = { prezzo_base: "145000.00", offerta_minima: "108750.00", vendita: "2026-12-22T14:00" };
  it("stessi dati: non cambiata", () => {
    expect(eCambiata(el({ prezzoBaseAsta: 145000, offertaMinima: 108750, dataOraVendita: "2026-12-22T14:00:00" }), db)).toBe(false);
  });
  it("ribasso o rinvio: cambiata", () => {
    expect(eCambiata(el({ prezzoBaseAsta: 116000, offertaMinima: 87000, dataOraVendita: "2026-12-22T14:00:00" }), db)).toBe(true);
    expect(eCambiata(el({ prezzoBaseAsta: 145000, offertaMinima: 108750, dataOraVendita: "2027-02-10T14:00:00" }), db)).toBe(true);
  });
  it("offerta minima assente nell'elenco: non basta per dirla cambiata", () => {
    expect(eCambiata(el({ prezzoBaseAsta: 145000, offertaMinima: null, dataOraVendita: "2026-12-22T14:00:00" }), db)).toBe(false);
  });
});
