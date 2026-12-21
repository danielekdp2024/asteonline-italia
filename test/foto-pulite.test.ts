/**
 * Foto e planimetrie dei portali SOLO nelle versioni pulite (Daniele, 21/12/2026): ordine PVP → astalegale → Fallco,
 * mai Aste Giudiziarie, mai le scartate, planimetrie solo nella Scheda Analisi, nessuna citazione dei portali.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { leggiRegistro } from "../src/pulite-carica.js";
import { adattaManifest, leggiManifest } from "../src/sito/pubblica.js";
import { costruisciElenco, firma, fonteOnline, fotoVolute, leggiElenco, pubblicabile, type RigaRegistro } from "../src/sito/pulite.js";

const riga = (portale: string, file: string, esito = "pulita", tipo = "foto", asta = 100): RigaRegistro => ({
  portale,
  tipo,
  originale: `${portale}/RM/${asta}/${file}`,
  sha256: "x",
  esito,
  dettaglio: "",
  testo: "ok",
  pulito: esito === "scartata" ? "" : `${portale}/RM/${asta}/${file.replace(/\.\w+$/, tipo === "planimetria" ? ".pdf" : ".jpg")}`,
});
const id = (p: string) => "id_" + p.replace(/[^\w]/g, "_");

describe("elenco delle versioni pulite", () => {
  it("astalegale prima di Fallco, una sola fonte per asta, in ordine di nome", () => {
    const e = costruisciElenco(
      [riga("fallcoaste.it", "FOTO--2.png"), riga("astalegale.net", "foto-10.jpg"), riga("astalegale.net", "foto-2.jpg")],
      id,
    );
    expect(e.aste["100"].foto).toEqual([id("astalegale.net/RM/100/foto-2.jpg"), id("astalegale.net/RM/100/foto-10.jpg")]);
  });
  it("Fallco solo se astalegale non ha foto pubblicabili; le scartate restano fuori", () => {
    const e = costruisciElenco(
      [riga("astalegale.net", "foto-1.jpg", "scartata"), riga("fallcoaste.it", "FOTO--1.jpg"), riga("fallcoaste.it", "FOTO--2.jpg", "scartata"),
        riga("fallcoaste.it", "FOTO--4.jpg")],
      id,
    );
    expect(e.aste["100"].foto).toEqual([id("fallcoaste.it/RM/100/FOTO--1.jpg"), id("fallcoaste.it/RM/100/FOTO--4.jpg")]);
  });
  it("Fallco «senza watermark» (invariata): intera, solo se il controllo delle scritte è ok", () => {
    expect(pubblicabile(riga("fallcoaste.it", "FOTO--3.jpg", "invariata"))).toBe(true);
    expect(pubblicabile({ ...riga("fallcoaste.it", "FOTO--3.jpg", "invariata"), testo: "" })).toBe(false);
    expect(pubblicabile(riga("astalegale.net", "foto-1-piccola.jpg", "invariata"))).toBe(true);
  });
  it("foto senza il controllo delle scritte superato: fuori", () => {
    expect(pubblicabile({ ...riga("fallcoaste.it", "FOTO--1.jpg"), testo: "" })).toBe(false);
    expect(pubblicabile({ ...riga("astalegale.net", "foto-1.jpg"), testo: undefined })).toBe(false);
    expect(pubblicabile({ ...riga("astalegale.net", "planimetria-1.pdf", "pulita", "planimetria"), testo: "" })).toBe(true);
  });
  it("Aste Giudiziarie mai, nemmeno se pulita", () => {
    const r = riga("astegiudiziarie.it", "f1.jpg");
    expect(pubblicabile(r)).toBe(false);
    expect(costruisciElenco([r], id).aste).toEqual({});
  });
  it("planimetrie: solo il numero, mai tra le foto; un file non ancora caricato resta fuori", () => {
    const e = costruisciElenco(
      [riga("astalegale.net", "planimetria-1.pdf", "pulita", "planimetria"), riga("astalegale.net", "planimetria-2.pdf", "pulita", "planimetria"),
        riga("astalegale.net", "foto-1.jpg"), riga("astalegale.net", "foto-2.jpg")],
      (p) => (p.endsWith("foto-2.jpg") ? undefined : id(p)),
    );
    expect(e.aste["100"]).toEqual({ foto: [id("astalegale.net/RM/100/foto-1.jpg")], planimetrie: 2 });
    expect(JSON.stringify(e)).not.toMatch(/planimetria/);
  });
  it("l'elenco letto da Drive si controlla prima di usarlo", () => {
    expect(() => leggiElenco('{"versione":1,"aste":{"12":{"foto":["a b"],"planimetrie":0}}}')).toThrow();
    expect(() => leggiElenco('{"versione":1,"aste":{"x":{"foto":[],"planimetrie":0}}}')).toThrow();
    expect(leggiElenco('{"versione":1,"generato":"t","aste":{"12":{"foto":["abc-1_Z"],"planimetrie":1}}}').aste["12"].planimetrie).toBe(1);
  });
  it("registro della pulizia letto dal TSV", () => {
    const r = leggiRegistro("portale\ttipo\toriginale\tsha256\tesito\tdettaglio\tpulito\nfallcoaste.it\tfoto\tfallcoaste.it/RM/1/a.png\ts\tpulita\td\tfallcoaste.it/RM/1/a.jpg\n");
    expect(r[0]).toMatchObject({ portale: "fallcoaste.it", esito: "pulita", pulito: "fallcoaste.it/RM/1/a.jpg" });
    const crlf = leggiRegistro("portale\ttipo\toriginale\tsha256\tesito\tdettaglio\tpulito\ttesto\r\nfallcoaste.it\tfoto\tfallcoaste.it/RM/1/a.png\ts\tpulita\td\tfallcoaste.it/RM/1/a.jpg\tok\r\n");
    expect(crlf[0].testo).toBe("ok");
    expect(pubblicabile(crlf[0])).toBe(true);
  });
});

describe("quali foto vanno online", () => {
  it("PVP prima di tutto; senza PVP le pulite; altrimenti niente", () => {
    expect(fotoVolute(["p1"], { foto: ["c1"], planimetrie: 0 })).toEqual({ foto: ["p1"], fonte: "pvp" });
    expect(fotoVolute([], { foto: ["c1", "c2"], planimetrie: 0 })).toEqual({ foto: ["c1", "c2"], fonte: firma(["c1", "c2"]) });
    expect(fotoVolute([], null)).toEqual({ foto: [], fonte: null });
  });
  it("le foto caricate prima: «pvp», oppure «esterne» (Fallco col watermark) da sostituire o togliere", () => {
    expect(fonteOnline(undefined, 5, false)).toBe("pvp");
    expect(fonteOnline(undefined, 5, true)).toBe("esterne");
    expect(fonteOnline({ 5: "p:abc" }, 5, true)).toBe("p:abc");
  });
  it("il manifest conserva la fonte delle foto", () => {
    const m = leggiManifest('{"file":{},"foto":[5],"fotoFonte":{"5":"p:abc"}}');
    expect(adattaManifest(m, "x").fotoFonte).toEqual({ 5: "p:abc" });
    expect(() => leggiManifest('{"file":{},"foto":[],"fotoFonte":[]}')).toThrow();
  });
});

describe("esportazione e pagine pubbliche", () => {
  const esporta = readFileSync("src/sito/esporta.ts", "utf8");
  it("spento (FOTO_PULITE diverso da 1) il sito resta solo PVP e non sostituisce nulla", () => {
    expect(esporta).toMatch(/if \(process\.env\.FOTO_PULITE !== "1"\) return null;/);
    expect(esporta).toMatch(/const online = pulite \? .* : fotoOnline\.has\(id\) && !r\.foto_esterne;/);
    expect(esporta).toMatch(/togli: process\.env\.FOTO_TOGLI_ESTERNE === "1" \? daTogliere : \[\]/);
  });
  it("planimetrie nel sito: solo 0 o 1, nessun file né link", () => {
    expect(esporta).toMatch(/plan: pulite\?\.aste\[String\(id\)\]\?\.planimetrie \? 1 : 0,/);
    expect(esporta).not.toMatch(/planimetria-|\.pdf/);
  });
  it("nessuna citazione dei portali nelle pagine e negli script del sito", () => {
    for (const f of readdirSync("sito").filter((x) => /\.(html|js)$/.test(x))) {
      expect(readFileSync(join("sito", f), "utf8"), f).not.toMatch(/astalegale|fallco|astegiudiziarie/i);
    }
  });
  it("la scheda mostra solo la voce «Planimetria: Disponibile nella Scheda Analisi»", () => {
    const app = readFileSync("sito/app.js", "utf8");
    expect(app).toMatch(/a\.plan \? \['Planimetria', 'Disponibile nella Scheda Analisi'\] : null/);
  });
});

// La pulizia vera (Python): un watermark Fallco finto, con la trasparenza del modello, deve sparire. Solo sul Mac mini.
const PY = join(homedir(), "Library/Application Support/AstePulizia/venv/bin/python");
describe.skipIf(!existsSync(PY))("pulizia delle foto (Python, Mac mini)", () => {
  it("logo e scritte Fallco: tolti; foto senza watermark: invariata; foto astalegale: tagliata sopra la scritta", () => {
    const r = spawnSync(PY, ["pulizia/prova_metodi.py"], { encoding: "utf8" });
    expect(r.stderr).toBe("");
    expect(r.stdout.trim()).toBe("ok");
  }, 60_000); // OCR di Vision: qualche secondo, di più se il Mac è occupato
});
