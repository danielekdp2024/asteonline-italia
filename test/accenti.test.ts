/**
 * Accenti nei testi scritti dall'AI (Daniele, 28/12/2026: Scheda Analisi dell'asta 4652161 con «difformita», «unita»,
 * «agibilita», «e regolarizzabile»): src/perizie/accenti.ts e la lettura delle perizie.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CAMPI_LETTI_PUBBLICATI, conAccenti, conAccentiNeiCampiLetti, conAccentiOvunque, mancanoAccenti } from "../src/perizie/accenti.js";
import { leggiPerizia, SchedaPerizia, SchedaPeriziaEstesa } from "../src/perizie/estrazione.js";

describe("accenti rimessi dove non ci sono dubbi", () => {
  it("le quattro parole della Scheda del 28/12", () => {
    expect(conAccenti("Sono presenti difformita catastali.")).toBe("Sono presenti difformità catastali.");
    expect(conAccenti("La difformita e regolarizzabile con una SCIA in sanatoria.")).toBe("La difformità è regolarizzabile con una SCIA in sanatoria.");
    expect(conAccenti("L'unita immobiliare e composta da tre vani.")).toBe("L'unità immobiliare è composta da tre vani.");
    expect(conAccenti("L'agibilita non risulta rilasciata.")).toBe("L'agibilità non risulta rilasciata.");
  });
  it("parole che senza accento non esistono: sempre, con le maiuscole di partenza", () => {
    expect(conAccenti("piu vani, gia accatastati, perche ampliati: cio non puo essere sanato, cioe resta abusivo"))
      .toBe("più vani, già accatastati, perché ampliati: ciò non può essere sanato, cioè resta abusivo");
    expect(conAccenti("DIFFORMITA CATASTALI. Proprieta per la quota di 1/2. Citta di Castello, localita Piano.")).toBe("DIFFORMITÀ CATASTALI. Proprietà per la quota di 1/2. Città di Castello, località Piano.");
    expect(conAccenti("servitu di passaggio; umidita di risalita; nonche la conformita urbanistica")).toBe("servitù di passaggio; umidità di risalita; nonché la conformità urbanistica");
    expect(conAccenti("dell'abitabilita, sull'attivita, all'irregolarita")).toBe("dell'abitabilità, sull'attività, all'irregolarità");
  });
  it("l'apostrofo al posto dell'accento", () => {
    expect(conAccenti("difformita' sanabili; unita' collabente; piu' vani; non e' conforme; E' libero; ne' l'uno ne' l'altro; c'e' un abuso"))
      .toBe("difformità sanabili; unità collabente; più vani; non è conforme; È libero; né l'uno né l'altro; c'è un abuso");
    expect(conAccenti("meta' della proprieta’, per necessita` di cassa")).toBe("metà della proprietà, per necessità di cassa");
  });
  it("parole che senza accento sono un'altra parola: solo nel contesto giusto", () => {
    expect(conAccenti("L'immobile necessita di interventi; si segnala la necessita di rifare il tetto."))
      .toBe("L'immobile necessita di interventi; si segnala la necessità di rifare il tetto.");
    expect(conAccenti("Villa unita al fabbricato vicino. Due unita abitative e un'unita collabente."))
      .toBe("Villa unita al fabbricato vicino. Due unità abitative e un'unità collabente.");
    expect(conAccenti("Fabbricato di vetusta costruzione, coefficiente di vetusta 0,8.")).toBe("Fabbricato di vetusta costruzione, coefficiente di vetustà 0,8.");
    expect(conAccenti("quota di meta; la meta del lastrico")).toBe("quota di metà; la metà del lastrico");
    expect(conAccenti("l'erede eredita la quota; prezzo gia stabilita")).toBe("l'erede eredita la quota; prezzo già stabilita");
  });
  it("«e» resta la congiunzione, tranne nei costrutti sicuri", () => {
    for (const t of ["Appartamento e box al piano terra e primo.", "Difformità sanabile e regolarizzabile.", "Cantina e posto auto.",
      "Conformità e stato di manutenzione.", "L'immobile e stato di fatto dei luoghi.", "Soggiorno, cucina e due camere."])
      expect(conAccenti(t)).toBe(t);
    expect(conAccenti("Il bene e stato pignorato nel 2020 e non e conforme.")).toBe("Il bene è stato pignorato nel 2020 e non è conforme.");
    expect(conAccenti("L'immobile e libero. E presente un abuso che e sanabile. Al piano terra e composto da due vani."))
      .toBe("L'immobile è libero. È presente un abuso che è sanabile. Al piano terra è composto da due vani.");
    expect(conAccenti("c'e un abuso")).toBe("c'è un abuso");
  });
  it("non tocca ciò che è già giusto, le parole tra apici, le elisioni e i nomi", () => {
    for (const t of ["Le difformità sono sanabili: è regolarizzabile, più o meno.", "Un po' di umidità.", "A mo' di esempio, de' Medici.",
      "la vendita, l'uscita, la rendita, la salita, la partita IVA, la visita, è sita in via Roma", "Sara Rossi", "un pero e un fico",
      "la cosiddetta 'veranda' chiusa", "", "85.5", "T-1"])
      expect([t, conAccenti(t)]).toEqual([t, t]);
    expect(conAccenti("in località 'La Citta' con terreno")).toBe("in località 'La Città' con terreno"); // l'apostrofo che chiude gli apici resta
    expect(conAccenti("Sara necessario un sopralluogo; il bene sara liberato e dovra essere sgomberato.")).toBe("Sarà necessario un sopralluogo; il bene sarà liberato e dovrà essere sgomberato.");
    expect(conAccenti(conAccenti("difformita' e unita' abitative"))).toBe(conAccenti("difformita' e unita' abitative")); // rifarlo non cambia nulla
  });
  it("mancanoAccenti dice se c'è qualcosa da correggere", () => {
    expect(mancanoAccenti("difformita catastali")).toBe(true);
    expect(mancanoAccenti("difformità catastali")).toBe(false);
  });
});

describe("nella lettura della perizia", () => {
  it("in tutti i testi della scheda, mai nei nomi dei campi né nei valori che non sono testo", () => {
    const scheda = { agibilita: "agibilita non rilasciata", unita: [{ tipologia: "appartamento", mq: 85.5, piano: "T-1", ascensore: false }],
      conformita_catastale: "difforme", conformita_catastale_nota: "difformita interne, e' regolarizzabile", valore: null, lotto_trovato: true };
    expect(conAccentiOvunque(scheda)).toEqual({ agibilita: "agibilità non rilasciata", unita: [{ tipologia: "appartamento", mq: 85.5, piano: "T-1", ascensore: false }],
      conformita_catastale: "difforme", conformita_catastale_nota: "difformità interne, è regolarizzabile", valore: null, lotto_trovato: true });
  });
  it("i valori a scelta fissa dello schema non cambiano mai", () => {
    const fissi = (o: unknown): string[] => {
      const d = (o as any)?._zod?.def ?? (o as any)?._def;
      if (!d) return [];
      if (d.type === "enum" || d.typeName === "ZodEnum") return Object.values(d.entries ?? d.values ?? {}) as string[];
      return [d.innerType, d.element, ...Object.values(d.shape ?? {})].flatMap(fissi);
    };
    const valori = [...fissi(SchedaPerizia), ...fissi(SchedaPeriziaEstesa)];
    expect(valori).toEqual(expect.arrayContaining(["commerciale", "occupato dal debitore", "non indicata"]));
    for (const v of valori) expect([v, conAccenti(v)]).toEqual([v, v]);
  });
  it("la risposta dell'AI esce con gli accenti; le istruzioni li chiedono", async () => {
    let sistema = "";
    const scritta = { lotto_trovato: true, descrizione: "L'unita immobiliare presenta difformita'; l'agibilita non e' stata rilasciata.", unita: [] };
    const client = { messages: { parse: async (p: any) => { sistema = p.system; return { stop_reason: "end_turn", parsed_output: scritta, usage: { input_tokens: 10, output_tokens: 5 } }; } } } as any;
    const annuncio = { id: 1, lotto: null, prezzoBase: 1, comune: "Lecco", indirizzo: null, descrizione: null };
    for (const schema of ["base", "estesa"] as const) {
      const r = await leggiPerizia(client, annuncio, [{ nome: "p.pdf", tipo: "testo", testo: "perizia" }], { schema });
      expect((r.scheda as any).descrizione).toBe("L'unità immobiliare presenta difformità; l'agibilità non è stata rilasciata.");
      expect(sistema).toMatch(/lettere accentate[\s\S]*Mai senza accento/);
    }
    expect(scritta.descrizione).toContain("difformita'"); // la risposta originale non viene modificata
    // lettura interrotta: nessuna scheda, come prima
    const interrotta = { messages: { parse: async () => ({ stop_reason: "max_tokens", parsed_output: scritta, usage: { input_tokens: 1, output_tokens: 1 } }) } } as any;
    expect((await leggiPerizia(interrotta, annuncio, [{ nome: "p", tipo: "testo", testo: "x" }])).scheda).toBeNull();
  });
  it("il file delle regole non contiene parole da correggere scritte per sbaglio con l'accento sbagliato", () => {
    const t = readFileSync("src/perizie/accenti.ts", "utf8");
    expect(t).not.toMatch(/perchè|poichè|nonchè|affinchè/);
  });
});

describe("letture già salvate: accenti rimessi al momento della pubblicazione (Daniele, 28/12/2026)", () => {
  const riga = () => ({
    id_annuncio: "9000001", comune: "Meta", indirizzo: "Via della Liberta 3, localita Alberi", descrizione: "Unita immobiliare con difformita.",
    descrizione_ai: "L'unita immobiliare e composta da tre vani. Sono presenti difformita catastali.", tipologia_ai: "appartamento",
    pertinenze: ["cantina di proprieta", "posto auto"], stato_manutenzione: "necessita di lavori, umidita diffusa", riscaldamento: "autonomo, piu split",
    piano: "terra", mq_tipo: null as string | null, mq: 80, abusi: true,
  });

  it("corregge solo i campi scritti dall'AI", () => {
    const r = conAccentiNeiCampiLetti(riga());
    expect(r.descrizione_ai).toBe("L'unità immobiliare è composta da tre vani. Sono presenti difformità catastali.");
    expect(r.pertinenze).toEqual(["cantina di proprietà", "posto auto"]);
    expect(r.stato_manutenzione).toBe("necessita di lavori, umidità diffusa"); // «necessita» qui è il verbo
    expect(r.riscaldamento).toBe("autonomo, più split");
    expect(r).toMatchObject({ tipologia_ai: "appartamento", piano: "terra", mq_tipo: null, mq: 80, abusi: true });
  });

  it("i dati dell'annuncio ufficiale restano come sono", () => {
    const r = conAccentiNeiCampiLetti(riga());
    expect(r).toMatchObject({ comune: "Meta", indirizzo: "Via della Liberta 3, localita Alberi", descrizione: "Unita immobiliare con difformita." });
    for (const campo of ["comune", "indirizzo", "descrizione", "provincia", "tribunale"]) expect(CAMPI_LETTI_PUBBLICATI).not.toContain(campo);
  });

  it("una riga già corretta non cambia e la funzione si può ripetere", () => {
    const una = conAccentiNeiCampiLetti(riga());
    expect(conAccentiNeiCampiLetti({ ...una, pertinenze: [...una.pertinenze] })).toEqual(una);
  });

  it("l'esportazione del sito la applica a ogni riga prima di costruire i file pubblici, senza scrivere sul database", () => {
    const esporta = readFileSync("src/sito/esporta.ts", "utf8");
    const chiamata = esporta.indexOf("for (const r of righe) conAccentiNeiCampiLetti(r);");
    expect(chiamata).toBeGreaterThan(0);
    expect(chiamata).toBeLessThan(esporta.indexOf("for (const r of righe) {"));
    expect(readFileSync("src/perizie/accenti.ts", "utf8")).not.toMatch(/\b(update|insert)\b[^\n]*caratteristiche/i);
  });
});
