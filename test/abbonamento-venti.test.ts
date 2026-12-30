/**
 * Abbonamento: 29 € al mese, fino a 20 al mese (decisione di Daniele, 30/12/2026; prima erano 50).
 * Il numero vero sta nel listino, che il servizio scrive da prezzi.json: qui si controlla che le pagine dicano lo stesso
 * numero dappertutto e che il vecchio limite non resti scritto da nessuna parte.
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const pagina = (f: string) => readFileSync(`sito/${f}`, "utf8");
const PAGINE = readdirSync("sito").filter((f) => f.endsWith(".html"));

describe("abbonamento: fino a 20 al mese", () => {
  it("la pagina iniziale lo dice nel listino", () => {
    expect(pagina("index.html")).toContain("<li><span>Abbonamento</span><strong>29 € al mese</strong><small>fino a 20 al mese</small></li>");
  });

  it("le condizioni di vendita lo dicono nella tabella e al punto 6, con lo stesso numero", () => {
    const c = pagina("condizioni-di-vendita.html");
    expect(c).toContain("<tr><td>Abbonamento mensile</td><td>29 € al mese</td><td>fino a 20 al mese</td><td>mese per mese, rinnovo automatico</td></tr>");
    expect(c).toContain("<li><strong>{{PRODOTTI}} del mese:</strong> fino a 20 per ogni mese pagato; quelli non usati <strong>non passano al mese successivo</strong>.</li>");
    expect(c.match(/fino a (\d+) (?:al mese|per ogni mese pagato)/g)).toEqual(["fino a 20 al mese", "fino a 20 per ogni mese pagato"]);
  });

  it("il vecchio limite di 50 non resta in nessuna pagina", () => {
    for (const f of PAGINE) expect(pagina(f), f).not.toMatch(/fino a 50\b/);
  });

  it("l'informativa privacy cambia solo nel numero", () => {
    expect(pagina("privacy.html")).toContain("<li>abbonamento mensile: 29 € al mese, fino a 20 schede al mese.</li>");
  });

  it("i prezzi non cambiano: 9, 15, 19 e 29 € al mese", () => {
    const c = pagina("condizioni-di-vendita.html");
    for (const t of ["<td>9 €</td>", "<td>15 €</td>", "<td>19 €</td>", "<td>29 € al mese</td>"]) expect(c, t).toContain(t);
  });
});
