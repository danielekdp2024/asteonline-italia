import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import {
  contenutoDossier,
  leggiDossier,
  LetturaDossier,
  LetturaFatti,
  LetturaPartecipazione,
  LetturaVerifiche,
  MODALITA,
  SISTEMA_BASE,
  SISTEMA_DOSSIER,
  SISTEMA_FATTI,
  SISTEMA_PARTECIPAZIONE,
  SISTEMA_VERIFICA,
  type RichiestaDossier,
} from "../src/perizie/dossier.js";

const richiesta = (tipo: RichiestaDossier["tipo"]): RichiestaDossier => ({
  tipo,
  annuncio: { id: "1", lotto: "UNICO", comune: "Lecco", indirizzo: "Via Roma 1", prezzoBase: 79500 },
  documenti: [
    { ruolo: "perizia", nome: "perizia.pdf", testo: "[[pagina 1]]\nPerizia" },
    { ruolo: "avviso", nome: "avviso.pdf", testo: "[[pagina 1]]\nAvviso" },
  ],
});

/** Conta i campi facoltativi e le alternative di uno schema JSON: sono quelli su cui l'API mette un limite. */
function conta(nodo: unknown, c = { facoltativi: 0, alternative: 0 }): { facoltativi: number; alternative: number } {
  if (Array.isArray(nodo)) nodo.forEach((x) => conta(x, c));
  else if (nodo && typeof nodo === "object") {
    const o = nodo as Record<string, unknown>;
    if (o.properties && typeof o.properties === "object") {
      const obbligatori = new Set((o.required as string[] | undefined) ?? []);
      c.facoltativi += Object.keys(o.properties).filter((k) => !obbligatori.has(k)).length;
    }
    if (Array.isArray(o.anyOf)) c.alternative += 1;
    if (Array.isArray(o.type)) c.alternative += 1;
    Object.values(o).forEach((x) => conta(x, c));
  }
  return c;
}

describe("letture AI dedicate al Dossier", () => {
  it("la partecipazione legge solo l'avviso, il dossier perizia e avviso", () => {
    const p = contenutoDossier(richiesta("partecipazione")).map((b) => (b.type === "text" ? b.text : ""));
    expect(p).toHaveLength(2);
    expect(p[0]).toContain("Avviso di vendita: avviso.pdf");
    expect(p.join("\n")).not.toContain("Perizia: perizia.pdf");
    const d = contenutoDossier(richiesta("dossier")).map((b) => (b.type === "text" ? b.text : ""));
    expect(d).toHaveLength(3);
    expect(d[0]).toContain("[[pagina 1]]");
    // un documento scansionato si manda come PDF: l'AI legge l'immagine delle pagine, non il testo riconosciuto
    const r = richiesta("fatti");
    r.documenti[0].pdfBase64 = "JVBERi0=";
    const s = contenutoDossier(r);
    expect(s.map((b) => b.type)).toEqual(["text", "document", "text", "text"]);
    expect((s[0] as { text: string }).text).toContain("la pagina N è la N-esima pagina del PDF");
    expect((s[0] as { text: string }).text).not.toContain("[[pagina 1]]");
  });

  it("senza avviso la partecipazione non chiama l'AI", async () => {
    const r = richiesta("partecipazione");
    r.documenti = r.documenti.filter((d) => d.ruolo !== "avviso");
    const finto = { messages: { parse: () => Promise.reject(new Error("non va chiamata")) } };
    expect(await leggiDossier(finto as never, r)).toMatchObject({ ok: false, errore: "nessun documento da leggere" });
  });

  it("gli schemi non hanno campi facoltativi né alternative (limite dello schema)", () => {
    for (const schema of [LetturaPartecipazione, LetturaDossier, LetturaFatti, LetturaVerifiche]) {
      const json = zodOutputFormat(schema).schema;
      expect(conta(json)).toEqual({ facoltativi: 0, alternative: 0 });
    }
  });

  it("le modalità previste: presenza, sincrona, asincrona, mista e «non indicata» (mai indovinare)", () => {
    expect([...MODALITA]).toEqual(["in presenza", "telematica sincrona", "telematica asincrona", "sincrona mista", "non indicata"]);
    expect(SISTEMA_PARTECIPAZIONE).toContain("«non indicata»");
  });

  it("niente nomi, recapiti o IBAN; le pagine non si inventano", () => {
    for (const s of [SISTEMA_PARTECIPAZIONE, SISTEMA_DOSSIER, SISTEMA_FATTI]) {
      expect(s).toContain("Mai nomi e cognomi di persone");
      expect(s).toContain("Mai un IBAN");
      expect(s).toContain("Non inventare mai un numero di pagina");
    }
    expect(SISTEMA_DOSSIER).toContain("Non fare un punto sull'occupazione né sul contratto di locazione");
    expect(SISTEMA_DOSSIER).toContain("Non promettere mai quando l'immobile sarà libero");
  });

  it("la lettura della Scheda resta com'è: continua a ignorare le regole di partecipazione", () => {
    const sorgente = readFileSync(new URL("../src/perizie/estrazione.ts", import.meta.url), "utf8");
    expect(sorgente).toMatch(/non servono modalità di partecipazione, cauzione, saldo/);
  });

  it("una lettura completa passa lo schema", async () => {
    const lettura = {
      modalita: "in presenza", modalita_pagina: 6, dove: "Associazione Notarile, via Roma 28", gestore: "", termine_offerte: "2 febbraio 2027, ore 12:00",
      come_si_presenta: "Busta chiusa.", busta_esterno: "nessuna scritta", offerta_indicazioni: "tempo di pagamento", documenti: ["Offerta in bollo da 16 €"], cauzione_misura: "10% del prezzo offerto",
      cauzione_come: "Assegno circolare non trasferibile", cauzione_intestazione: "Procedura esecutiva RGE n. 24/2026", cauzione_pagina: 7,
      chi_puo_offrire: "Chiunque tranne il debitore", data_gara: "3 febbraio 2027, ore 9:00", gara_come: "In sala", rilancio_minimo: "1.000 €",
      rilancio_tempo: "entro due minuti", saldo_termine: "entro 120 giorni", sotto_base: "", sotto_base_pagina: 0, visita: "", pagine_regole: "6-12",
      recapiti_custode_pagina: 1, modello_offerta: "", procedura_tipo: "esecuzione immobiliare", procedura_numero: "24/2026", figura_vendita: "delegato",
      figura_pagina: 1, figura_frase: "il professionista delegato alle operazioni di vendita", termine_offerte_pagina: 6,
      termine_offerte_frase: "entro le ore 12:00 del giorno 2 febbraio 2027", data_gara_pagina: 6, data_gara_frase: "il giorno 3 febbraio 2027 alle ore 9:00",
      compenso_euro: 0, compenso_cosa: "", compenso_pagina: 0, compenso_frase: "",
    };
    expect(LetturaPartecipazione.parse(lettura).modalita).toBe("in presenza");
    const finto = {
      messages: {
        parse: (richiestaApi: { system: string; model: string; messages: { content: { type: string; text?: string }[] }[] }) => {
          // il sistema è uguale per tutte le letture: le istruzioni stanno dopo i documenti
          expect(richiestaApi.system).toBe(SISTEMA_BASE);
          expect(richiestaApi.messages[0].content.at(-1)?.text).toContain(SISTEMA_PARTECIPAZIONE);
          expect(richiestaApi.model).toBe("claude-haiku-5-5");
          return Promise.resolve({ stop_reason: "end_turn", parsed_output: lettura, usage: { input_tokens: 10, output_tokens: 5 } });
        },
      },
    };
    const r = await leggiDossier(finto as never, richiesta("partecipazione"));
    expect(r).toMatchObject({ ok: true, tipo: "partecipazione", tokenIngresso: 10, tokenUscita: 5 });
  });

  it("i fatti chiedono per ogni dato documento, pagina e frase esatta; «abuso» solo se il documento lo dice", () => {
    expect(SISTEMA_FATTI).toContain("copia ESATTA, parola per parola");
    expect(SISTEMA_FATTI).toContain("UNO PER VOCE e senza sommarli");
    expect(SISTEMA_FATTI).toContain("Impianti e certificazioni NON sono regolarizzazione edilizia");
    expect(SISTEMA_FATTI).toContain("occupazione_perizia e occupazione_avviso: che cosa dice CIASCUN documento, separatamente");
    expect(SISTEMA_FATTI).toContain("locazione_*");
    expect(SISTEMA_DOSSIER).toContain("Gli importi e le date che scrivi devono essere SOLO quelli");
    expect(SISTEMA_DOSSIER).toContain("NON sono abusi né difformità edilizie");
    expect(SISTEMA_PARTECIPAZIONE).toContain("compenso_euro: SOLO se l'avviso indica in euro l'importo");
    expect(SISTEMA_PARTECIPAZIONE).toContain("«liquidatore»");
    const fatto = { voce: "Pratica in sanatoria", importo_euro: 2500, tipo: "regolarizzazione edilizia", documento: "perizia", pagina: 10,
      frase: "regolarizzabili mediante permesso di costruire in sanatoria", gia_sottratto_dalla_stima: true, solo_se: "", da_verificare: "" };
    expect(LetturaFatti.shape.costi.element.parse(fatto).importo_euro).toBe(2500);
    // 29/12: l'effetto di un vincolo ha la sua frase; servitù a favore e a carico sono tipi diversi
    const vincolo = { descrizione: "Servitù a favore del fabbricato", tipo: "servitù a favore", documento: "perizia", pagina: 12, frase: "servitù a favore del fabbricato",
      effetto: "non indicato", effetto_documento: "perizia", effetto_pagina: 0, effetto_frase: "" };
    expect(LetturaFatti.shape.vincoli.element.parse(vincolo).tipo).toBe("servitù a favore");
    expect(() => LetturaFatti.shape.vincoli.element.parse({ ...vincolo, effetto: "forse" })).toThrow();
    expect(Object.keys(LetturaFatti.shape)).toEqual(expect.arrayContaining(["condominio", "superfici", "stato_manutenzione", "titolo_edilizio", "stime", "compenso_scaglioni"]));
    expect(SISTEMA_VERIFICA).toContain("da cercare");
  });

  it("il ricontrollo: sul testo con le voci, sull'immagine con le pagine del PDF; senza voci non chiama l'AI", async () => {
    const finto = { messages: { parse: () => Promise.reject(new Error("non va chiamata")) } };
    expect(await leggiDossier(finto as never, richiesta("ricontrolla"))).toMatchObject({ ok: false, errore: "nessuna voce da ricontrollare" });
    const voci = [{ id: "c1", descrizione: "Pratica in sanatoria", valore: "2.500 €", documento: "perizia" as const, pagina: 10 }];
    const testo = contenutoDossier({ ...richiesta("ricontrolla"), voci });
    expect(testo.at(-1)).toMatchObject({ type: "text" });
    expect((testo.at(-1) as { text: string }).text).toContain("- id c1: Pratica in sanatoria — valore: 2.500 € — documento: perizia — pagina 10");
    expect((testo.at(-1) as { text: string }).text).toContain(SISTEMA_VERIFICA);
    const immagine = contenutoDossier({ ...richiesta("immagine"), voci, immagini: [{ ruolo: "perizia", pdfBase64: "JVBERi0=", pagine: [10, 13] }] });
    expect(immagine[0]).toMatchObject({ type: "document", source: { media_type: "application/pdf" } });
    expect((immagine[1] as { text: string }).text).toContain("le pagine 10, 13 del documento «perizia»");
    expect(immagine.some((b) => b.type === "text" && b.text.includes("[[pagina 1]]"))).toBe(false);     // l'immagine, non il testo ricavato
  });

  it("il modello si può scegliere solo tra quelli ammessi", async () => {
    const finto = { messages: { parse: () => Promise.reject(new Error("non va chiamata")) } };
    expect(await leggiDossier(finto as never, { ...richiesta("fatti"), modello: "un-altro-modello" })).toMatchObject({ ok: false, errore: "modello non ammesso" });
    let visto = "";
    const buono = { messages: { parse: (a: { model: string }) => { visto = a.model; return Promise.resolve({ stop_reason: "end_turn", parsed_output: { esiti: [] }, usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 7 } }); } } };
    const r = await leggiDossier(buono as never, { ...richiesta("ricontrolla"), modello: "claude-sonnet-5-6", voci: [{ id: "a", descrizione: "x", valore: "1" }] });
    expect(visto).toBe("claude-sonnet-5-6");
    expect(r).toMatchObject({ ok: true, modello: "claude-sonnet-5-6", tokenMemoriaLetti: 7, tokenMemoriaScritti: 0 });
  });
});

// Daniele, 29/12/2026 sera, dopo la rilettura di Pomezia 4651124 e Fiumicino 4648698.
describe("allegati e ordine di liberazione", () => {
  it("gli allegati richiesti dall'avviso si elencano tutti: nessun limite di voci", () => {
    expect(SISTEMA_PARTECIPAZIONE).not.toMatch(/documenti:[^\n]*al massimo \d+ voci/);
    expect(SISTEMA_PARTECIPAZIONE).toMatch(/documenti:[^\n]*TUTTO ciò che l'avviso chiede/);
    for (const parola of ["bollo", "preso visione della perizia", "antiriciclaggio"]) expect(SISTEMA_PARTECIPAZIONE).toContain(parola);
    const venti = Array.from({ length: 20 }, (_, i) => `allegato ${i + 1}`);
    expect(LetturaPartecipazione.shape.documenti.safeParse(venti).success).toBe(true);
  });

  it("l'ordine di liberazione già emesso è un dato della lettura, con documento, pagina e frase", () => {
    for (const campo of ["liberazione_ordine", "liberazione_documento", "liberazione_pagina", "liberazione_frase"]) {
      expect(Object.keys(LetturaFatti.shape)).toContain(campo);
    }
    expect(LetturaFatti.shape.liberazione_ordine.safeParse("emesso").success).toBe(true);
    expect(LetturaFatti.shape.liberazione_ordine.safeParse("forse").success).toBe(false);
    expect(SISTEMA_FATTI).toMatch(/liberazione_ordine: «emesso» SOLO se/);
    expect(SISTEMA_FATTI).toContain("sarà emesso con il decreto di trasferimento");
  });
});
