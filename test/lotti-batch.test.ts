// Lotti Batch che non vanno persi (Daniele, 29/12/2026 sera, punto 3): id salvato appena inviato, nessun annullamento,
// spesa registrata una volta sola e esiti ripresi al giro dopo invece di pagarli di nuovo.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { chiudiLotti, erroreDefinitivo, esitiSalvati, filePersi, impronta, inviaLotto, leggiRegistro, lottiCon, type ClientLotti, type Opzioni } from "../scripts/controllo-foto/correzione/lotti_batch.mjs";

const ok = (tipo: string, i = 3000, u = 200) => ({ type: "succeeded", message: { stop_reason: "end_turn", usage: { input_tokens: i, output_tokens: u }, content: [{ type: "text", text: JSON.stringify({ tipo }) }] } });

/** Client finto: stato del lotto per lettura, risultati quando è finito; conta le chiamate. Non ha «cancel». */
function finto(stati: (string | Error)[], risultati: { custom_id: string; result: any }[], erroreRisultati: boolean | Error = false) {
  const conta = { create: 0, retrieve: 0, results: 0 };
  const c: ClientLotti = {
    async create() { conta.create++; return { id: "msgbatch_1", processing_status: "in_progress" }; },
    async retrieve(id) {
      const s = stati[Math.min(conta.retrieve++, stati.length - 1)];
      if (s instanceof Error) throw s;
      return { id, processing_status: s, request_counts: { processing: s === "ended" ? 0 : 1, succeeded: 0, errored: 0 } };
    },
    async results() {
      conta.results++;
      if (erroreRisultati) throw erroreRisultati instanceof Error ? erroreRisultati : new Error("rete giù");
      return (async function* () { yield* risultati; })();
    },
  };
  return { c, conta };
}

function opzioni(client: ClientLotti, registro: string, attesaMaxMs = 60_000) {
  const spese: number[] = [];
  let t = 0;
  const o: Opzioni = {
    client, registro, attesaMaxMs, pausaMs: 10_000,
    prezzo: (i, u) => (i * 0.05 + u * 0.25) / 1e6,
    leggiEsito: (m) => JSON.parse(m.content[0].text),
    spendi: (d) => spese.push(d),
    ora: () => t,
    dormi: async (ms) => { t += ms; },
    log: () => {},
  };
  return { o, spese };
}

const cartella = () => mkdtempSync(join(tmpdir(), "lotti-"));
const H1 = impronta(Buffer.from("foto uno"), "regole");
const H2 = impronta(Buffer.from("foto due"), "regole");
const richieste = [
  { custom_id: "f0", voce: { id: "4658019/1", impronta: H1 }, params: {} },
  { custom_id: "f1", voce: { id: "4658019/2", impronta: H2 }, params: {} },
];

describe("lotti Batch: niente spesa né esiti persi", () => {
  it("l'id del lotto è nel registro appena inviato, prima di aspettare", async () => {
    const reg = join(cartella(), "lotti_batch.json");
    const { c } = finto(["in_progress"], []);
    const id = await inviaLotto(opzioni(c, reg).o, richieste);
    expect(id).toBe("msgbatch_1");
    const r = leggiRegistro(reg);
    expect(r.lotti.map((l) => l.lotto)).toEqual(["msgbatch_1"]);
    expect(r.lotti[0].voci.f1).toEqual({ id: "4658019/2", impronta: H2 });
    expect(JSON.parse(readFileSync(reg, "utf8")).lotti[0].voci.f0.impronta).toBe(H1); // le richieste (immagini) non si salvano
  });

  it("oltre l'attesa massima: fermo, il lotto non si annulla e resta nel registro, nessuna spesa ancora", async () => {
    const reg = join(cartella(), "lotti_batch.json");
    const { c } = finto(["in_progress"], []);
    const { o, spese } = opzioni(c, reg, 60_000);
    await inviaLotto(o, richieste);
    const r = await chiudiLotti(o, new Set(["msgbatch_1"]), 0);
    expect(r.fermo).toMatch(/non finito in 1 minuti: non annullato, lo riprendo al giro dopo/);
    expect(leggiRegistro(reg).lotti).toHaveLength(1);
    expect(spese).toEqual([]);
    expect("cancel" in c).toBe(false);
  });

  it("lettura dello stato in errore: fermo dopo 5 tentativi, il lotto resta", async () => {
    const reg = join(cartella(), "lotti_batch.json");
    const { c, conta } = finto([new Error("500")], []);
    const { o } = opzioni(c, reg);
    await inviaLotto(o, richieste);
    const r = await chiudiLotti(o, new Set(["msgbatch_1"]), 0);
    expect(r.fermo).toMatch(/lettura del lotto msgbatch_1 in errore/);
    expect(conta.retrieve).toBe(5);
    expect(leggiRegistro(reg).lotti).toHaveLength(1);
  });

  it("esiti non leggibili: fermo e lotto tenuto, nessuna spesa", async () => {
    const reg = join(cartella(), "lotti_batch.json");
    const { c } = finto(["ended"], [], true);
    const { o, spese } = opzioni(c, reg);
    await inviaLotto(o, richieste);
    const r = await chiudiLotti(o, new Set(["msgbatch_1"]), 0);
    expect(r.fermo).toMatch(/esiti del lotto msgbatch_1 non letti/);
    expect(leggiRegistro(reg).lotti).toHaveLength(1);
    expect(spese).toEqual([]);
  });

  it("il giro dopo riprende il lotto finito: spesa registrata una volta, esiti salvati, niente nuovo invio", async () => {
    const reg = join(cartella(), "lotti_batch.json");
    // giro 1: il lotto non finisce in tempo
    const g1 = finto(["in_progress"], []);
    const a = opzioni(g1.c, reg);
    await inviaLotto(a.o, richieste);
    expect((await chiudiLotti(a.o, new Set(["msgbatch_1"]), 0)).fermo).not.toBe("");
    // giro 2: stesse foto (stesse impronte) → il registro le trova nel lotto sospeso, che ora è finito
    const g2 = finto(["ended"], [{ custom_id: "f0", result: ok("foto") }, { custom_id: "f1", result: ok("planimetria", 3000, 400) }]);
    const b = opzioni(g2.c, reg);
    const dove = lottiCon(reg, new Set([H1, H2]));
    expect([...dove.values()]).toEqual(["msgbatch_1", "msgbatch_1"]);
    const r = await chiudiLotti(b.o, new Set(dove.values()), 0);
    expect(r.fermo).toBe("");
    expect(g2.conta.create).toBe(0);
    expect(b.spese).toHaveLength(1);
    expect(b.spese[0]).toBeCloseTo((6000 * 0.05 + 600 * 0.25) / 1e6, 10);
    expect(r.esiti.get(H2)?.esito).toEqual({ tipo: "planimetria" });
    expect(leggiRegistro(reg).lotti).toEqual([]);
    // giro 3: niente da chiudere, nessuna seconda spesa; gli esiti restano riusabili per impronta
    const c = opzioni(finto(["ended"], []).c, reg);
    await chiudiLotti(c.o, new Set(), 0);
    expect(c.spese).toEqual([]);
    expect([...esitiSalvati(reg, [H1, H2, "altra"]).keys()]).toEqual([H1, H2]);
  });

  it("richieste in errore o scadute: non pagate, da rimandare, e non salvate come esito", async () => {
    const reg = join(cartella(), "lotti_batch.json");
    const { c } = finto(["ended"], [{ custom_id: "f0", result: ok("foto") }, { custom_id: "f1", result: { type: "expired" } }]);
    const { o, spese } = opzioni(c, reg);
    await inviaLotto(o, richieste);
    const r = await chiudiLotti(o, new Set(["msgbatch_1"]), 0);
    expect([...r.errori]).toEqual([H2]);
    expect(spese[0]).toBeCloseTo((3000 * 0.05 + 200 * 0.25) / 1e6, 10);
    expect([...esitiSalvati(reg, [H1, H2]).keys()]).toEqual([H1]);
  });

  it("un lotto vecchio ancora in corso senza foto di questa lista non blocca il giro", async () => {
    const reg = join(cartella(), "lotti_batch.json");
    const { c, conta } = finto(["in_progress"], []);
    const { o } = opzioni(c, reg);
    await inviaLotto(o, richieste);
    const r = await chiudiLotti(o, new Set(), 0);
    expect(r.fermo).toBe("");
    expect(conta.retrieve).toBe(1);
    expect(leggiRegistro(reg).lotti).toHaveLength(1);
  });

  it("l'impronta cambia con le regole o con i byte del file", () => {
    expect(impronta(Buffer.from("foto uno"), "regole")).toBe(H1);
    expect(impronta(Buffer.from("foto uno"), "regole nuove")).not.toBe(H1);
    expect(H2).not.toBe(H1);
  });

  it("il controllo Batch usa il registro e non annulla più i lotti", () => {
    const src = readFileSync(new URL("../scripts/controllo-foto/correzione/controllo_v4_batch.mts", import.meta.url), "utf8");
    expect(src).toContain("inviaLotto(o,");
    expect(src).toContain("chiudiLotti(o,");
    expect(src).not.toMatch(/batches\.cancel/);
    const giro = readFileSync(new URL("../src/foto/correzione-giro.ts", import.meta.url), "utf8");
    expect(giro).toContain('FOTO_BATCH_REGISTRO: join(BASE, "lotti_batch.json")');
  });
});

describe("lotti Batch: caso raro del lotto non più leggibile (29/12 notte)", () => {
  const errore = (status: number, message = `${status}`) => Object.assign(new Error(message), { status });

  it("riconosce solo gli errori definitivi", () => {
    expect(erroreDefinitivo(errore(404))).toBe(true);
    expect(erroreDefinitivo(errore(410))).toBe(true);
    expect(erroreDefinitivo(new Error("No batch `results_url`; Has it finished processing? ended - msgbatch_1"))).toBe(true);
    for (const e of [errore(500), errore(529), errore(429), new Error("fetch failed"), undefined]) expect(erroreDefinitivo(e)).toBe(false);
  });

  it("lotto che non esiste più: tolto dal registro, avviso con l'id, nessun fermo, foto di nuovo da inviare", async () => {
    const reg = join(cartella(), "lotti_batch.json");
    const { c, conta } = finto([errore(404, "batch non trovato")], []);
    const { o, spese } = opzioni(c, reg);
    await inviaLotto(o, richieste);
    const r = await chiudiLotti(o, new Set(["msgbatch_1"]), 0);
    expect(r.fermo).toBe("");
    expect(conta.retrieve).toBe(1); // nessun nuovo tentativo: è definitivo
    expect(r.persi).toEqual([{ lotto: "msgbatch_1", motivo: "batch non trovato", foto: 2 }]);
    expect(leggiRegistro(reg).lotti).toEqual([]);
    expect(lottiCon(reg, new Set([H1, H2])).size).toBe(0); // il giro le rimanda in un lotto nuovo
    expect(esitiSalvati(reg, [H1, H2]).size).toBe(0);
    expect(spese).toEqual([]);
    const avviso = JSON.parse(readFileSync(filePersi(reg), "utf8").trim());
    expect(avviso).toMatchObject({ lotto: "msgbatch_1", foto: 2 });
    expect(filePersi(reg)).toMatch(/lotti_batch_persi\.jsonl$/);
    // il giro dopo non si ferma più su quelle foto
    const dopo = await chiudiLotti(opzioni(finto(["ended"], []).c, reg).o, new Set(), 0);
    expect(dopo.fermo).toBe("");
  });

  it("esiti scaduti (lotto finito senza results_url): tolto dal registro con l'avviso", async () => {
    const reg = join(cartella(), "lotti_batch.json");
    const { c } = finto(["ended"], [], new Error("No batch `results_url`; Has it finished processing? ended - msgbatch_1"));
    const { o } = opzioni(c, reg);
    await inviaLotto(o, richieste);
    const r = await chiudiLotti(o, new Set(["msgbatch_1"]), 0);
    expect(r.fermo).toBe("");
    expect(r.persi.map((p) => p.lotto)).toEqual(["msgbatch_1"]);
    expect(leggiRegistro(reg).lotti).toEqual([]);
  });

  it("errore di rete o del server: il lotto resta nel registro, nessun avviso", async () => {
    const reg = join(cartella(), "lotti_batch.json");
    const { c } = finto(["ended"], [], errore(503));
    const { o } = opzioni(c, reg);
    await inviaLotto(o, richieste);
    const r = await chiudiLotti(o, new Set(["msgbatch_1"]), 0);
    expect(r.fermo).toMatch(/non letti/);
    expect(r.persi).toEqual([]);
    expect(leggiRegistro(reg).lotti).toHaveLength(1);
  });

  it("il resoconto del giro scrive l'avviso con l'id del lotto", () => {
    const giro = readFileSync(new URL("../src/foto/correzione-giro.ts", import.meta.url), "utf8");
    expect(giro).toContain('join(BASE, "lotti_batch_persi.jsonl")');
    expect(giro).toMatch(/Lotto Batch \$\{x\.lotto\} non più leggibile/);
  });
});
