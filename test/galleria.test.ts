import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fotoDichiarate, limiteFoto } from "../src/sito/dati.js";
import { rigaRapporto } from "../src/sito/pubblica.js";

// la funzione galleria() di sito/app.js, presa tra i segnaposto <galleria> … </galleria>
const app = readFileSync("sito/app.js", "utf8");
const pezzo = app.slice(app.indexOf("// <galleria>"), app.indexOf("// </galleria>"));
const galleria = new Function(`${pezzo}; return galleria;`)() as (a: { id: number; foto: unknown }, casa: string) => string;

describe("galleria della scheda", () => {
  it("con 0 foto online: nessuna immagine e nessun link «Altre foto»", () => {
    for (const foto of [0, null, undefined]) {
      const html = galleria({ id: 123, foto }, "<svg/>");
      expect(html).not.toContain("Altre foto");
      expect(html).not.toContain("dati/foto/");
      expect(html).toContain("Foto non disponibili");
    }
  });
  it("con 4 foto: quattro immagini e nessun «Altre foto»; con 7: link «Altre foto (3)»", () => {
    const quattro = galleria({ id: 5, foto: 4 }, "");
    expect(quattro.match(/<img /g)).toHaveLength(4);
    expect(quattro).not.toContain("Altre foto");
    expect(galleria({ id: 5, foto: 7 }, "")).toContain('href="dati/foto/5/5.webp" data-foto="5">Altre foto (3)</a>');
  });
});

describe("foto per notte e foto dichiarate", () => {
  it("limite: 500 dalla variabile, nessun limite se vuota o non valida", () => {
    expect(limiteFoto("500")).toBe(500);
    for (const v of [undefined, "", "0", "-3", "abc", "2.5"]) expect(limiteFoto(v)).toBe(Infinity);
  });
  it("foto dichiarate: 0 se non sono online né pronte, tutte altrimenti", () => {
    expect(fotoDichiarate(6, { online: false, pronte: false, manifestNoto: true })).toBe(0);
    expect(fotoDichiarate(6, { online: true, pronte: false, manifestNoto: true })).toBe(6);
    expect(fotoDichiarate(6, { online: false, pronte: true, manifestNoto: true })).toBe(6);
    expect(fotoDichiarate(6, { online: false, pronte: false, manifestNoto: false })).toBe(6); // esportazione locale
    expect(fotoDichiarate(0, { online: true, pronte: true, manifestNoto: true })).toBe(0);
  });
  it("riga di rapporto del giro", () => {
    const inizio = Date.UTC(2026, 11, 13, 2, 0);
    const riga = rigaRapporto({ inizio, asteFoto: 500, file: 2300, fileFoto: 2050, tolti: 12, erroriFtp: 1 }, "completato", inizio + 42 * 60_000);
    expect(riga).toBe("📊 Rapporto giro (completato): aste con foto caricate 500, file caricati 2300 (foto 2050), file tolti 12, errori FTP 1, durata 42 min");
  });
});
