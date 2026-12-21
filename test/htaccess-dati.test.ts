/**
 * dati/.htaccess su Aruba (Daniele, 21/12/2026): il lavoro a mano carica il modello solo se sul server non c'è niente,
 * non tocca mai un file diverso dal modello e, se dopo il caricamento schede o foto non rispondono, lo toglie.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AZIONI, campioni, decidi, dominio, esito, MODELLO } from "../scripts/htaccess-dati.js";
import { FILE_SITO } from "../src/sito/pubblica.js";

const modello = readFileSync(MODELLO, "utf8");

describe("dati/.htaccess: che cosa fare", () => {
  it("«controlla» non fa mai niente", () => {
    for (const sulServer of [null, modello, "altro"]) expect(decidi("controlla", sulServer, modello)).toBe("niente");
  });
  it("«carica» carica solo se sul server non c'è; se c'è già il modello non fa niente", () => {
    expect(decidi("carica", null, modello)).toBe("carica");
    expect(decidi("carica", modello, modello)).toBe("niente");
  });
  it("«togli» cancella solo il nostro modello", () => {
    expect(decidi("togli", modello, modello)).toBe("togli");
    expect(decidi("togli", null, modello)).toBe("niente");
  });
  it("un file diverso dal modello non si sovrascrive e non si cancella", () => {
    expect(decidi("carica", "Options -Indexes\n", modello)).toBe("ferma");
    expect(decidi("togli", "Options -Indexes\n", modello)).toBe("ferma");
  });
});

describe("dati/.htaccess: controlli dal web", () => {
  const aperti = ["dati/indice.json", "dati/aste/1.json", "dati/foto/1/a.webp"];
  const chiusi = ["dati/manifest.json"];
  it("tutto a posto: manifest chiuso, il resto risponde", () => {
    const stati = { "dati/indice.json": 200, "dati/aste/1.json": 200, "dati/foto/1/a.webp": 200, "dati/manifest.json": 403 };
    expect(esito(stati, aperti, chiusi)).toEqual({ problemi: [], grave: false });
  });
  it("una scheda che non risponde è grave (il file va tolto)", () => {
    const stati = { "dati/indice.json": 200, "dati/aste/1.json": 500, "dati/foto/1/a.webp": 200, "dati/manifest.json": 500 };
    const e = esito(stati, aperti, chiusi);
    expect(e.grave).toBe(true);
    expect(e.problemi).toEqual(["dati/aste/1.json risponde 500 invece di 200"]);
  });
  it("il manifest ancora raggiungibile è un problema, ma non grave", () => {
    const stati = { "dati/indice.json": 200, "dati/aste/1.json": 200, "dati/foto/1/a.webp": 200, "dati/manifest.json": 200 };
    expect(esito(stati, aperti, chiusi)).toEqual({ problemi: ["dati/manifest.json risponde ancora 200: non è protetto"], grave: false });
  });
  it("i campioni sono una scheda e una foto del manifest", () => {
    expect(campioni({ "index.html": "x", "dati/indice.json": "x", "dati/aste/9.json": "x", "dati/aste/10.json": "x", "dati/foto/9/b.webp": "x" })).toEqual([
      "dati/aste/10.json",
      "dati/foto/9/b.webp",
    ]);
    expect(campioni({ "index.html": "x" })).toEqual([]);
  });
  it("il dominio viene dalla cartella del sito; una cartella qualsiasi è rifiutata", () => {
    expect(dominio("/www.asteonlineitalia.it")).toBe("www.asteonlineitalia.it");
    expect(dominio("/www.asteonlineitalia.it/")).toBe("www.asteonlineitalia.it");
    expect(() => dominio("/")).toThrow();
    expect(() => dominio("/prova")).toThrow();
  });
});

describe("dati/.htaccess: modello e lavoro a mano", () => {
  it("il modello chiude solo i manifest e il giro non lo carica", () => {
    expect(modello).toMatch(/<FilesMatch "\^manifest\.\*\\\.json\$">/);
    expect(modello).toMatch(/Require all denied/);
    expect(modello.match(/<FilesMatch/g)).toHaveLength(1);
    expect(FILE_SITO).not.toContain("htaccess-dati.txt");
    expect(FILE_SITO).not.toContain(".htaccess");
  });
  it("il lavoro parte solo a mano, di default guarda soltanto e non gira insieme al giro", () => {
    const y = readFileSync(".github/workflows/htaccess-dati.yml", "utf8");
    expect(y).toMatch(/^on:\n  workflow_dispatch:\n/m);
    expect(y).not.toMatch(/schedule:|push:|pull_request/);
    expect(y).toMatch(/options: \[controlla, carica, togli\]\n        default: controlla/);
    expect(AZIONI).toEqual(["controlla", "carica", "togli"]);
    expect(y).toMatch(/concurrency:\n  group: raccolta-pvp\n  cancel-in-progress: false/);
    // l'azione arriva al programma come variabile, non incollata nel comando
    expect(y).toContain('run: npx tsx scripts/htaccess-dati.ts "$AZIONE"');
  });
});
