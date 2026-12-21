import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fotoDichiarate, fotoInFila, limiteFoto, limiteFotoValido } from "../src/sito/dati.js";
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
  it("limite: il numero della variabile; vuota o non valida vale 500, mai «nessun limite» (14/12)", () => {
    expect(limiteFoto("500")).toBe(500);
    expect(limiteFoto(" 120 ")).toBe(120);
    for (const v of [undefined, "", "   ", "0", "-3", "abc", "2.5", "500 aste", "NaN", "Infinity"]) expect(limiteFoto(v)).toBe(500);
    // togliere il limite si può, ma solo scrivendolo apposta
    expect(limiteFoto("senza-limite")).toBe(Infinity);
    expect(limiteFotoValido("500")).toBe(true);
    expect(limiteFotoValido("senza-limite")).toBe(true);
    for (const v of [undefined, "", "abc", "0"]) expect(limiteFotoValido(v)).toBe(false);
  });
  it("foto dichiarate: solo quelle che esistono davvero", () => {
    // conteggio certo (caricate col conteggio o verificate sul server): vale quello, mai più del totale
    expect(fotoDichiarate(7, { online: true, manifestNoto: true, contate: 4 })).toBe(4);
    expect(fotoDichiarate(7, { online: true, manifestNoto: true, contate: 0 })).toBe(0);
    expect(fotoDichiarate(3, { online: true, manifestNoto: true, contate: 9 })).toBe(3);
    // preparate in questo giro: quelle riuscite (caso reale: asta 4653604, una foto su tre non convertita)
    expect(fotoDichiarate(3, { online: false, manifestNoto: true, preparate: 2 })).toBe(2);
    expect(fotoDichiarate(7, { online: false, manifestNoto: true, preparate: 0 })).toBe(0);
    // né online né preparate (rinviate al prossimo giro): nessuna foto dichiarata
    expect(fotoDichiarate(6, { online: false, manifestNoto: true })).toBe(0);
    // online da prima del 14/12 e non ancora verificate: il totale, come prima
    expect(fotoDichiarate(6, { online: true, manifestNoto: true })).toBe(6);
    expect(fotoDichiarate(6, { online: true, manifestNoto: true, contate: null, preparate: null })).toBe(6);
    // esportazione locale senza --pubblica: i file locali se ci sono, altrimenti il totale
    expect(fotoDichiarate(6, { online: false, manifestNoto: false })).toBe(6);
    expect(fotoDichiarate(6, { online: false, manifestNoto: false, preparate: 5 })).toBe(5);
    expect(fotoDichiarate(0, { online: true, manifestNoto: true, contate: 3 })).toBe(0);
  });
  it("foto in fila: si conta da 1 finché non c'è un buco; la miniatura non conta", () => {
    expect(fotoInFila(["1.webp", "1-p.webp", "2.webp", "3.webp"])).toBe(3);
    expect(fotoInFila(["1.webp", "1-p.webp", "3.webp", "4.webp"])).toBe(1); // manca la 2: la galleria si ferma alla 1
    expect(fotoInFila(["2.webp", "3.webp"])).toBe(0); // manca la prima
    expect(fotoInFila(["1-p.webp"])).toBe(0);
    expect(fotoInFila([])).toBe(0);
    expect(fotoInFila(["10.webp", "9.webp", "8.webp", "7.webp", "6.webp", "5.webp", "4.webp", "3.webp", "2.webp", "1.webp"])).toBe(10);
    expect(fotoInFila(["1.webp.tmp", "01.webp", "1.jpg"])).toBe(0);
  });
  it("riga di rapporto del giro", () => {
    const inizio = Date.UTC(2026, 11, 13, 2, 0);
    const riga = rigaRapporto({ inizio, asteFoto: 500, file: 2300, fileFoto: 2050, tolti: 12, erroriFtp: 1 }, "completato", inizio + 42 * 60_000);
    expect(riga).toBe("📊 Rapporto giro (completato): aste con foto caricate 500, file caricati 2300 (foto 2050), file tolti 12, errori FTP 1, durata 42 min");
  });
});
