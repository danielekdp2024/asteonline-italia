import { describe, expect, it } from "vitest";
import { adattaManifest } from "../src/sito/pubblica";

describe("manifest e cartella del sito (lancio, Daniele 11/12)", () => {
  const m = { file: { "index.html": "a", "assets/x.svg": "b", "dati/indice.json": "c", "dati/aste/1.json": "d" }, foto: [1] };

  it("stessa cartella: manifest invariato", () => {
    const s = { ...m, cartella: "/www.x.it" };
    expect(adattaManifest(s, "/www.x.it")).toBe(s);
  });

  it("cartella diversa o non scritta: restano solo i dati, i file del sito si ricaricano", () => {
    for (const da of [{ ...m }, { ...m, cartella: "/www.x.it/prova" }]) {
      const r = adattaManifest(da, "/www.x.it");
      expect(Object.keys(r.file).sort()).toEqual(["dati/aste/1.json", "dati/indice.json"]);
      expect(r.foto).toEqual([1]);
      expect(r.cartella).toBe("/www.x.it");
    }
  });
});
