/**
 * Regole foto di Daniele (28/12/2026): online va solo la copia corretta delle foto «approvate».
 * Prova sull'esportazione vera: la scelta della galleria di esporta.ts (sceltaGalleria) e la preparazione dei file
 * (preparaFoto, sharp, webp) su immagini vere, con un archivio finto che registra quali file vengono letti.
 */
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { fotoDichiarate } from "../src/sito/dati.js";
import { decisione, type Esito } from "../src/foto/correzione.js";
import { controlloFinito, fotoDaDichiarare, fotoNecessarie, fotoPerCategoria, preparaFoto, sceltaGalleria, type FotoAsta } from "../src/sito/foto.js";

const colore = (r: number, g: number, b: number) =>
  sharp({ create: { width: 64, height: 48, channels: 3, background: { r, g, b } } }).jpeg().toBuffer();

describe("esportazione: solo foto approvate", () => {
  const foto: FotoAsta[] = [
    { drive_file_id: "orig-approvata-1", stato: "approvata", drive_file_id_corretta: "corretta-1" },
    { drive_file_id: "orig-da-guardare", stato: "da_guardare", drive_file_id_corretta: "corretta-2" },
    { drive_file_id: "orig-da-controllare", stato: "da_controllare", drive_file_id_corretta: null },
    { drive_file_id: "orig-google-esclusa", stato: "approvata", drive_file_id_corretta: "corretta-g" },
    { drive_file_id: "orig-esclusa", stato: "esclusa", drive_file_id_corretta: null },
    { drive_file_id: "orig-approvata-senza-copia", stato: "approvata", drive_file_id_corretta: null },
    { drive_file_id: "orig-approvata-2", stato: "approvata", drive_file_id_corretta: "corretta-3" },
  ];
  const escluse = new Set(["orig-google-esclusa"]);

  // la stessa asta a controllo finito: la foto ancora da controllare ha avuto il suo esito
  const finita = foto.map((f) => (f.stato === "da_controllare" ? { ...f, stato: "da_guardare" as const } : f));

  it("per un'asta nuova si preparano solo le copie corrette delle approvate, nell'ordine del PVP", () => {
    expect(sceltaGalleria(finita, escluse, 8).daPreparare).toEqual(["corretta-1", "corretta-3"]);
    // con una foto ancora da controllare nessuna (29/12, A1: niente gallerie a metà)
    expect(sceltaGalleria(foto, escluse, 8).daPreparare).toEqual([]);
  });

  it("asta già online: galleria identica, numero di foto compreso, anche con escluse e foto «esclusa» (Daniele, 29/12)", () => {
    const s = sceltaGalleria(foto, escluse, 8);
    expect(s.tutte).toEqual(foto.map((f) => f.drive_file_id));
    // come main: per un'asta online contano gli originali PVP, senza esclusioni né stati
    const main = foto.map((f) => f.drive_file_id).slice(0, 8);
    for (const contate of [null, 7, 3]) {
      const n = (k: number) => fotoDichiarate(k, { online: true, manifestNoto: true, contate });
      expect(n(s.tutte.length)).toBe(n(main.length));
    }
    // sole immagini Google o tutte «esclusa»: la galleria online non scende a 0
    expect(sceltaGalleria([{ drive_file_id: "orig-google-esclusa", stato: "esclusa" }], escluse, 8).tutte).toEqual(["orig-google-esclusa"]);
    // e oltre l'ottava foto si taglia come prima
    const dieci = Array.from({ length: 10 }, (_, i) => ({ drive_file_id: `f${i}`, stato: "esclusa" as const }));
    expect(sceltaGalleria(dieci, new Set(), 8).tutte).toEqual(dieci.slice(0, 8).map((f) => f.drive_file_id));
  });

  it("senza stato (migrazione non applicata) non si prepara nessuna foto", () => {
    const s = sceltaGalleria([{ drive_file_id: "x", stato: "da_controllare", drive_file_id_corretta: null }], new Set(), 8);
    expect(s.daPreparare).toEqual([]);
    expect(sceltaGalleria(null, new Set(), 8).daPreparare).toEqual([]);
  });

  it("i file preparati sono le copie corrette, mai gli originali né le foto non approvate", async () => {
    const archivio: Record<string, Buffer> = {
      "orig-approvata-1": await colore(255, 0, 0), "corretta-1": await colore(0, 255, 0),
      "orig-approvata-2": await colore(255, 0, 0), "corretta-3": await colore(0, 0, 255),
      "orig-da-guardare": await colore(255, 0, 0), "corretta-2": await colore(255, 0, 0),
      "orig-da-controllare": await colore(255, 0, 0), "orig-google-esclusa": await colore(255, 0, 0), "corretta-g": await colore(255, 0, 0),
    };
    const letti: string[] = [];
    const dir = join(mkdtempSync(join(tmpdir(), "esporta-")), "foto", "123");
    const { daPreparare } = sceltaGalleria(finita, escluse, 8);
    const f = await preparaFoto(async (id) => { letti.push(id); return archivio[id]; }, dir, daPreparare);
    expect(f).toEqual({ nuove: 2, totale: 2 });
    expect(letti).toEqual(["corretta-1", "corretta-3"]);
    expect(readdirSync(dir).sort()).toEqual(["1-p.webp", "1.webp", "2.webp"]);
    // 1.webp è la copia corretta (verde), non l'originale (rosso)
    const { data } = await sharp(join(dir, "1.webp")).raw().toBuffer({ resolveWithObject: true });
    expect(data[1]).toBeGreaterThan(200);
    expect(data[0]).toBeLessThan(60);
  });

  it("esporta.ts usa davvero la scelta: legge stato e copia corretta e non pubblica gli originali", () => {
    const src = readFileSync("src/sito/esporta.ts", "utf8");
    expect(src).toContain("sceltaGalleria(r.foto, FOTO_ESCLUSE, FOTO_PER_ASTA, r.categoria)");
    expect(src).toContain("online ? scelta.tutte : scelta.daPreparare");
    // «online» si decide prima della scelta dei file, e per le aste online nessuna foto si prepara
    expect(src.indexOf("const online = fotoOnline.has(id)")).toBeLessThan(src.indexOf("online ? scelta.tutte"));
    expect(src).toContain("if (archivio && foto.length && !online)");
    expect(src).toContain("drive_file_id_corretta");
    expect(src).not.toMatch(/preparaFoto\([^)]*r\.foto/);
  });
});

describe("pagine di perizia ritagliate", () => {
  it("una pagina approvata entra con le copie corrette dei ritagli, al suo posto", () => {
    const s = sceltaGalleria([
      { drive_file_id: "a", stato: "approvata", drive_file_id_corretta: "a2" },
      { drive_file_id: "pagina", stato: "approvata", drive_file_id_corretta: null, ritagli_corretti: ["r1", "r2"] },
      { drive_file_id: "pagina-da-guardare", stato: "da_guardare", ritagli_corretti: ["x1"] },
      { drive_file_id: "b", stato: "approvata", drive_file_id_corretta: "b2" },
    ], new Set(), 8);
    expect(s.daPreparare).toEqual(["a2", "r1", "r2", "b2"]);
    expect(sceltaGalleria([{ drive_file_id: "p", stato: "approvata", ritagli_corretti: ["1", "2", "3"] }], new Set(), 2).daPreparare).toEqual(["1", "2"]);
  });
});

describe("gallerie a metà (Daniele, 29/12/2026, correzione A1)", () => {
  // asta nuova con 5 foto: il lotto si ferma dopo la terza (tetto di spesa, orario) o per un errore dell'API
  const id = (n: number) => `4700001/0${n}`;
  const esiti: Esito[] = [1, 2, 3].map((n) => ({ id: id(n), stato: "approvata", dopo: `dopo/${n}.jpg` }));
  const stati = (decisi: Map<string, string>): FotoAsta[] =>
    [1, 2, 3, 4, 5].map((n) => {
      const st = (decisi.get(id(n)) ?? "da_controllare") as FotoAsta["stato"];
      return { drive_file_id: `orig-${n}`, stato: st, drive_file_id_corretta: st === "approvata" ? `corr-${n}` : null };
    });
  const dopoLotto = (lotto: Esito[]) => {
    const perId = new Map(lotto.map((e) => [e.id, e]));
    return new Map(lotto.map((e) => [e.id, decisione(e, perId).stato]));
  };

  it("lotto interrotto a metà asta: l'asta non si pubblica e resta nella coda della fase A", () => {
    const meta = stati(dopoLotto(esiti));
    expect(controlloFinito(meta)).toBe(false);
    const s = sceltaGalleria(meta, new Set(), 8);
    expect(s.daPreparare).toEqual([]);
    // nessun file preparato: la scheda dichiara 0 foto, l'indice dice foto 0 e la coda di A la riprende domani
    expect(fotoDaDichiarare(s, { online: false, manifestNoto: true, contate: null, preparate: null })).toBe(0);
  });

  it("errore dell'API sull'ultima foto: la foto torna da controllare e l'asta aspetta", () => {
    const tutte: Esito[] = [...esiti, { id: id(4), stato: "approvata" }, { id: id(5), stato: "approvata", errore_api: true }];
    const s = sceltaGalleria(stati(dopoLotto(tutte)), new Set(), 8);
    expect(s.finito).toBe(false);
    expect(s.daPreparare).toEqual([]);
  });

  it("finito il lotto dopo, la galleria esce intera", () => {
    const tutte: Esito[] = [...esiti, { id: id(4), stato: "esclusa" }, { id: id(5), stato: "da_guardare" }];
    const s = sceltaGalleria(stati(dopoLotto(tutte)), new Set(), 8);
    expect(s.finito).toBe(true);
    expect(s.daPreparare).toEqual(["corr-1", "corr-2", "corr-3"]);
  });

  it("contano solo le foto che servono (al massimo 12); «corretta» non è un esito", () => {
    const quindici: FotoAsta[] = Array.from({ length: 15 }, (_, i) => ({
      drive_file_id: `f${i}`, stato: i < 12 ? "approvata" : "da_controllare", drive_file_id_corretta: `c${i}`,
    }));
    expect(controlloFinito(quindici)).toBe(true);
    expect(controlloFinito([{ drive_file_id: "x", stato: "corretta" }])).toBe(false);
    expect(controlloFinito([{ drive_file_id: "x" }])).toBe(false);
    expect(controlloFinito([])).toBe(false);
  });

  it("riserva (Daniele, 29/12 sera): con le prime 8 approvate le 4 di riserva non servono; una esclusa ne chiama una", () => {
    const f = (stati: (FotoAsta["stato"])[]): FotoAsta[] => stati.map((st, i) => ({ drive_file_id: `o${i}`, stato: st, drive_file_id_corretta: st === "approvata" ? `c${i}` : null }));
    const otto = f([...Array(8).fill("approvata"), ...Array(4).fill("da_controllare")]);
    expect(fotoNecessarie(otto)).toEqual([...Array(8).fill(true), ...Array(4).fill(false)]);
    expect(controlloFinito(otto)).toBe(true);
    expect(sceltaGalleria(otto, new Set(), 8).daPreparare).toHaveLength(8);
    const conEsclusa = f(["esclusa", ...Array(7).fill("approvata"), "da_controllare", "da_controllare"]);
    expect(controlloFinito(conEsclusa)).toBe(false); // la nona prende il posto della prima: va controllata
    conEsclusa[8].stato = "approvata"; conEsclusa[8].drive_file_id_corretta = "c8";
    expect(controlloFinito(conEsclusa)).toBe(true);
    expect(sceltaGalleria(conEsclusa, new Set(), 8).daPreparare).toHaveLength(8);
    const tutteScartate = f(Array(14).fill("da_guardare"));
    expect(fotoNecessarie(tutteScartate).filter(Boolean)).toHaveLength(12); // mai oltre 8 + 4
  });

  it("terreni e box: 3 foto con 1 di riserva, galleria nuova di 3 al massimo; le gallerie online non cambiano", () => {
    expect(fotoPerCategoria("terreni")).toEqual({ obiettivo: 3, riserva: 1 });
    expect(fotoPerCategoria("box")).toEqual({ obiettivo: 3, riserva: 1 });
    expect(fotoPerCategoria("residenziale")).toEqual({ obiettivo: 8, riserva: 4 });
    const sei: FotoAsta[] = Array.from({ length: 6 }, (_, i) => ({ drive_file_id: `t${i}`, stato: i < 3 ? "approvata" : "da_controllare", drive_file_id_corretta: i < 3 ? `ct${i}` : null }));
    const s = sceltaGalleria(sei, new Set(), 8, "terreni");
    expect(s.finito).toBe(true);
    expect(s.daPreparare).toEqual(["ct0", "ct1", "ct2"]);
    expect(s.tutte).toHaveLength(6); // asta già online: le stesse foto di prima
    expect(sceltaGalleria(sei, new Set(), 8, "residenziale").finito).toBe(false);
  });

  it("il ripasso (B) non svuota una galleria online a controllo non finito, e la lista lo esclude già", () => {
    const src = readFileSync("src/sito/esporta.ts", "utf8");
    expect(src).toMatch(/let rifare = rifai\.has\(id\)[^;]*&& scelta\.finito;/);
    const lista = readFileSync("src/sito/gallerie-da-rifare.ts", "utf8");
    expect(lista).toContain("p.stato not in ('approvata', 'da_guardare', 'esclusa')");
  });
});

describe("numero di foto con i ritagli (Daniele, 29/12/2026, correzione A2)", () => {
  // una pagina di perizia approvata da cui escono 3 ritagli, più una foto approvata: 4 file sul server
  const asta: FotoAsta[] = [
    { drive_file_id: "pagina", stato: "approvata", ritagli_corretti: ["r1", "r2", "r3"] },
    { drive_file_id: "foto", stato: "approvata", drive_file_id_corretta: "foto-c" },
  ];

  it("due esportazioni di seguito dichiarano lo stesso numero, quello vero sul server", async () => {
    const s = sceltaGalleria(asta, new Set(), 8);
    // prima notte: asta nuova, si preparano 4 file
    const dir = join(mkdtempSync(join(tmpdir(), "ritagli-")), "foto", "4700002");
    const img = await colore(0, 200, 0);
    const f = await preparaFoto(async () => img, dir, s.daPreparare);
    const primo = fotoDaDichiarare(s, { online: false, manifestNoto: true, contate: null, preparate: f.totale });
    expect(primo).toBe(4);
    // il caricamento scrive in manifest.fotoN le foto in fila trovate nella cartella
    const contate = readdirSync(dir).filter((n) => /^[1-9]\d*\.webp$/.test(n)).length;
    expect(contate).toBe(4);
    // notte dopo: l'asta è online, gli originali sono 2 ma le foto sul server sono 4
    const secondo = fotoDaDichiarare(s, { online: true, manifestNoto: true, contate, preparate: null });
    expect(secondo).toBe(primo);
    // e la terza come la seconda
    expect(fotoDaDichiarare(sceltaGalleria(asta, new Set(), 8), { online: true, manifestNoto: true, contate, preparate: null })).toBe(4);
  });

  it("le gallerie già online oggi (nessuna copia approvata) dichiarano lo stesso numero di main", () => {
    const vecchia: FotoAsta[] = Array.from({ length: 6 }, (_, i) => ({ drive_file_id: `o${i}`, stato: "da_controllare" }));
    const s = sceltaGalleria(vecchia, new Set([`o1`]), 8);
    for (const contate of [null, 2, 5, 6, 9]) {
      const main = fotoDichiarate(6, { online: true, manifestNoto: true, contate });
      expect(fotoDaDichiarare(s, { online: true, manifestNoto: true, contate, preparate: null })).toBe(main);
    }
  });

  it("esporta.ts usa fotoDaDichiarare per l'indice e la scheda", () => {
    const src = readFileSync("src/sito/esporta.ts", "utf8");
    expect(src).toContain("let nFoto = fotoDaDichiarare(scelta, {");
  });
});
