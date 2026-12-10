import { describe, expect, it } from "vitest";
import { senzaNomi } from "../src/sito/dati.js";

// Descrizioni vere del PVP (10/12): via nomi di periti, delegati, custodi e i loro recapiti.
describe("senzaNomi", () => {
  it("toglie «a firma del Geom. …» e simili", () => {
    expect(senzaNomi("Si rimanda alla perizia di stima a firma del Geom. Marino Talamoni, per una puntuale descrizione.")).toBe("Si rimanda alla perizia di stima, per una puntuale descrizione.");
    expect(senzaNomi("come descritto nella perizia di stima redatta dall'Ing. Adriano Ardia")).toBe("come descritto nella perizia di stima");
    expect(senzaNomi("perizia di stima dell’Ing. Maurelli depositata il 28.01.2022")).toBe("perizia di stima depositata il 28.01.2022");
    expect(senzaNomi("relazione tecnica di stima a firma del Dott. Agr. Salvatore Aloi, esperto nominato dal GE")).toBe("relazione tecnica di stima, esperto nominato dal GE");
    expect(senzaNomi("COME DESCRITTO NELL’ELABORATO PERITALE A CURA DELL’ARCH. BIANCHI. VENDITA COMPETITIVA")).toBe("COME DESCRITTO NELL’ELABORATO PERITALE. VENDITA COMPETITIVA");
  });
  it("toglie le frasi con recapiti", () => {
    expect(senzaNomi("Bilocale a Roma. Per maggiori informazioni rivolgersi al dott.Andrea Rossi email a@esempio.it - mob.339/1234567")).toBe("Bilocale a Roma.");
    expect(senzaNomi("Apertura buste ore 14:30. Professionista Delegato e Custode Avv. Mario Rossi tel. 0239545584.")).toBe("Apertura buste ore 14:30.");
    expect(senzaNomi("frazione di Maciano n. 28.Per ulteriori informazioni contattare il dott. Bianchi mob 3381234567 - x@esempio.it")).toBe("frazione di Maciano n. 28.");
    expect(senzaNomi("terreno di 3773 mqPer informazioni contattare il dott. Bianchi mob 3381234567")).toBe("terreno di 3773 mq");
  });
  it("non tocca strade, sigle catastali e ruoli senza nome", () => {
    for (const t of ["in via Ing. Riccardo Ceci 17 ad Andria.", "Napoli Sez. AVV., foglio 7", "civico 1 della via Avv. Alaimo; box",
      "Occupato dal debitore. Il c.t.u. rileva spese condominiali.", "AVVISO DI VENDITA CON MODALITA’ TELEMATICA"])
      expect(senzaNomi(t)).toBe(t);
  });
  it("vuoto resta vuoto", () => {
    expect(senzaNomi(null)).toBeNull();
    expect(senzaNomi("")).toBeNull();
  });
});
