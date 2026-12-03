import { describe, expect, it } from "vitest";
import { leggiAvanzamento, zoneDaAvanzamento } from "../config/zone.js";
import { avanza, caricamentoFinito, regioneCompleta } from "../scripts/avanzamento.js";

const base = { pubblicate: ["Lazio"], inCaricamento: "Lombardia", coda: ["Sicilia", "Piemonte"], completata: null, ultimoControllo: "2026-12-03" };
const stato = { esecuzione: 1, stato: "ok", arretrato: 0, tempoScaduto: false, elencoCompleto: true };

describe("ciclo regione per regione", () => {
  it("la regione in caricamento passa tra le pubblicate e parte la prima della coda", () => {
    const a = avanza(base, "2026-12-05");
    expect(a.pubblicate).toEqual(["Lazio", "Lombardia"]);
    expect(a.inCaricamento).toBe("Sicilia");
    expect(a.coda).toEqual(["Piemonte"]);
    expect(a.completata).toBeNull();
  });
  it("con la coda vuota l'Italia è completata", () => {
    const a = avanza({ ...base, coda: [] }, "2026-12-20");
    expect(a.inCaricamento).toBeNull();
    expect(a.completata).toBe("2026-12-20");
    expect(avanza(a, "2026-12-21")).toBe(a);
  });
  it("caricamento finito solo senza arretrato, con elenco completo e raccolta riuscita", () => {
    expect(caricamentoFinito(stato)).toBe(true);
    expect(caricamentoFinito({ ...stato, arretrato: 3 })).toBe(false);
    expect(caricamentoFinito({ ...stato, elencoCompleto: false })).toBe(false);
    expect(caricamentoFinito({ ...stato, stato: "errore" })).toBe(false);
    expect(caricamentoFinito(null)).toBe(false);
  });
  it("completa con al massimo l'1% di mancanti (minimo 5)", () => {
    const c = (pvp: number, m: number) => ({ regione: "X", pvp, presenti: pvp - m, mancanti: Array.from({ length: m }, (_, i) => i) });
    expect(regioneCompleta(c(2000, 20))).toBe(true);
    expect(regioneCompleta(c(2000, 21))).toBe(false);
    expect(regioneCompleta(c(100, 5))).toBe(true);
    expect(regioneCompleta(c(0, 0))).toBe(false);
  });
  it("zone: pubblicate sul sito, quella in caricamento no", () => {
    expect(zoneDaAvanzamento(base)).toEqual([
      { regione: "Lazio", province: "*" },
      { regione: "Lombardia", province: "*", sulSito: false },
    ]);
  });
  it("config/regioni.json: 20 regioni, nessuna ripetuta", () => {
    const a = leggiAvanzamento();
    const tutte = [...a.pubblicate, ...(a.inCaricamento ? [a.inCaricamento] : []), ...a.coda];
    expect(new Set(tutte).size).toBe(tutte.length);
    expect(tutte.length).toBe(20);
  });
});
