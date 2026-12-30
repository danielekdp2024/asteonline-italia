import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SISTEMA } from "../scripts/controllo-foto/correzione/controllo_v4_regole.mjs";

const dir = "scripts/controllo-foto/correzione";
const testo = SISTEMA.replace(/\s+/g, " ");

describe("regole del controllo v4: una sola fonte per le chiamate singole e il Batch", () => {
  it("la regola delle viste dall'alto (Daniele, 30/12) è nel testo delle istruzioni", () => {
    expect(testo).toContain("Una vista dall'alto o aerea obliqua è \"immagine_google\" se ha i segni di Google Earth");
    expect(testo).toContain("oppure se è una vista aerea e resta il dubbio");
    expect(testo).toContain("Una foto da drone chiaramente vera e una foto presa da balcone, finestra o tetto sono \"foto\"");
    expect(testo).not.toContain("ogni vista dall'alto");
  });

  it("la regola dei visi visibili (Daniele, 30/12 sera) è nel testo delle istruzioni", () => {
    expect(testo).toContain("Elenca OGNI persona vera con il viso visibile, anche piccola, lontana, sul bordo o in fondo alla foto");
    expect(testo).toContain("il viso si sfoca anche se non è riconoscibile");
  });

  it("controllo_v4 e controllo_v4_batch usano SISTEMA delle regole, senza una copia propria", () => {
    for (const f of ["controllo_v4.mts", "controllo_v4_batch.mts"]) {
      const src = readFileSync(`${dir}/${f}`, "utf8");
      expect(src, f).toMatch(/import \{[^}]*\bSISTEMA\b[^}]*\} from "\.\/controllo_v4_regole\.mjs"/);
      expect(src, f).toMatch(/system: SISTEMA\b/);
      expect(src, f).not.toMatch(/const SISTEMA\s*=/);
      expect(src, f).not.toContain("immagine_google\": Street View");
    }
  });
});
