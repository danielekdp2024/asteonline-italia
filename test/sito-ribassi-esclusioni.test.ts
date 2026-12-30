/**
 * «I maggiori ribassi rispetto alla perizia»: le sette regole che tengono fuori dalla classifica i dati sbagliati
 * (Daniele, 22/12/2026). Escludono i dati sbagliati, non quelli scomodi: nessuna regola guarda occupazione, conformità
 * o problemi gravi. Tutte le aste di questo file sono FINTE (numeri e importi inventati).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ammessaAiRibassi, entroIlTetto, RIBASSO_MASSIMO, lottiPerProcedura, motiviEsclusione, QUOTA_O_DIRITTO_PARZIALE, type DatiRibasso } from "../src/sito/ribassi.js";
import { datiPubblici, verificaPubblico, type Riga } from "../src/sito/pubblico.js";

/** Un'asta pulita: lotto unico, piena proprietà, stima 60.000, base 40.000, offerta minima 30.000 (ribasso 50%). */
const dati = (campi: Partial<DatiRibasso> = {}): DatiRibasso => ({
  valoreStima: 60000, offertaMinima: 30000, prezzoBase: 40000, descrizione: "Piena proprietà di appartamento al piano primo.",
  numeroLotto: "LOTTO UNICO", lottiInVendita: 1, esitoLotto: null, valoreMercato: null, categoria: "residenziale", mq: 80, ...campi,
});

describe("classifica dei ribassi: chi entra", () => {
  it("un'asta con i due importi, offerta minima sotto la stima e nessun segnale entra", () => {
    expect(motiviEsclusione(dati())).toEqual([]);
    expect(ammessaAiRibassi(dati())).toBe(true);
  });

  it("senza stima, senza offerta minima o con l'offerta minima non inferiore alla stima non entra", () => {
    expect(ammessaAiRibassi(dati({ valoreStima: null }))).toBe(false);
    expect(ammessaAiRibassi(dati({ offertaMinima: null }))).toBe(false);
    expect(ammessaAiRibassi(dati({ valoreStima: 30000, offertaMinima: 30000 }))).toBe(false);
    expect(ammessaAiRibassi(dati({ valoreStima: 25000, offertaMinima: 30000 }))).toBe(false);
  });

  it("tetto del 60%: un ribasso più alto non entra, anche se nessuna delle sette regole lo segnala", () => {
    // stima 200.000, base 12.000, offerta minima 9.000: −95% dopo molte vendite deserte. Dati coerenti, ma sopra il tetto.
    const a = dati({ valoreStima: 200000, prezzoBase: 12000, offertaMinima: 9000 });
    expect(motiviEsclusione(a)).toEqual([]);
    expect(ammessaAiRibassi(a)).toBe(false);
    expect(RIBASSO_MASSIMO).toBe(0.6);
  });

  it("tetto del 60%: il 60% esatto entra, appena sopra no", () => {
    const con = (offertaMinima: number) => dati({ valoreStima: 100000, prezzoBase: offertaMinima / 0.75, offertaMinima });
    expect(ammessaAiRibassi(con(50000))).toBe(true);      // 50%
    expect(ammessaAiRibassi(con(40000.01))).toBe(true);   // 59,99999%
    expect(ammessaAiRibassi(con(40000))).toBe(true);      // 60% esatto
    expect(ammessaAiRibassi(con(39999))).toBe(false);     // 60,001%
    expect(ammessaAiRibassi(con(39500))).toBe(false);     // 60,5%: sulla carta sarebbe «−60%», ma supera il tetto
    expect(ammessaAiRibassi(con(30000))).toBe(false);     // 70%
    // importi con i centesimi: 14.883,75 su 37.209,38 è il 60,0000…% e deve entrare
    expect(entroIlTetto(37209.38, 14883.75)).toBe(true);
    expect(entroIlTetto(37300, 14883.75)).toBe(false);
  });
});

describe("classifica dei ribassi: le sette regole di esclusione", () => {
  it("1. offerta minima fuori dal 50-100% del prezzo base (2.000 € su una base di 180.000 €), o prezzo base mancante", () => {
    expect(motiviEsclusione(dati({ prezzoBase: 180000, offertaMinima: 2000 }))).toContain("offerta minima fuori dal 50-100% del prezzo base");
    expect(motiviEsclusione(dati({ prezzoBase: 40000, offertaMinima: 45000 }))).toContain("offerta minima fuori dal 50-100% del prezzo base");
    expect(motiviEsclusione(dati({ prezzoBase: null }))).toContain("offerta minima fuori dal 50-100% del prezzo base");
    // i casi normali: 75% del prezzo base, e offerta minima pari al prezzo base
    expect(motiviEsclusione(dati({ prezzoBase: 40000, offertaMinima: 30000 }))).toEqual([]);
    expect(motiviEsclusione(dati({ prezzoBase: 40000, offertaMinima: 40000 }))).toEqual([]);
    expect(motiviEsclusione(dati({ prezzoBase: 40000, offertaMinima: 20000 }))).toEqual([]);
  });

  it("2. importo sotto 1.000 € (base 109 €)", () => {
    expect(motiviEsclusione(dati({ prezzoBase: 109, offertaMinima: 82 }))).toContain("importo sotto 1.000 €");
    expect(motiviEsclusione(dati({ prezzoBase: 1200, offertaMinima: 900 }))).toContain("importo sotto 1.000 €");
    expect(motiviEsclusione(dati({ prezzoBase: 1400, offertaMinima: 1050, valoreStima: 20000 }))).toEqual([]);
  });

  it("3. quota o diritto parziale detti nell'avviso", () => {
    for (const d of [
      "Quota 1/24 di proprietà di unità immobiliare ad uso abitativo.",
      "Quota pari a 1/2 della piena proprietà di villino.",
      "Diritto di 1/3 di proprietà su terreno agricolo.",
      "Nuda proprietà di appartamento al piano terra.",
      "Diritto di usufrutto su locale commerciale.",
      "Diritto di superficie su posto auto.",
      "Proprietà indivisa di fabbricato rurale.",
    ]) {
      expect(QUOTA_O_DIRITTO_PARZIALE.test(d), d).toBe(true);
      expect(motiviEsclusione(dati({ descrizione: d })), d).toContain("quota o diritto parziale nell'avviso");
    }
    for (const d of ["Piena proprietà di appartamento con cantina.", "Villino a schiera su due piani, mq 120.", null])
      expect(motiviEsclusione(dati({ descrizione: d })), String(d)).toEqual([]);
  });

  it("4. più lotti e perizia non confermata su questo lotto", () => {
    const m = "più lotti, lotto non confermato";
    expect(motiviEsclusione(dati({ numeroLotto: "4" }))).toContain(m);                                    // lotto 4, nessuna conferma
    expect(motiviEsclusione(dati({ numeroLotto: "4", esitoLotto: "non_verificato" }))).toContain(m);
    expect(motiviEsclusione(dati({ numeroLotto: "LOTTO UNICO", lottiInVendita: 3 }))).toContain(m);        // «unico» ma tre lotti in vendita
    expect(motiviEsclusione(dati({ numeroLotto: "1", lottiInVendita: 2 }))).toContain(m);
    // lotto confermato sulla perizia: entra anche se i lotti sono tanti
    expect(motiviEsclusione(dati({ numeroLotto: "11", lottiInVendita: 12, esitoLotto: "confermato" }))).toEqual([]);
    // lotto unico davvero: non serve la conferma
    for (const n of ["LOTTO UNICO", "lotto unico", "UNICO", "1", "", null]) expect(motiviEsclusione(dati({ numeroLotto: n })), String(n)).toEqual([]);
  });

  it("5. stima e valore di mercato della stessa perizia lontani più di tre volte", () => {
    const m = "stima e valore di mercato incoerenti";
    expect(motiviEsclusione(dati({ valoreMercato: 18000 }))).toContain(m);     // stima 60.000, mercato 18.000
    expect(motiviEsclusione(dati({ valoreMercato: 210000 }))).toContain(m);
    expect(motiviEsclusione(dati({ valoreMercato: 72000 }))).toEqual([]);
    expect(motiviEsclusione(dati({ valoreMercato: null }))).toEqual([]);
  });

  it("6. stima al m² impossibile per una casa (stima con tre zeri in più); non vale per le altre categorie", () => {
    const m = "stima al m² impossibile";
    expect(motiviEsclusione(dati({ valoreStima: 185000000, mq: 185, prezzoBase: 25000, offertaMinima: 18750 }))).toContain(m);
    expect(motiviEsclusione(dati({ valoreStima: 5000, mq: 90, prezzoBase: 4000, offertaMinima: 3000 }))).toContain(m);   // 55 €/m²
    expect(motiviEsclusione(dati({ valoreStima: 5000, mq: 90, prezzoBase: 4000, offertaMinima: 3000, categoria: "terreni" }))).toEqual([]);
    expect(motiviEsclusione(dati({ mq: null }))).toEqual([]);
  });

  it("7. stima oltre venti volte il prezzo base", () => {
    const m = "stima oltre 20 volte il prezzo base";
    expect(motiviEsclusione(dati({ valoreStima: 159000000, prezzoBase: 159000, offertaMinima: 119250, mq: null }))).toContain(m);
    expect(motiviEsclusione(dati({ valoreStima: 900000, prezzoBase: 40000, offertaMinima: 30000, mq: 300 }))).toContain(m);  // 22,5 volte
    expect(motiviEsclusione(dati({ valoreStima: 760000, prezzoBase: 40000, offertaMinima: 30000, mq: 300 }))).toEqual([]);   // 19 volte
  });

  it("nessuna regola guarda occupazione, conformità o problemi gravi", () => {
    const sorgente = readFileSync("src/sito/ribassi.ts", "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    expect(sorgente).not.toMatch(/occupa|abus|conformit|difform|grav|testi_perizia|problemiGravi|RISERVATO/i);
  });
});

describe("classifica dei ribassi: i lotti in vendita per procedura", () => {
  it("conta le aste della stessa procedura (tribunale, numero, anno); senza procedura vale 1", () => {
    const righe = [
      { tribunale: "Tribunale di Viterbo", procedura: "12", anno_procedura: 2024 },
      { tribunale: "Tribunale di Viterbo", procedura: "12", anno_procedura: 2024 },
      { tribunale: "Tribunale di Viterbo", procedura: "12", anno_procedura: 2023 },
      { tribunale: "Tribunale di Latina", procedura: "12", anno_procedura: 2024 },
      { tribunale: null, procedura: null, anno_procedura: null },
      { tribunale: null, procedura: null, anno_procedura: null },
    ];
    const lotti = lottiPerProcedura(righe);
    expect(righe.map(lotti)).toEqual([2, 2, 1, 1, 1, 1]);
  });
});

describe("classifica dei ribassi: cosa esce nei file pubblici", () => {
  const OGGI = new Date("2026-12-22T10:00:00Z");
  const riga = (campi: Partial<Riga> = {}): Riga => ({
    id_annuncio: "9000002", categoria: "residenziale", tipologie_pvp: ["APPARTAMENTO"], comune: "Viterbo", sigla_provincia: "VT",
    provincia: "Viterbo", regione: "Lazio", regione_stimata: "Lazio", tribunale: "Tribunale di Viterbo", procedura: "12", anno_procedura: 2024,
    numero_lotto: "LOTTO UNICO", indirizzo: "Via Roma 3", descrizione: "Piena proprietà di appartamento al piano primo.",
    prezzo_base: "40000.00", offerta_minima: "30000.00", rialzo_minimo: "1000.00", tipo_vendita: "SENZA_INCANTO",
    modalita_vendita: "TELEMATICA_ASINCRONA", vendita: "2027-02-16T10:00", termine: "2027-02-15T12:00", scaduta: false, termine_da_verificare: false, data_pubblicazione: new Date("2026-12-01"),
    ultimo_controllo: new Date("2026-12-22T04:00:00Z"), link_pvp: "https://pvp.giustizia.it/pvp/it/detail_annuncio.page?idAnnuncio=9000002",
    lat: 42.42, lon: 12.1, occupazione_pvp: null, esito: "ok", tipologia_ai: "appartamento", camere: 2, bagni: 1, locali: 3,
    vani_catastali: "4.5", mq: 80, mq_tipo: "commerciale", piano: "primo", ascensore: null, stato_occupazione: null, abusi: null,
    costo_regolarizzazione: null, spese_condominiali_insolute: null, pertinenze: [], perizia_letta_il: new Date("2026-12-10"),
    stato_manutenzione: "discreto", anno_costruzione: 1975, classe_energetica: "F", unita: 1, valore_stima: "60000.00", riscaldamento: "autonomo",
    piani_edificio: 4, descrizione_ai: "Appartamento di 80 mq al primo piano.", perizia_esterna: false, ha_perizia: true, foto_esterne: false,
    foto: [{ drive_file_id: "a" }], lotti_in_vendita: 1, esito_lotto: null, valore_mercato: null, ...campi,
  });
  const pubblici = (r: Riga) => {
    const { breve, scheda } = datiPubblici(r, { nFoto: 1, oggi: OGGI });
    return { breve: JSON.parse(JSON.stringify(breve)), scheda: JSON.parse(JSON.stringify(scheda)) } as { breve: Record<string, unknown>; scheda: Record<string, unknown> };
  };

  it("asta ammessa: «rib: true» nell'indice e nella scheda, niente altro di nuovo", () => {
    const { breve, scheda } = pubblici(riga());
    expect(breve.rib).toBe(true);
    expect(scheda.rib).toBe(true);
    for (const f of [breve, scheda]) for (const k of ["lotti_in_vendita", "esito_lotto", "valore_mercato", "motivi"]) expect(f).not.toHaveProperty(k);
    expect(verificaPubblico(breve)).toEqual([]);
  });

  it("asta sopra il tetto del 60%: il campo manca, gli importi restano, nessun motivo esce", () => {
    const { breve, scheda } = pubblici(riga({ valore_stima: "100000.00" }));      // offerta minima 30.000: ribasso 70%
    expect(breve).not.toHaveProperty("rib");
    expect(scheda).not.toHaveProperty("rib");
    expect([breve.off, breve.stima]).toEqual([30000, 100000]);
    expect(JSON.stringify(breve)).not.toMatch(/tetto|60 ?%|ribasso/i);
    expect(verificaPubblico(breve)).toEqual([]);
  });

  it("asta esclusa (quota di 1/24 con la stima dell'intero): il campo manca, il motivo non esce, gli importi restano", () => {
    const quota = riga({ descrizione: "Quota 1/24 di proprietà di unità immobiliare ad uso abitativo.", prezzo_base: "2166.67", offerta_minima: "2166.67", valore_stima: "52000.00" });
    const { breve, scheda } = pubblici(quota);
    expect(breve).not.toHaveProperty("rib");
    expect(scheda).not.toHaveProperty("rib");
    expect(breve.off).toBe(2166.67);
    expect(breve.stima).toBe(52000);
    expect(JSON.stringify(breve)).not.toMatch(/quota o diritto|lotto non confermato|incoerent|impossibile/);
  });

  it("senza perizia letta, o con più lotti non confermati, il campo manca allo stesso modo", () => {
    expect(pubblici(riga({ esito: null, valore_stima: null })).breve).not.toHaveProperty("rib");
    expect(pubblici(riga({ numero_lotto: "3", lotti_in_vendita: 5 })).breve).not.toHaveProperty("rib");
    expect(pubblici(riga({ numero_lotto: "3", lotti_in_vendita: 5, esito_lotto: "confermato" })).breve.rib).toBe(true);
  });

  it("«rib» può essere solo true o assente: altrimenti l'esportazione si ferma", () => {
    expect(verificaPubblico({ id: 1, rib: true })).toEqual([]);
    expect(verificaPubblico({ id: 1 })).toEqual([]);
    expect(verificaPubblico({ id: 1, rib: false })).toContain("rib può essere solo true o assente");
    expect(verificaPubblico({ id: 1, rib: "quota" })).toContain("rib può essere solo true o assente");
  });

  it("l'esportazione legge dal database quello che serve alle regole e conta i lotti; la pagina guarda solo «rib»", () => {
    const esporta = readFileSync("src/sito/esporta.ts", "utf8");
    expect(esporta).toContain("c.dati->'_metodo_lotto'->>'esito' esito_lotto");
    expect(esporta).toContain("valore_mercato,");
    expect(esporta).toContain("for (const r of righe) r.lotti_in_vendita = lotti(r);");
    const app = readFileSync("sito/app.js", "utf8");
    expect(app).toMatch(/function conRibasso\(a, adesso\)\{ return a\.rib === true && /);
  });
});
