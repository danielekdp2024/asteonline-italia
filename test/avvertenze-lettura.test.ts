/**
 * Lettura versione 5 (Daniele, 28/12/2026, asta 4652161 di Lecco): avvertenze per chi compra, altri costi a suo carico,
 * avviso di vendita letto insieme alla perizia. Nessuna chiamata vera all'AI: il client è finto.
 */
import { describe, expect, it } from "vitest";
import {
  completaEstesa,
  leggiPerizia,
  SchedaPeriziaEstesa,
  SchedaPeriziaEstesaApi,
  statoDaTipo,
  VERSIONE_SCHEDA,
  VERSIONE_SCHEDA_ESTESA,
} from "../src/perizie/estrazione.js";
import { eseguiRichiesta } from "../src/perizie/da-servizio.js";

const annuncio = { id: 1, lotto: "LOTTO UNICO", prezzoBase: 79500, comune: "Lecco", indirizzo: "Via Roma 1", descrizione: null };

/** Client finto: ricorda la richiesta e risponde con la scheda data. */
function clientFinto(risposta: Record<string, unknown>) {
  const viste: any[] = [];
  const client = {
    messages: {
      parse: async (richiesta: any) => {
        viste.push(richiesta);
        return { stop_reason: "end_turn", parsed_output: risposta, usage: { input_tokens: 10, output_tokens: 5 } };
      },
    },
  } as any;
  return { client, viste };
}

describe("lettura versione 5: avvertenze, altri costi, avviso di vendita", () => {
  it("la versione estesa è la 5; quella della rilettura notturna non cambia", () => {
    expect(VERSIONE_SCHEDA_ESTESA).toBe(5);
    expect(VERSIONE_SCHEDA).toBe(2);
  });

  it("lo schema esteso ha i due campi nuovi, come testi semplici", () => {
    const campi = Object.keys(SchedaPeriziaEstesa.shape);
    expect(campi).toContain("avvertenze_acquirente");
    expect(campi).toContain("altri_costi_acquirente");
    expect(SchedaPeriziaEstesa.shape.avvertenze_acquirente.safeParse(null).success).toBe(false);
    expect(SchedaPeriziaEstesa.shape.altri_costi_acquirente.safeParse("").success).toBe(true);
  });

  it("lo schema mandato all'API non ha i campi tolti per farlo accettare, e la lettura li rimette", async () => {
    const api = Object.keys(SchedaPeriziaEstesaApi.shape);
    for (const c of ["stato_occupazione_nota", "stato_occupazione", "piani_edificio"]) expect(api).not.toContain(c);
    for (const c of ["occupazione_tipo", "avvertenze_acquirente", "altri_costi_acquirente", "costi_regolarizzazione"]) expect(api).toContain(c);
    const { client } = clientFinto({ occupazione_tipo: "locazione opponibile", avvertenze_acquirente: "", unita: [] });
    const r = await leggiPerizia(client, annuncio, [{ nome: "p.pdf", tipo: "testo", testo: "x" }], { schema: "estesa" });
    expect(r.scheda).toMatchObject({ stato_occupazione: "locato a terzi", stato_occupazione_nota: null, piani_edificio: null });
  });

  it("stato_occupazione ricavato da occupazione_tipo", () => {
    expect(statoDaTipo("libero")).toBe("libero");
    expect(statoDaTipo("occupato dal debitore")).toBe("occupato dal debitore");
    expect(statoDaTipo("occupato senza titolo")).toBe("occupato senza titolo");
    expect(statoDaTipo("locazione non opponibile")).toBe("locato a terzi");
    expect(statoDaTipo("comodato")).toBe("altro");
    expect(statoDaTipo("assegnazione casa coniugale")).toBe("altro");
    expect(statoDaTipo("non indicato")).toBeNull();
    expect(statoDaTipo(undefined)).toBeNull();
  });

  it("la scheda della rilettura notturna (versione 2) esce com'è", () => {
    const base = { stato_occupazione: "libero", stato_occupazione_nota: "libero al sopralluogo", piani_edificio: 3 };
    expect(completaEstesa(base)).toBe(base);
  });

  it("l'avviso letto insieme alla perizia è presentato all'AI come avviso di vendita", async () => {
    const { client, viste } = clientFinto({ occupazione_tipo: "libero", unita: [] });
    await leggiPerizia(
      client,
      annuncio,
      [
        { nome: "PERIZ-1.pdf", tipo: "testo", testo: "testo della perizia" },
        { nome: "AVEND-2.pdf", tipo: "testo", testo: "testo dell'avviso", ruolo: "avviso" },
      ],
      { schema: "estesa" },
    );
    const blocchi = viste[0].messages[0].content.map((b: any) => b.text ?? "");
    expect(blocchi[0]).toMatch(/^=== Perizia: PERIZ-1\.pdf \[file 1 di 2/);
    expect(blocchi[1]).toMatch(/^=== Avviso di vendita: AVEND-2\.pdf \[file 2 di 2/);
  });

  it("le istruzioni chiedono rischi anche solo probabili, tutte le righe dei costi e la lettura dell'avviso", async () => {
    const { client, viste } = clientFinto({ occupazione_tipo: "libero", unita: [] });
    await leggiPerizia(client, annuncio, [{ nome: "p.pdf", tipo: "testo", testo: "x" }], { schema: "estesa" });
    const sistema: string = viste[0].system;
    expect(sistema).toContain("RISCHI E AVVERTENZE (eccezione alla regola dei dati certi)");
    expect(sistema).toContain("amianto");
    expect(sistema).toContain("La somma\ndelle righe deve dare il totale indicato dal perito");
    expect(sistema).toContain("AVVISO DI VENDITA: se tra i documenti c'è anche l'avviso di vendita");
    expect(sistema).toContain('"fabbricato non costituito in condominio"');
    expect(sistema).toContain("valore_stima_euro è il valore finale del perito dopo gli\nabbattimenti");
    // la rilettura notturna non riceve le istruzioni nuove: non deve cambiare né costare di più
    const base = clientFinto({ unita: [] });
    await leggiPerizia(base.client, annuncio, [{ nome: "p.pdf", tipo: "testo", testo: "x" }]);
    expect(base.viste[0].system).not.toContain("avvertenze_acquirente");
  });

  it("il ponte del servizio passa il ruolo «avviso» alla lettura", async () => {
    let viste: any[] = [];
    const leggi = (async (_c: any, _a: any, p: any) => {
      viste = p;
      return { scheda: null, stop: "end_turn", tokenIngresso: 1, tokenUscita: 1 };
    }) as any;
    await eseguiRichiesta(
      {} as any,
      {
        annuncio,
        perizie: [
          { nome: "PERIZ-1.pdf", tipo: "testo", testo: "x" },
          { nome: "AVEND-2.pdf", tipo: "testo", testo: "y", ruolo: "avviso" },
        ],
        schema: "estesa",
      },
      leggi,
    );
    expect(viste.map((p) => p.ruolo)).toEqual([undefined, "avviso"]);
  });
});

// Daniele, 1/1/2027 (Scheda dell'asta 4654526 di Pomezia: «Libero» su una casa abitata). Le stesse regole valgono anche
// nel servizio, che le applica dopo la lettura: qui si controlla che la lettura le riceva.
describe("istruzioni della lettura: occupazione della casa, avviso, dato assente, spese condominiali, box", () => {
  async function istruzioni(): Promise<string> {
    const { client, viste } = clientFinto({ occupazione_tipo: "occupato senza titolo", avvertenze_acquirente: "", unita: [] });
    await leggiPerizia(client, annuncio, [
      { nome: "p.pdf", tipo: "testo", testo: "x" },
      { nome: "a.pdf", tipo: "testo", testo: "y", ruolo: "avviso" },
    ], { schema: "estesa" });
    const s = viste[0].system;
    return (typeof s === "string" ? s : JSON.stringify(s)).replace(/\s+/g, " ");
  }

  it("l'occupazione è quella della casa: box e cantina non la cambiano, e «libero» dell'avviso non la corregge", async () => {
    const s = await istruzioni();
    expect(s).toContain("Box, garage, cantina, posto auto e le altre pertinenze non la cambiano");
    expect(s).toContain('occupazione_tipo resta quello ANCHE SE l\'avviso scrive "libero"');
    expect(s).toContain("o se la perizia stessa conclude che l'immobile è libero");
  });

  it("l'avviso non è un'integrazione della perizia e non entra nei dati aggiornati", async () => {
    const s = await istruzioni();
    expect(s).toContain("L'avviso NON è un'integrazione della perizia");
    expect(s).toContain("non va MAI citato in dati_aggiornati");
    expect(s).not.toContain("Valgono come documento più recente");
  });

  it("«N.D.» è un dato assente: né voce di costo né avvertenza sull'IVA", async () => {
    const s = await istruzioni();
    expect(s).toContain('"Vendita soggetta a IVA: N.D." NON è un\'avvertenza sull\'IVA');
    expect(s).toContain('mai "n.d." al posto del motivo');
  });

  it("spese condominiali con gli importi della perizia; box con i metri reali, non convenzionali", async () => {
    const s = await istruzioni();
    expect(s).toContain("se la perizia dà gli importi, anche approssimati o solo dichiarati, riportali sempre con la cifra");
    expect(s).toContain("I metri convenzionali o ragguagliati");
    expect(s).toContain('"box di 27 mq netti"');
  });
});
