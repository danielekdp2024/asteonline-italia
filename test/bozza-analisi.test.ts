/**
 * Bozza automatica dell'analisi della perizia:
 *  - la bozza immediata per lo staff, composta dai dati già letti (sito/gestione/bozza-analisi.js);
 *  - la fase notturna che fa scrivere all'AI le quattro parti (src/fasi/analisi.ts), provata con
 *    un database vero (PGlite), un archivio finto e una "AI" finta: nessuna chiamata a pagamento.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Repo } from "../src/db/repo.js";
import { bozzeAnalisi } from "../src/fasi/analisi.js";
import type { BozzaAnalisi } from "../src/perizie/analisi.js";
import type { Perizia } from "../src/perizie/estrazione.js";
import { comeUtente, SUPABASE_FINTO } from "./supabase-finto.js";

const modulo = "../sito/gestione/bozza-analisi.js"; // pagina dello staff: JavaScript puro, senza tipi
let bozzaDaScheda: (s: unknown, asta?: unknown) => Record<string, string> | null;
let bozzaPer: (p: unknown) => any;
let restaDaCompletare: (testi: (string | null)[]) => boolean;

let db: PGlite;
let repo: Repo;
let pdf: Buffer;
const CLIENTE = "00000000-0000-0000-0000-0000000000c1";
const ALTRO = "00000000-0000-0000-0000-0000000000c2";

const BUONA: BozzaAnalisi = {
  lotto_trovato: true, leggibile: true,
  occupazione: "- Abitato dall'esecutato (perizia, pagina 7).",
  difformita: "- Abusivo e non sanabile (perizia, pagina 9).",
  stima: "- Valore 0 € (perizia, pagina 10).\n- Valore 500.000 € (integrazione, pagina 2).",
  vincoli_spese: "- Pignoramento del 19/04/2017 (perizia, pagina 8).",
  da_verificare: ["Foglio 36 nell'annuncio, 136 in perizia."],
};
const esito = (bozza: BozzaAnalisi | null, stop = "end_turn") => ({ bozza, stop, tokenIngresso: 1000, tokenUscita: 200 });
const archivio = { leggi: async () => pdf, carica: async () => ({ id: "", link: "" }), verifica: async () => {} };
const ctx = () => ({ repo, archivio, scadenza: Date.now() + 60_000 });
const bozze = async () => (await db.query<{ id: number; id_annuncio: number; stato: string; bozza: any }>(
  "select id, id_annuncio, stato, bozza from analisi_perizie order by id")).rows;

beforeAll(async () => {
  ({ bozzaDaScheda, bozzaPer, restaDaCompletare } = await import(modulo));
  db = new PGlite();
  await db.exec(SUPABASE_FINTO);
  for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
  }
  repo = new Repo(async (sql: string, params?: unknown[]) => (await db.query<any>(sql, params as any[])).rows);

  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 2; i++) {
    const pagina = doc.addPage();
    const riga = `Perizia di prova, pagina ${i}. L'immobile risulta abitato dall'esecutato. Valore di stima 100.000 euro.`;
    for (let r = 0; r < 6; r++) pagina.drawText(riga, { x: 40, y: 780 - r * 20, size: 9, font });
  }
  pdf = Buffer.from(await doc.save());

  await db.exec(`
    insert into auth.users (id, email, email_confirmed_at) values ('${CLIENTE}', 'uno@example.test', now()), ('${ALTRO}', 'due@example.test', now());
    insert into clienti (nome, cognome, email, telefono, utente_id, consenso_privacy) values
      ('Uno', 'Prova', 'uno@example.test', '333 1112223', '${CLIENTE}', now()), ('Due', 'Prova', 'due@example.test', '333 4445556', '${ALTRO}', now());
    insert into aste (id_annuncio, categoria, comune, prezzo_base, offerta_minima, stato, numero_lotto) values
      (101, 'residenziale', 'Aprilia', 105468.75, 79101.57, 'in_corso', '1'),
      (102, 'residenziale', 'Latina', 80000, 60000, 'in_corso', '1');
    insert into allegati (id_allegato, id_annuncio, tipo, nome_file, link_pvp, drive_file_id) values
      (1, 101, 'PERIZ', 'perizia.pdf', 'https://example.test/1', 'drive-1'),
      (2, 101, 'ALTRO', 'integrazione_della_perizia.pdf', 'https://example.test/2', 'drive-2');
  `);
}, 60_000); // con tutta la suite in parallelo l'avvio del database può superare i 10 secondi

beforeEach(async () => { await db.exec("delete from analisi_perizie"); });

describe("bozza immediata dai dati già letti (pagina dello staff)", () => {
  const scheda = { stato_occupazione: "occupato dal debitore", stato_occupazione_nota: "Abitato dall'esecutato e dalla famiglia", abusi: true,
    abusi_nota: "Veranda chiusa senza titolo, sanabile", costo_regolarizzazione_euro: 4500, valore_stima_euro: 98000, valore_mercato_euro: 115000,
    spese_condominiali_insolute_euro: 1260 };

  it("compone le quattro parti e dice cosa resta da ricavare dalla perizia", () => {
    const b = bozzaDaScheda(scheda, { prezzo_base: 73500, offerta_minima: 55125 })!;
    expect(b.occupazione).toBe("- Stato indicato in perizia: occupato dal debitore.\n- Abitato dall'esecutato e dalla famiglia.");
    expect(b.difformita).toContain("- La perizia segnala abusi o difformità.");
    expect(b.difformita).toContain("4.500 €");
    expect(b.stima).toContain("- Valore di stima finale del perito: 98.000 €.");
    expect(b.stima).toContain("Dall'annuncio (non dalla perizia): prezzo base 73.500 €, offerta minima 55.125 €.");
    expect(b.stima).toContain("da ricavare dalla perizia");
    expect(b.vincoli_spese).toContain("1.260 €");
    expect(b.vincoli_spese).toContain("da ricavare dalla perizia");
    // i promemoria per lo staff impediscono di rendere pronta l'analisi finché restano nel testo
    expect(restaDaCompletare(Object.values(b))).toBe(true);
    expect(restaDaCompletare([BUONA.occupazione, BUONA.stima, null, ""])).toBe(false);
  });

  it("non inventa: dove il dato manca lo dice, e «nessun abuso» è diverso da «non si sa»", () => {
    const vuota = bozzaDaScheda({ abusi: null, stato_occupazione: null, valore_stima_euro: null })!;
    expect(vuota.occupazione).toMatch(/Dato non presente/);
    expect(vuota.difformita).toMatch(/Dato non presente/);
    expect(vuota.stima).toMatch(/Dato non presente/);
    expect(bozzaDaScheda({ abusi: false })!.difformita).toBe("- La perizia non segnala abusi o difformità.");
    expect(bozzaDaScheda(null)).toBeNull();
    expect(bozzaDaScheda({})).toBeNull();
  });

  it("preferisce la lettura dedicata; se non è riuscita ripiega sulla scheda e lo dice", () => {
    const lettura = bozzaPer({ bozza: { ...BUONA, creata_il: "2026-11-21T03:00:00Z", documenti: ["perizia.pdf (14 pagine)"] }, scheda_perizia: scheda });
    expect(lettura.origine).toBe("lettura");
    expect(lettura.parti.stima).toContain("500.000");
    expect(lettura.daVerificare).toHaveLength(1);

    const ripiego = bozzaPer({ bozza: { errore: "Perizia quasi del tutto illeggibile.", tentativi: 1 }, scheda_perizia: scheda });
    expect(ripiego.origine).toBe("scheda");
    expect(ripiego.problema).toContain("illeggibile");

    expect(bozzaPer({ bozza: null, scheda_perizia: null })).toBeNull();
    expect(bozzaPer({ bozza: { errore: "Nessuna perizia", tentativi: 3 }, scheda_perizia: null })).toMatchObject({ origine: null, parti: null });
  });
});

describe("fase notturna: bozze di analisi", () => {
  it("scrive la bozza per le analisi richieste, con perizia e integrazione, e la salva per lo staff", async () => {
    await db.exec("insert into analisi_perizie (cliente_id, id_annuncio) values (1, 101)");
    let ricevute: Perizia[] = [];
    const stat = await bozzeAnalisi(ctx(), { scrivi: async (a, p) => { ricevute = p; expect(a.id).toBe(101); return esito(BUONA); } });
    expect(stat).toMatchObject({ scritte: 1, riusate: 0, non_riuscite: 0, tokenIngresso: 1000 });
    expect(ricevute.map((p) => p.nome)).toEqual(["perizia.pdf", "integrazione_della_perizia.pdf"]);
    const [riga] = await bozze();
    expect(riga.stato).toBe("richiesta"); // resta da rivedere: il motore non la rende mai pronta
    expect(riga.bozza).toMatchObject({ occupazione: BUONA.occupazione, stima: BUONA.stima, versione: 1, accorciata: false });
    expect(riga.bozza.documenti).toEqual(["perizia.pdf (2 pagine)", "integrazione_della_perizia.pdf (2 pagine)"]);
    expect(riga.bozza).not.toHaveProperty("lotto_trovato");
  });

  it("il cliente non vede la bozza: vede il testo solo quando lo staff rende pronta l'analisi", async () => {
    await db.exec("insert into analisi_perizie (cliente_id, id_annuncio) values (1, 101)");
    await bozzeAnalisi(ctx(), { scrivi: async () => esito(BUONA) });
    let viste: any[] = [];
    await db.transaction(async (tx) => {
      await tx.exec(comeUtente("authenticated", CLIENTE));
      viste = (await tx.query("select * from mie_analisi")).rows;
      await tx.rollback();
    });
    expect(viste).toHaveLength(1);
    expect(viste[0]).not.toHaveProperty("bozza");
    expect(viste[0]).toMatchObject({ stato: "richiesta", occupazione: null, stima: null });
  });

  it("due clienti, stessa asta: una sola lettura, la seconda bozza è riusata (anche la notte dopo)", async () => {
    await db.exec("insert into analisi_perizie (cliente_id, id_annuncio) values (1, 101), (2, 101)");
    let chiamate = 0;
    const scrivi = async () => { chiamate++; return esito(BUONA); };
    expect(await bozzeAnalisi(ctx(), { scrivi })).toMatchObject({ scritte: 1, riusate: 1 });
    expect(chiamate).toBe(1);
    expect((await bozze()).every((r) => r.bozza.stima === BUONA.stima)).toBe(true);
    expect(await bozzeAnalisi(ctx(), { scrivi })).toMatchObject({ scritte: 0, riusate: 0 }); // niente da rifare
    expect(chiamate).toBe(1);
  });

  it("senza perizia, o se la lettura non riesce, lascia il motivo e riprova al massimo tre notti", async () => {
    await db.exec("insert into analisi_perizie (cliente_id, id_annuncio) values (1, 102), (2, 101)");
    const scrivi = async () => esito({ ...BUONA, lotto_trovato: false });
    for (let notte = 1; notte <= 4; notte++) await bozzeAnalisi(ctx(), { scrivi });
    const righe = await bozze();
    expect(righe[0].bozza).toMatchObject({ errore: "Nessuna perizia tra i documenti archiviati di questa asta.", tentativi: 3 });
    expect(righe[1].bozza.errore).toMatch(/più lotti/);
    expect(righe[1].bozza.tentativi).toBe(3);
    expect(righe.every((r) => r.stato === "richiesta")).toBe(true);
  });

  it("una risposta interrotta o un errore non fermano le altre analisi", async () => {
    await db.exec("insert into aste (id_annuncio, categoria, stato) values (103, 'residenziale', 'in_corso') on conflict do nothing");
    await db.exec(`insert into allegati (id_allegato, id_annuncio, tipo, nome_file, link_pvp, drive_file_id) values (3, 103, 'PERIZ', 'p.pdf', 'https://example.test/3', 'drive-3') on conflict do nothing`);
    await db.exec("insert into analisi_perizie (cliente_id, id_annuncio, richiesta_il) values (1, 103, now() - interval '2 hours'), (1, 101, now())");
    let n = 0;
    const stat = await bozzeAnalisi(ctx(), { scrivi: async () => { if (++n === 1) throw new Error("rete caduta"); return esito(BUONA); } });
    expect(stat).toMatchObject({ scritte: 1, non_riuscite: 1 });
    const righe = await bozze();
    expect(righe[0].bozza).toMatchObject({ errore: "rete caduta", tentativi: 1 });
    expect(righe[1].bozza.stima).toBe(BUONA.stima);

    await db.exec("update analisi_perizie set bozza = null");
    expect(await bozzeAnalisi(ctx(), { scrivi: async () => esito(null, "max_tokens") })).toMatchObject({ scritte: 0, non_riuscite: 2 });
    expect((await bozze())[0].bozza.errore).toMatch(/max_tokens/);
  });

  it("non tocca le analisi che lo staff ha già iniziato, reso pronte o chiuso", async () => {
    await db.exec(`insert into analisi_perizie (cliente_id, id_annuncio, stato, occupazione) values (1, 101, 'in_revisione', 'scritto a mano'), (2, 101, 'pronta', 'pronto')`);
    let chiamate = 0;
    expect(await bozzeAnalisi(ctx(), { scrivi: async () => { chiamate++; return esito(BUONA); } })).toMatchObject({ scritte: 0 });
    expect(chiamate).toBe(0);
    expect((await bozze()).every((r) => r.bozza === null)).toBe(true);
  });

  it("se l'area clienti non è ancora sul database (0007 non applicata) la fase non fa nulla", async () => {
    const senza = new PGlite();
    await senza.exec("create role anon; create role authenticated;");
    await senza.exec(readFileSync("supabase/migrations/0001_schema.sql", "utf8"));
    const r = new Repo(async (sql: string, params?: unknown[]) => (await senza.query<any>(sql, params as any[])).rows);
    expect(await bozzeAnalisi({ repo: r, archivio, scadenza: Date.now() + 60_000 }, { scrivi: async () => esito(BUONA) })).toBeNull();
    await senza.close();
  });

  it("la vista dello staff porta la scheda già letta e i prezzi dell'annuncio", async () => {
    await db.exec(`insert into caratteristiche (id_annuncio, esito, dati) values (101, 'ok', '{"abusi": true, "valore_stima_euro": 500000}') on conflict (id_annuncio) do nothing`);
    await db.exec("insert into analisi_perizie (cliente_id, id_annuncio) values (1, 101)");
    const [v] = (await db.query<any>("select * from gestione_analisi")).rows;
    expect(v.scheda_perizia).toMatchObject({ abusi: true, valore_stima_euro: 500000 });
    expect(Number(v.prezzo_base)).toBe(105468.75);
    expect(bozzaPer(v).origine).toBe("scheda");
  });
});
