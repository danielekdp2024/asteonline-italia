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
import { preparaFoto, sceltaGalleria, type FotoAsta } from "../src/sito/foto.js";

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

  it("per un'asta nuova si preparano solo le copie corrette delle approvate, nell'ordine del PVP", () => {
    const s = sceltaGalleria(foto, escluse, 8);
    expect(s.daPreparare).toEqual(["corretta-1", "corretta-3"]);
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
    const { daPreparare } = sceltaGalleria(foto, escluse, 8);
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
    expect(src).toContain("sceltaGalleria(r.foto, FOTO_ESCLUSE, FOTO_PER_ASTA)");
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
