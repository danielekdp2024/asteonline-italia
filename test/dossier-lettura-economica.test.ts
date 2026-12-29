import { describe, expect, it } from "vitest";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import {
  CAMPI_PARTECIPAZIONE,
  contenutoDossier,
  ESITI_DUBBIO,
  leggiDossier,
  LetturaFatti,
  LetturaFatti1,
  LetturaFatti2,
  LetturaPartecipazione,
  LetturaRevisione,
  SISTEMA_BASE,
  SISTEMA_FATTI,
  SISTEMA_REVISIONE,
  type RichiestaDossier,
} from "../src/perizie/dossier.js";

/** Lettura economica del Dossier (Daniele, 29/12/2026): fatti in due metà per il modello economico, revisione del modello
 *  potente sulle sole pagine dubbie, documenti parziali, conteggio dei token senza leggere. */
const richiesta = (tipo: RichiestaDossier["tipo"]): RichiestaDossier => ({
  tipo,
  annuncio: { id: "1", lotto: "UNICO", comune: "Telgate", indirizzo: "Via Roma 1", prezzoBase: 78200 },
  documenti: [
    { ruolo: "perizia", nome: "perizia.pdf", testo: "[[pagina 10]]\nSanatoria: 2.500 €", pagine: [10] },
    { ruolo: "avviso", nome: "avviso.pdf", testo: "[[pagina 1]]\nAvviso" },
  ],
});
const dubbi = [
  { id: "d1", testo: "costo «Rate delle facciate» di 7.465,20 €: lo riporta una sola lettura", documento: "perizia" as const, pagine: [13] },
  { id: "t1", testo: "la pagina parla di «amianto» e nessun fatto la cita", documento: "perizia" as const, pagine: [36] },
];
const testi = (r: RichiestaDossier) => contenutoDossier(r).map((b) => (b.type === "text" ? b.text : ""));

function facoltativi(nodo: unknown, c = { n: 0 }): number {
  if (Array.isArray(nodo)) nodo.forEach((x) => facoltativi(x, c));
  else if (nodo && typeof nodo === "object") {
    const o = nodo as Record<string, unknown>;
    if (o.properties && typeof o.properties === "object") {
      const obbligatori = new Set((o.required as string[] | undefined) ?? []);
      c.n += Object.keys(o.properties).filter((k) => !obbligatori.has(k)).length;
    }
    if (Array.isArray(o.anyOf) || Array.isArray(o.type)) c.n += 1;
    Object.values(o).forEach((x) => facoltativi(x, c));
  }
  return c.n;
}

describe("lettura economica del Dossier: il ponte", () => {
  it("i fatti in due metà: insieme sono lo schema intero, senza campi doppi né mancanti", () => {
    const uno = Object.keys(LetturaFatti1.shape);
    const due = Object.keys(LetturaFatti2.shape);
    expect(uno.filter((k) => due.includes(k))).toEqual([]);
    expect([...uno, ...due].sort()).toEqual(Object.keys(LetturaFatti.shape).sort());
    // costi, irregolarità, occupazione, locazione e spese da una parte; catasto, stima e vincoli dall'altra
    expect(uno).toEqual(expect.arrayContaining(["costi", "irregolarita", "occupazione_perizia", "locazione_scadenza", "spese_arretrate_euro"]));
    expect(due).toEqual(expect.arrayContaining(["catasto", "valore_stima_euro", "vincoli", "superficie_mq"]));
    for (const schema of [LetturaFatti1, LetturaFatti2, LetturaRevisione]) expect(facoltativi(zodOutputFormat(schema).schema)).toBe(0);
    // stesse istruzioni dei fatti interi, più l'avviso che l'altra metà la compila un'altra lettura
    for (const tipo of ["fatti_1", "fatti_2"] as const) {
      const ultimo = testi({ ...richiesta(tipo), documenti: richiesta(tipo).documenti.map((d) => ({ ...d, pagine: undefined })) }).at(-1) ?? "";
      expect(ultimo).toContain(SISTEMA_FATTI);
      expect(ultimo).toContain("compila SOLO i campi chiesti dallo schema");
      expect(ultimo).toContain("Compila i fatti del lotto di questo annuncio");
    }
  });

  it("ogni metà chiede il suo schema al modello scelto", async () => {
    const visti: { model: string; chiavi: string[] }[] = [];
    const finto = {
      messages: {
        parse: (a: { model: string; output_config: { format: { schema: { properties: Record<string, unknown> } } } }) => {
          visti.push({ model: a.model, chiavi: Object.keys(a.output_config.format.schema.properties) });
          return Promise.resolve({ stop_reason: "end_turn", parsed_output: {}, usage: { input_tokens: 3, output_tokens: 2 } });
        },
      },
    };
    await leggiDossier(finto as never, { ...richiesta("fatti_1"), modello: "claude-haiku-5-5" });
    await leggiDossier(finto as never, { ...richiesta("fatti_2"), modello: "claude-haiku-5-5" });
    expect(visti.map((v) => v.model)).toEqual(["claude-haiku-5-5", "claude-haiku-5-5"]);
    expect(visti[0].chiavi).toContain("costi");
    expect(visti[0].chiavi).not.toContain("vincoli");
    expect(visti[1].chiavi).toContain("vincoli");
    expect(visti[1].chiavi).not.toContain("costi");
  });

  it("un documento parziale dice quali pagine arrivano, come testo o come PDF", () => {
    const t = testi(richiesta("fatti"));
    expect(t[0]).toContain("Di questo documento ricevi SOLO le pagine 10");
    expect(t[0]).toContain("[[pagina 10]]");
    expect(t[1]).not.toContain("ricevi SOLO le pagine");                       // l'avviso è intero
    const r = richiesta("revisione");
    r.documenti[0] = { ruolo: "perizia", nome: "perizia.pdf", testo: "", pdfBase64: "JVBERi0=", pagine: [9, 10, 11] };
    const blocchi = contenutoDossier({ ...r, daRivedere: "{}", dubbi });
    expect(blocchi.map((b) => b.type)).toEqual(["text", "document", "text", "text"]);
    const primo = (blocchi[0] as { text: string }).text;
    expect(primo).toContain("Il PDF contiene, nell'ordine, le pagine 9, 10, 11 del documento: la prima pagina del PDF è la pagina 9");
    expect(primo).not.toContain("la pagina N è la N-esima pagina del PDF");
  });

  it("la revisione riceve i fatti da rivedere e i dubbi con la pagina; senza dubbi non chiama l'AI", async () => {
    const finto = { messages: { parse: () => Promise.reject(new Error("non va chiamata")) } };
    expect(await leggiDossier(finto as never, richiesta("revisione"))).toMatchObject({ ok: false, errore: "nessun dubbio da rivedere" });
    expect(await leggiDossier(finto as never, { ...richiesta("revisione"), daRivedere: "{}", dubbi: [] })).toMatchObject({ ok: false, errore: "nessun dubbio da rivedere" });
    const ultimo = testi({ ...richiesta("revisione"), daRivedere: '{"fatti": {"costi": []}}', dubbi }).at(-1) ?? "";
    expect(ultimo).toContain(SISTEMA_REVISIONE);
    expect(ultimo).toContain('FATTI E PARTECIPAZIONE DA RIVEDERE:\n{"fatti": {"costi": []}}');
    expect(ultimo).toContain("- id d1 — perizia, pagine 13: costo «Rate delle facciate» di 7.465,20 €: lo riporta una sola lettura");
    expect(ultimo).toContain("- id t1 — perizia, pagine 36: la pagina parla di «amianto»");
    expect(ultimo).toContain("Rivedi i dubbi e restituisci i fatti completi");
    // le regole della partecipazione entrano solo se c'è un dubbio sulla partecipazione (id «p…»)
    expect(ultimo).not.toContain("Le regole dei campi della «partecipazione»");
    const conPart = testi({ ...richiesta("revisione"), daRivedere: "{}", dubbi: [...dubbi, { id: "p1", testo: "termine", documento: "avviso", pagine: [2] }] }).at(-1) ?? "";
    expect(conPart).toContain("Le regole dei campi della «partecipazione»");
    // le regole che contano: nulla si toglie senza motivo, mai due volte la stessa spesa, frase esatta
    expect(SISTEMA_REVISIONE).toContain("mai due volte la stessa spesa");
    expect(SISTEMA_REVISIONE).toContain("frase ESATTA");
  });

  it("la risposta della revisione: fatti completi, correzioni ai soli campi veri, un esito ammesso per dubbio", () => {
    expect(CAMPI_PARTECIPAZIONE).toEqual(Object.keys(LetturaPartecipazione.shape).filter((k) => k !== "documenti"));
    expect([...ESITI_DUBBIO]).toEqual(["confermato", "corretto", "aggiunto", "tolto", "nulla da aggiungere"]);
    const s = LetturaRevisione.shape;
    expect(Object.keys(s)).toEqual(["fatti", "partecipazione", "dubbi"]);
    expect(s.partecipazione.safeParse([{ campo: "termine_offerte", valore: "12 gennaio 2027" }]).success).toBe(true);
    expect(s.partecipazione.safeParse([{ campo: "documenti", valore: "x" }]).success).toBe(false);
    expect(s.partecipazione.safeParse([{ campo: "inventato", valore: "x" }]).success).toBe(false);
    expect(s.dubbi.safeParse([{ id: "d1", esito: "confermato", nota: "" }]).success).toBe(true);
    expect(s.dubbi.safeParse([{ id: "d1", esito: "forse", nota: "" }]).success).toBe(false);
  });

  it("il conteggio dei token non legge: stessa richiesta, nessuna lettura", async () => {
    let contata: { model: string; system: string; messages: { content: unknown[] }[] } | null = null;
    const finto = {
      messages: {
        parse: () => Promise.reject(new Error("non va chiamata")),
        countTokens: (a: { model: string; system: string; messages: { content: unknown[] }[] }) => { contata = a; return Promise.resolve({ input_tokens: 83047 }); },
      },
    };
    const r = await leggiDossier(finto as never, { ...richiesta("fatti"), modello: "claude-haiku-5-5", soloConta: true });
    expect(r).toMatchObject({ ok: true, contati: true, tokenIngresso: 83047, tokenUscita: 0, modello: "claude-haiku-5-5" });
    expect(r.lettura).toBeUndefined();
    expect(contata!.system).toBe(SISTEMA_BASE);
    expect(contata!.model).toBe("claude-haiku-5-5");
    expect(contata!.messages[0].content).toHaveLength(3);
  });
});
