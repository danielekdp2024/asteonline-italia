/**
 * REGOLA OBBLIGATORIA (Daniele, 21/12/2026): i valori veri di occupazione e conformità e i punti di attenzione stanno
 * solo nella Scheda Analisi. Queste prove falliscono se l'esportazione pubblica (indice e schede delle aste, cioè i file
 * che vanno su Aruba) li contiene, e se le pagine del sito provano a leggerli.
 *
 * Decisioni di Daniele del 21/12 pomeriggio:
 *   - dei punti di attenzione non esce niente, nemmeno quanti sono (Daniele, 21/12/2026: solo a pagamento);
 *   - nessun segnale di problema grave: l'asta con un problema grave esce come un'asta senza la nostra descrizione;
 *   - occupazione e difformità si tolgono dalla NOSTRA descrizione; quella ufficiale del PVP non si tocca.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CAMPI_VIETATI, RISERVATO, datiPubblici, senzaOccupazioneEConformita, tipologiaPubblica, verificaPubblico, type Riga } from "../src/sito/pubblico.js";
import { schedaScaduta } from "../src/sito/dati.js";
import { problemiGravi, ripristinoRegolarizzabile } from "../src/sito/problemi-gravi.js";
import { haRibassi, sqlPrecedenti } from "../src/sito/storia.js";

const OGGI = new Date("2026-12-21T10:00:00Z");
const DESCR_PVP = "Appartamento al piano secondo, occupato dal debitore. Sono presenti difformità catastali sanabili.";
/** Asta FINTA (numero e dati inventati): nessun dato di un'asta vera in questo file.
 *  Un'asta con la perizia letta e TUTTI i valori veri presenti: occupata, con difformità, con arretrati di condominio. */
const riga = (campi: Partial<Riga> = {}): Riga => ({
  id_annuncio: "9000001", categoria: "residenziale", tipologie_pvp: ["APPARTAMENTO"], comune: "Viterbo", sigla_provincia: "VT",
  provincia: "Viterbo", regione: "Lazio", regione_stimata: "Lazio", tribunale: "Tribunale di Viterbo", procedura: "12", anno_procedura: 2024,
  numero_lotto: "1", indirizzo: "Via Libero Rossi 3", descrizione: DESCR_PVP, prezzo_base: "100000.00", offerta_minima: "75000.00",
  rialzo_minimo: "1000.00", tipo_vendita: "SENZA_INCANTO", modalita_vendita: "TELEMATICA_ASINCRONA", vendita: "2027-02-16T10:00",
  termine: "2027-02-15T12:00", scaduta: false, termine_da_verificare: false, data_pubblicazione: new Date("2026-12-01"), ultimo_controllo: new Date("2026-12-21T04:00:00Z"),
  link_pvp: "https://pvp.giustizia.it/pvp/it/detail_annuncio.page?idAnnuncio=9000001", lat: 42.42, lon: 12.1,
  occupazione_pvp: "OCCUPATO", esito: "ok", tipologia_ai: "appartamento", camere: 2, bagni: 1, locali: 3, vani_catastali: "4.5", mq: 58,
  mq_tipo: "commerciale", piano: "secondo", ascensore: true, stato_occupazione: "occupato dal debitore", abusi: true,
  costo_regolarizzazione: "3500.00", spese_condominiali_insolute: "1200.00", pertinenze: ["cantina", "posto auto locato a terzi"],
  perizia_letta_il: new Date("2026-12-10"), stato_manutenzione: "discreto", anno_costruzione: 1975, classe_energetica: "F", unita: 1,
  valore_stima: "95000.00", riscaldamento: "autonomo", piani_edificio: 4,
  descrizione_ai: "Appartamento di 58 mq al secondo piano con ascensore. L'immobile è occupato dal debitore. Sono state rilevate difformità " +
    "interne sanabili con CILA in sanatoria. Completano la proprietà una cantina e un posto auto.",
  perizia_esterna: false, ha_perizia: true, foto_esterne: false, foto: ["a", "b"],
  ...campi,
});
const pubblici = (r: Riga) => {
  const { breve, scheda } = datiPubblici(r, { nFoto: 2, oggi: OGGI });
  // quello che finisce davvero nei file: passa da JSON, come in esporta.ts
  return { breve: JSON.parse(JSON.stringify(breve)), scheda: JSON.parse(JSON.stringify(scheda)) } as { breve: Record<string, any>; scheda: Record<string, any> };
};
const OCCUPAZIONI = ["libero", "occupato dal debitore", "locato a terzi", "occupato senza titolo", "altro", null];

describe("esportazione pubblica: niente valori veri di occupazione e conformità", () => {
  it("nessun campo di occupazione, conformità o costi in indice e scheda, qualunque sia il valore vero", () => {
    for (const stato_occupazione of OCCUPAZIONI)
      for (const abusi of [true, false, null])
        for (const esito of ["ok", null]) {
          const { breve, scheda } = pubblici(riga({ stato_occupazione, abusi, esito }));
          for (const file of [breve, scheda]) {
            for (const campo of CAMPI_VIETATI) expect(file, `${campo} con ${stato_occupazione}/${abusi}/${esito}`).not.toHaveProperty(campo);
            expect(verificaPubblico(file)).toEqual([]);
          }
        }
  });

  it("il valore vero non compare in nessun punto dei file, tolta la descrizione ufficiale del PVP", () => {
    for (const stato_occupazione of OCCUPAZIONI.filter((o) => o && o !== "altro") as string[]) {
      const { breve, scheda } = pubblici(riga({ stato_occupazione, descrizione_ai: `Appartamento di 58 mq. Stato: ${stato_occupazione}. Con cantina.` }));
      const { descr, ind, ...resto } = scheda;
      expect(JSON.stringify(breve)).not.toContain(stato_occupazione);
      expect(JSON.stringify({ ...resto, ind: undefined })).not.toContain(stato_occupazione);
      expect(RISERVATO.test(JSON.stringify({ ...resto, pvp: undefined }))).toBe(false);
      expect(descr).toBe(DESCR_PVP); // quella ufficiale resta com'è
      expect(ind).toBe("Via Libero Rossi 3"); // l'indirizzo è dell'annuncio: non si tocca
    }
  });

  it("la nostra descrizione esce senza le frasi su occupazione e difformità; quella del PVP non si tocca", () => {
    const { scheda } = pubblici(riga());
    expect(scheda.descrAi).toBe("Appartamento di 58 mq al secondo piano con ascensore. Completano la proprietà una cantina e un posto auto.");
    expect(scheda.descr).toContain("occupato dal debitore");
    expect(scheda.descr).toContain("difformità catastali");
    // se ogni frase ne parla non resta niente: la pagina mostra allora la descrizione ufficiale
    expect(pubblici(riga({ descrizione_ai: "Immobile libero. Nessuna difformità rilevata." })).scheda.descrAi).toBeNull();
  });

  it("le frasi che si tolgono dalla nostra descrizione", () => {
    const via = [
      "L'immobile risulta libero.", "Attualmente occupato dall'esecutato e dalla sua famiglia.", "Immobile locato a terzi con contratto opponibile.",
      "È in corso un contratto di locazione.", "Detenuto da terzi senza titolo.", "L'appartamento è concesso in comodato.", "Abitato dal debitore.",
      "Sono presenti abusi edilizi.", "Le difformità sono sanabili.", "È stata presentata domanda di condono.", "Lo stato dei luoghi non è conforme alla planimetria.",
      "Manca la conformità urbanistica.", "Costi di regolarizzazione stimati in 5.000 euro.", "Veranda realizzata in assenza di titolo.", "Irregolarità catastali da sistemare.",
      "Opere da demolire.", "È stato emesso l'ordine di liberazione.", "Immobile sfitto.", "Inquilino con contratto registrato.",
    ];
    for (const f of via) expect(senzaOccupazioneEConformita(`Appartamento di 80 mq. ${f} Con box.`), f).toBe("Appartamento di 80 mq. Con box.");
    const restano = ["Appartamento al piano terzo con due camere.", "Il locale caldaia è esterno.", "Sanitari in buono stato.", "Si trova nel centro abitato.",
      "Riscaldamento autonomo a metano.", "Tre locali più servizi."];
    for (const f of restano) expect(senzaOccupazioneEConformita(f), f).toBe(f);
    expect(senzaOccupazioneEConformita(null)).toBeNull();
    expect(senzaOccupazioneEConformita("")).toBeNull();
  });

  it("anche i testi brevi presi dalla perizia (pertinenze, piano, stato, tipologia) non portano fuori il dato", () => {
    const { breve, scheda } = pubblici(riga({ tipologia_ai: "appartamento occupato", piano: "terra, locato", stato_manutenzione: "buono, libero",
      riscaldamento: "non conforme", mq_tipo: "abusiva" }));
    expect(breve.tip).toBe("Appartamento"); // torna la tipologia dell'annuncio
    expect([scheda.piano, scheda.stato, scheda.risc, scheda.mqTipo]).toEqual([null, null, null, null]);
    expect(scheda.pert).toEqual(["cantina"]);
  });
});

describe("aste scadute e termine da verificare: stesse regole dei file pubblici", () => {
  it("termine non credibile: la scheda porta solo il segnale termVer, e passa il controllo", () => {
    const r = riga({ termine: null, termine_da_verificare: true });
    const { breve, scheda } = datiPubblici(r, { nFoto: 2, oggi: OGGI });
    expect(scheda.termVer).toBe(true);
    expect(scheda.termine).toBeNull();
    expect("termVer" in breve).toBe(false);
    expect([...verificaPubblico(breve, r), ...verificaPubblico(scheda, r)]).toEqual([]);
    expect("termVer" in datiPubblici(riga(), { nFoto: 2, oggi: OGGI }).scheda).toBe(false);
  });
  it("l'avviso di un'asta scaduta usa la tipologia ripulita e non porta fuori nessun valore vero", () => {
    // tipologia letta in perizia che nomina l'occupazione: non esce, resta quella del PVP
    const r = riga({ tipologia_ai: "appartamento occupato", scaduta: true });
    expect(tipologiaPubblica(r)).toBe(datiPubblici(r, { nFoto: 0, oggi: OGGI }).breve.tip);
    expect(RISERVATO.test(tipologiaPubblica(r))).toBe(false);
    const avviso = schedaScaduta({ id: 9000001, tip: tipologiaPubblica(r), cat: r.categoria, com: r.comune, pr: r.sigla_provincia, prov: r.provincia, reg: r.regione, termine: r.termine });
    expect(Object.keys(avviso).sort()).toEqual(["cat", "com", "id", "pr", "prov", "reg", "scaduta", "termine", "tip"]);
    expect(verificaPubblico(avviso as unknown as Record<string, unknown>)).toEqual([]);
    for (const k of CAMPI_VIETATI) expect(k in avviso).toBe(false);
    // il controllo ferma anche un avviso con una tipologia non ripulita
    expect(verificaPubblico({ ...avviso, tip: "Appartamento occupato" })).not.toEqual([]);
  });
});

describe("punti di attenzione: solo a pagamento, numero compreso", () => {
  const NEUTRA = "Appartamento di 58 mq al secondo piano con ascensore. Completano la proprietà una cantina e un posto auto.";

  it("i file pubblici sono identici qualunque cosa dica la perizia su occupazione, conformità e spese", () => {
    const attesi = JSON.stringify(pubblici(riga({ descrizione_ai: NEUTRA, pertinenze: ["cantina"] })));
    for (const stato_occupazione of OCCUPAZIONI)
      for (const abusi of [true, false, null])
        for (const costo_regolarizzazione of ["3500.00", null])
          for (const spese_condominiali_insolute of ["1200.00", null]) {
            const file = pubblici(riga({ descrizione_ai: NEUTRA, pertinenze: ["cantina"], stato_occupazione, abusi, costo_regolarizzazione, spese_condominiali_insolute }));
            expect(JSON.stringify(file)).toBe(attesi);
            expect(JSON.stringify(file)).not.toMatch(/npa|punti|attenzione/i);
          }
  });
});

describe("problemi gravi: riconosciuti, ma senza nessun segnale nei file pubblici", () => {
  const GRAVE = { conformita_urbanistica_nota: "Fabbricato abusivo, domanda di condono respinta e non sanabile",
    costi_regolarizzazione: "21750 | demolizione e smaltimento del fabbricato abusivo" };
  const NOSTRA = "Villino di 105 mq su un piano, con corte esclusiva.";

  it("gli stessi esempi del servizio (asteonline-abbinamento, tests_servizio/dati/problemi_gravi.json)", () => {
    const esempi = JSON.parse(readFileSync("test/dati/problemi-gravi.json", "utf8")) as { testo: string; attese: string[] }[];
    expect(esempi.length).toBeGreaterThanOrEqual(20);
    for (const x of esempi) expect(problemiGravi({ abusi_nota: x.testo }), x.testo).toEqual(x.attese);
    expect(problemiGravi(null)).toEqual([]);
    expect(problemiGravi({ sintesi: 3, costi_regolarizzazione: null })).toEqual([]);
    expect(problemiGravi(GRAVE)).toEqual(["non_sanabile", "condono", "demolizione"]);
    expect(problemiGravi({ costi_regolarizzazione: [{ euro: 5000, motivo: "ripristino dello stato dei luoghi" }] })).toEqual(["ripristino"]);
  });

  it("ripristino regolarizzabile e con i costi: non è un problema grave (proposta del 29/12/2026, stessa prova del servizio)", () => {
    const solo = { abusi_nota: "Bagno realizzato senza titolo: serve il ripristino dello stato dei luoghi. La difformità è regolarizzabile.",
      costi_regolarizzazione: [{ euro: 10000, motivo: "opere edili per il ripristino dello stato dei luoghi" }] };
    expect(problemiGravi(solo)).toEqual([]);
    expect(problemiGravi({ ...solo, costi_regolarizzazione: null, costo_regolarizzazione_euro: 850 })).toEqual([]);
    // resta grave: senza costi, senza regolarizzazione, con «non sanabile», insieme a un altro problema grave
    expect(problemiGravi({ abusi_nota: solo.abusi_nota })).toEqual(["ripristino"]);
    expect(problemiGravi({ abusi_nota: "Bagno realizzato senza titolo: serve il ripristino dello stato dei luoghi.", costo_regolarizzazione_euro: 10000 })).toEqual(["ripristino"]);
    expect(problemiGravi({ ...solo, sintesi: "Il soppalco è un abuso non sanabile." })).toEqual(["non_sanabile", "ripristino"]);
    expect(problemiGravi({ ...solo, conformita_urbanistica_nota: "La tettoia è da demolire." })).toEqual(["demolizione", "ripristino"]);
    // «regolarizzabile» deve dirlo la perizia: una sanatoria solo nominata, o «in via teorica», non basta
    expect(problemiGravi({ abusi_nota: "Volumi abusivi: istanza di sanatoria non definita, è prevista la messa in pristino.", costo_regolarizzazione_euro: 20000 })).toEqual(["ripristino"]);
    expect(problemiGravi({ abusi_nota: "Opere regolarizzabili in via teorica con accertamento di conformità e ripristino dello stato dei luoghi.", costo_regolarizzazione_euro: 40000 })).toEqual(["ripristino"]);
    expect(problemiGravi({ abusi_nota: "La veranda non è regolarizzabile: serve il ripristino dello stato dei luoghi.", costo_regolarizzazione_euro: 3000 })).toEqual(["non_sanabile", "ripristino"]);
    expect(ripristinoRegolarizzabile(null)).toBe(false);
    expect(ripristinoRegolarizzabile({ costo_regolarizzazione_euro: "x" })).toBe(false);
  });

  it("asta con problema grave: solo la descrizione ufficiale del PVP, non la nostra", () => {
    const { scheda } = pubblici(riga({ descrizione_ai: NOSTRA, testi_perizia: GRAVE }));
    expect(scheda.descrAi).toBeNull();
    expect(scheda.descr).toBe(DESCR_PVP);
    expect(pubblici(riga({ descrizione_ai: NOSTRA, testi_perizia: {} })).scheda.descrAi).toBe(NOSTRA);
    // perizia non letta: i testi non contano
    expect(pubblici(riga({ esito: null, descrizione_ai: NOSTRA, testi_perizia: GRAVE })).scheda.descrAi).toBe(NOSTRA);
  });

  it("nessun segnale: i file di un'asta con problema grave sono identici a quelli di un'asta senza la nostra descrizione", () => {
    const grave = pubblici(riga({ descrizione_ai: NOSTRA, testi_perizia: GRAVE }));
    const senzaDescrizione = pubblici(riga({ descrizione_ai: null, testi_perizia: {} }));
    expect(JSON.stringify(grave)).toBe(JSON.stringify(senzaDescrizione));
    for (const file of [grave.breve, grave.scheda]) {
      expect(JSON.stringify(file)).not.toMatch(/grav|problem|testi_perizia|non sanabil|condono|demoli|pristino/i);
      for (const campo of CAMPI_VIETATI) expect(file).not.toHaveProperty(campo);
      expect(verificaPubblico(file, riga({ testi_perizia: GRAVE }))).toEqual([]);
    }
  });

  it("il controllo ferma l'esportazione se la nostra descrizione esce lo stesso, o se compare un campo che lo segnala", () => {
    const { scheda } = pubblici(riga({ descrizione_ai: NOSTRA, testi_perizia: GRAVE }));
    expect(verificaPubblico({ ...scheda, descrAi: NOSTRA }, riga({ testi_perizia: GRAVE }))).toEqual(["asta con problema grave: la nostra descrizione non deve uscire"]);
    for (const campo of ["grave", "gravi", "problema", "problemi_gravi", "testi_perizia", "npa"])
      expect(verificaPubblico({ ...scheda, [campo]: true })).toEqual([`campo vietato «${campo}»`]);
    expect(verificaPubblico({ ...scheda, stato: "da demolire" })).toEqual(["«stato» parla di occupazione o conformità"]);
    expect(verificaPubblico({ ...scheda, risc: "da rimettere in pristino" })).toEqual(["«risc» parla di occupazione o conformità"]);
  });
});

describe("storia dei ribassi: solo sì o no, con la stessa regola della Scheda Analisi", () => {
  const P = (d: string, b: number | string | null, c = true) => ({ d, b, c });
  it("sì solo con avvisi precedenti sicuri e un prezzo base sceso", () => {
    expect(haRibassi([P("2026-11-12", 100000), P("2026-11-30", "80000.00")], "60000.00", "2027-01-20")).toBe(true);
    expect(haRibassi([P("2026-11-12", 100000)], 100000, "2027-01-20")).toBe(false);            // prezzo invariato: nessun ribasso
    expect(haRibassi([], 60000, "2027-01-20")).toBe(false);
    expect(haRibassi(null, 60000, "2027-01-20")).toBe(false);
    expect(haRibassi([P("2026-11-12", 100000, false)], 60000, "2027-01-20")).toBe(false);      // altro comune
    expect(haRibassi([P("2026-11-12", null)], 60000, "2027-01-20")).toBe(false);               // prezzo mancante
    expect(haRibassi([P("2026-11-12", 50000)], 60000, "2027-01-20")).toBe(false);              // il prezzo risale
    expect(haRibassi([P("2026-11-12", 100000), P("2026-11-30", 120000)], 60000, "2027-01-20")).toBe(false);
    expect(haRibassi([P("2026-11-12", 100000), P("2026-11-12", 80000)], 60000, "2027-01-20")).toBe(false);   // due lo stesso giorno
    expect(haRibassi([P("2027-02-01", 100000)], 60000, "2027-01-20")).toBe(false);             // non è precedente
    expect(haRibassi([P("2026-11-12", 100000)], null, "2027-01-20")).toBe(false);
  });
  it("nei file esce solo true; la lettura dal database è a parte e non scrive", () => {
    expect(pubblici(riga({ storia_ribassi: true })).scheda.storia).toBe(true);
    expect("storia" in pubblici(riga({ storia_ribassi: false })).scheda).toBe(false);
    expect("storia" in pubblici(riga()).scheda).toBe(false);
    expect(verificaPubblico({ storia: false })).toEqual(["storia può essere solo true o assente"]);
    const sql = sqlPrecedenti("(a.stato = 'in_corso')");
    expect(sql).not.toMatch(/\b(insert|update|delete)\b/i);
    expect(sql).toContain("b.numero_lotto is not distinct from a.numero_lotto");
    expect(readFileSync("src/sito/esporta.ts", "utf8")).toContain("r.storia_ribassi = conRibassi.has(String(r.id_annuncio));");
  });
});

describe("il controllo che ferma l'esportazione", () => {
  it("trova campi vietati, testi e numeri sbagliati", () => {
    const { scheda } = pubblici(riga());
    expect(verificaPubblico(scheda, riga())).toEqual([]);
    expect(verificaPubblico({ ...scheda, occ: "libero" })).toEqual(["campo vietato «occ»"]);
    expect(verificaPubblico({ ...scheda, ab: false })).toEqual(["campo vietato «ab»"]);
    expect(verificaPubblico({ ...scheda, extra: { abusi: true } })).toEqual(["campo vietato «extra.abusi»"]);
    expect(verificaPubblico({ ...scheda, descrAi: "Immobile occupato dal debitore." })).toEqual(["«descrAi» parla di occupazione o conformità"]);
    expect(verificaPubblico({ ...scheda, pert: ["box", "cantina locata"] })).toEqual(["«pert[1]» parla di occupazione o conformità"]);
    expect(verificaPubblico({ ...scheda, npa: 2 })).toEqual(["campo vietato «npa»"]);        // il numero dei punti non esce più
    // la descrizione ufficiale del PVP può nominarli: non è un problema
    expect(verificaPubblico({ descr: DESCR_PVP, ind: "Via Libero Rossi 3", com: "Occhiobello" })).toEqual([]);
  });

  it("esporta.ts scrive i file solo passando da pubblico.ts e dal controllo", () => {
    const sorgente = readFileSync("src/sito/esporta.ts", "utf8");
    expect(sorgente).toContain("datiPubblici(r, { nFoto, oggi })");
    expect(sorgente).toContain("verificaPubblico(breve, r)");
    expect(sorgente).toContain("verificaPubblico(scheda, r)");
    expect(sorgente).toMatch(/if \(vietato\.length\)\s+throw new GiroBloccato\(/);
    // nessun campo scritto a mano: né «occ», né «ab», né occupazione() di dati.ts
    expect(sorgente).not.toMatch(/\bocc\b|\bab:|occupazione\(/);
    // il controllo viene prima di ogni scrittura della scheda e dell'indice
    expect(sorgente.indexOf("verificaPubblico(scheda, r)")).toBeLessThan(sorgente.indexOf("JSON.stringify(scheda)"));
    expect(sorgente.indexOf("verificaPubblico(breve, r)")).toBeLessThan(sorgente.indexOf("indice.push(breve)"));
  });
});

describe("le pagine del sito non leggono occupazione e conformità", () => {
  const pagine = ["sito/app.js", "sito/index.html", "sito/analisi.html", "sito/pagamento.html"].map((f) => [f, readFileSync(f, "utf8")] as const);

  it("nessuna pagina legge i campi «occ» e «ab»", () => {
    for (const [f, t] of pagine) expect(t.match(/\.(?:occ|ab)\b(?!\w)/g) ?? [], f).toEqual([]);
  });
});
