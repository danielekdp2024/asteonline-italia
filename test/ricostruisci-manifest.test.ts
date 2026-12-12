import { describe, expect, it } from "vitest";
import { erroreRiprovabile, MANIFEST_OGNI, ordineCaricamento } from "../src/sito/pubblica";
import { ricostruisci } from "../src/sito/ricostruisci-manifest";

describe("ricostruzione del manifest (12/12)", () => {
  it("impronte dal parziale prima che dallo zip, ignote fuori, foto presenti online, file del sito fuori", () => {
    const parziale = { file: { "dati/aste/1.json": "p1", "index.html": "x" }, foto: [], cartella: "/www.x.it" };
    const zip = { "dati/aste/1.json": "z1", "dati/aste/2.json": "z2" };
    const { manifest, conteggi } = ricostruisci({ schede: ["1.json", "2.json", "3.json"], foto: [7, 5, 7] }, parziale, zip, "/www.x.it");
    expect(manifest.file).toEqual({ "dati/aste/1.json": "p1", "dati/aste/2.json": "z2" });
    expect(manifest.foto).toEqual([5, 7]);
    expect(manifest.cartella).toBe("/www.x.it");
    expect(conteggi).toEqual({ schede: 3, daParziale: 1, daZip: 1, ignote: 1, foto: 2 });
  });
});

describe("caricamento FTP (12/12)", () => {
  it("indice per primo, manifest ogni 200 file", () => {
    expect(ordineCaricamento(["index.html", "dati/aste/1.json", "dati/indice.json", "dati/foto/1/1.webp"]))
      .toEqual(["dati/indice.json", "index.html", "dati/aste/1.json", "dati/foto/1/1.webp"]);
    expect(MANIFEST_OGNI).toBe(200);
  });
  it("si riprovano gli errori passeggeri (425, connessione chiusa), non gli altri", () => {
    expect(erroreRiprovabile({ code: 425, message: "425 Rejected data connection" })).toBe(true);
    expect(erroreRiprovabile({ code: "ECONNRESET" })).toBe(true);
    expect(erroreRiprovabile(new Error("Client is closed"))).toBe(true);
    expect(erroreRiprovabile({ code: 550, message: "550 Permission denied" })).toBe(false);
  });
});
