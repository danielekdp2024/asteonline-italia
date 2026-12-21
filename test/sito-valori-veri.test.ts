/**
 * REGOLA OBBLIGATORIA (Daniele, 21/12/2026): i valori veri di occupazione e conformità e i punti di attenzione stanno
 * solo nella Scheda Analisi. Queste prove falliscono se l'esportazione pubblica (indice e schede delle aste, cioè i file
 * che vanno su Aruba) li contiene, e se le pagine del sito provano a leggerli.
 *
 * Decisioni di Daniele del 21/12 pomeriggio:
 *   - dei punti di attenzione esce solo quanti sono (`npa`, da 1 a 3); con 0 e con la perizia non letta `npa` manca;
 *   - occupazione e difformità si tolgono dalla NOSTRA descrizione; quella ufficiale del PVP non si tocca.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CAMPI_VIETATI, RISERVATO, datiPubblici, npaPubblico, puntiDiAttenzione, senzaOccupazioneEConformita, verificaPubblico, type Riga } from "../src/sito/pubblico.js";

const OGGI = new Date("2026-12-21T10:00:00Z");
const DESCR_PVP = "Appartamento al piano secondo, occupato dal debitore. Sono presenti difformità catastali sanabili.";
/** Asta FINTA (numero e dati inventati): nessun dato di un'asta vera in questo file.
 *  Un'asta con la perizia letta e TUTTI i valori veri presenti: occupata, con difformità, con arretrati di condominio. */
const riga = (campi: Partial<Riga> = {}): Riga => ({
  id_annuncio: "9000001", categoria: "residenziale", tipologie_pvp: ["APPARTAMENTO"], comune: "Viterbo", sigla_provincia: "VT",
  provincia: "Viterbo", regione: "Lazio", regione_stimata: "Lazio", tribunale: "Tribunale di Viterbo", procedura: "12", anno_procedura: 2024,
  numero_lotto: "1", indirizzo: "Via Libero Rossi 3", descrizione: DESCR_PVP, prezzo_base: "100000.00", offerta_minima: "75000.00",
  rialzo_minimo: "1000.00", tipo_vendita: "SENZA_INCANTO", modalita_vendita: "TELEMATICA_ASINCRONA", vendita: "2027-02-16T10:00",
  termine: "2027-02-15T12:00", data_pubblicazione: new Date("2026-12-01"), ultimo_controllo: new Date("2026-12-21T04:00:00Z"),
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
      expect(JSON.stringify(breve.npa)).not.toContain(stato_occupazione);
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

describe("punti di attenzione: esce solo quanti sono, e solo da 1 in su", () => {
  const base = { esito: "ok", abusi: false, costo_regolarizzazione: null, stato_occupazione: "libero", occupazione_pvp: null, spese_condominiali_insolute: null };

  it("i tre tipi: conformità, occupazione, spese condominiali", () => {
    expect(puntiDiAttenzione(base)).toBe(0);
    expect(puntiDiAttenzione({ ...base, abusi: true })).toBe(1);
    expect(puntiDiAttenzione({ ...base, costo_regolarizzazione: "1500.00" })).toBe(1); // costo indicato anche senza «abusi»
    expect(puntiDiAttenzione({ ...base, abusi: true, costo_regolarizzazione: "1500.00" })).toBe(1); // è un tipo solo
    for (const s of ["occupato dal debitore", "locato a terzi", "occupato senza titolo", "altro"]) expect(puntiDiAttenzione({ ...base, stato_occupazione: s })).toBe(1);
    // la perizia non lo dice: vale ciò che dichiara l'annuncio del PVP
    expect(puntiDiAttenzione({ ...base, stato_occupazione: null, occupazione_pvp: "OCCUPATO" })).toBe(1);
    expect(puntiDiAttenzione({ ...base, stato_occupazione: null, occupazione_pvp: "Libero" })).toBe(0);
    expect(puntiDiAttenzione({ ...base, stato_occupazione: null, occupazione_pvp: null })).toBe(0);
    expect(puntiDiAttenzione({ ...base, spese_condominiali_insolute: "0.00" })).toBe(0);
    expect(puntiDiAttenzione({ ...base, spese_condominiali_insolute: "800.00" })).toBe(1);
    expect(puntiDiAttenzione({ ...base, abusi: true, stato_occupazione: "locato a terzi", spese_condominiali_insolute: "800.00" })).toBe(3);
    expect(puntiDiAttenzione({ ...base, esito: null, abusi: true })).toBeNull(); // perizia non letta
    expect(puntiDiAttenzione({ ...base, esito: "errore", abusi: true })).toBeNull();
  });

  it("nei file pubblici: 1, 2 o 3; con 0 e con la perizia non letta il campo manca in tutti e due i casi", () => {
    const zero = riga({ abusi: false, costo_regolarizzazione: null, stato_occupazione: "libero", spese_condominiali_insolute: null });
    const nonLetta = riga({ esito: null });
    for (const r of [zero, nonLetta]) {
      expect(npaPubblico(r)).toBeUndefined();
      const { breve, scheda } = pubblici(r);
      expect("npa" in breve).toBe(false);
      expect("npa" in scheda).toBe(false);
      expect(JSON.stringify(breve)).not.toContain("npa");
    }
    expect(pubblici(riga({ abusi: false, costo_regolarizzazione: null, spese_condominiali_insolute: null })).breve.npa).toBe(1);
    expect(pubblici(riga({ spese_condominiali_insolute: null })).breve.npa).toBe(2);
    expect(pubblici(riga()).breve.npa).toBe(3);
    expect(pubblici(riga()).scheda.npa).toBe(3);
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
    expect(verificaPubblico({ ...scheda, npa: 0 })[0]).toContain("npa deve essere 1, 2 o 3");
    expect(verificaPubblico({ ...scheda, npa: 4 })[0]).toContain("npa deve essere 1, 2 o 3");
    expect(verificaPubblico({ ...scheda, npa: 2 }, riga())).toEqual(["npa non corrisponde ai punti di attenzione della perizia"]);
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
