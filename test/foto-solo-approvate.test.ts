/**
 * Regole foto di Daniele (28/12/2026): online va solo la foto corretta, ricontrollata e «approvata».
 * Questo test blocca qualunque modifica che faccia passare una foto non approvata o l'originale non corretto.
 */
import { describe, expect, it } from "vitest";
import { fotoPubblicabili, type StatoFoto } from "../src/sito/foto.js";

const f = (stato: StatoFoto | null | undefined, corretta: string | null = "c1") => ({ stato, drive_file_id: "orig", drive_file_id_corretta: corretta });

describe("solo le foto approvate vanno online", () => {
  it("tiene la foto approvata con la sua copia corretta", () => {
    expect(fotoPubblicabili([f("approvata")])).toHaveLength(1);
  });
  it.each(["da_controllare", "corretta", "da_guardare", "esclusa", null, undefined] as const)("blocca la foto con stato %s", (s) => {
    expect(fotoPubblicabili([f(s)])).toHaveLength(0);
  });
  it("blocca la foto approvata senza copia corretta (non si pubblica mai l'originale)", () => {
    expect(fotoPubblicabili([f("approvata", null)])).toHaveLength(0);
    expect(fotoPubblicabili([f("approvata", "")])).toHaveLength(0);
  });
  it("in una galleria mista passano solo le approvate, nell'ordine", () => {
    const g = [f("approvata", "a"), f("da_guardare", "b"), f(null, "c"), f("approvata", "d")];
    expect(fotoPubblicabili(g).map((x) => x.drive_file_id_corretta)).toEqual(["a", "d"]);
  });
});
