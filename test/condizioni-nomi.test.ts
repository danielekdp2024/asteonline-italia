import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Condizioni di vendita (Daniele, 21/12/2026: ok del legale al nome «Scheda Analisi»).
 * Il nome del prodotto e delle offerte è quello che il cliente vede al pagamento; le tre frasi della casella del recesso
 * restano parola per parola quelle di pagamento.html, che non si toccano.
 */
const condizioni = readFileSync("sito/condizioni-di-vendita.html", "utf8");
const pagamento = readFileSync("sito/pagamento.html", "utf8");
const testo = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");

describe("condizioni di vendita: nome del prodotto e recesso", () => {
  it("il prodotto si chiama «Scheda Analisi» e le offerte hanno i nomi del pagamento", () => {
    const t = testo(condizioni);
    expect(t).toContain("Una Scheda Analisi (di seguito «scheda»)");
    for (const nome of ["1 Scheda Analisi", "3 Schede Analisi", "10 Schede Analisi", "Abbonamento mensile"]) expect(t).toContain(nome);
    for (const vecchio of ["scheda dell'asta", "Pacchetto da 3", "Pacchetto da 10", "Pacchetti da 3"]) expect(t).not.toContain(vecchio);
  });

  it("prezzi, quantità e validità non sono cambiati", () => {
    const righe = [...condizioni.matchAll(/<tr><td>(.*?)<\/td><td>(.*?)<\/td><td>(.*?)<\/td><td>(.*?)<\/td><\/tr>/g)].map((r) => r.slice(1, 5));
    expect(righe).toEqual([
      ["1 Scheda Analisi", "9 €", "1", "12 mesi dall'acquisto"],
      ["3 Schede Analisi", "15 €", "3", "12 mesi dall'acquisto"],
      ["10 Schede Analisi", "19 €", "10", "12 mesi dall'acquisto"],
      ["Abbonamento mensile", "29 € al mese", "fino a 50 al mese", "mese per mese, rinnovo automatico"],
    ]);
  });

  it("le tre frasi della casella del recesso sono identiche a quelle di pagamento.html", () => {
    const frasi = Object.fromEntries(
      [...pagamento.matchAll(/^\s*(singola|pacchetto|abbonamento): '((?:[^'\\]|\\.)*)',?$/gm)].map((m) => [m[1], m[2].replace(/\\'/g, "'")]),
    );
    expect(Object.keys(frasi).sort()).toEqual(["abbonamento", "pacchetto", "singola"]);
    const t = testo(condizioni);
    for (const frase of Object.values(frasi)) expect(t).toContain(`☐ «${frase}»`);
  });
});
