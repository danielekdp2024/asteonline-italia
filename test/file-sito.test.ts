/**
 * Un solo elenco dei file del sito (Daniele 15/12, audit M11): FILE_SITO in src/sito/pubblica.ts.
 * I file di pagamento ci sono; impostazioni, .htaccess e gestione/ non ci finiscono mai, nemmeno dentro una cartella.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FILE_SITO } from "../src/sito/pubblica.js";

function tutti(p: string): string[] {
  return statSync(p).isDirectory() ? readdirSync(p).flatMap((f) => tutti(join(p, f))) : [p];
}

describe("elenco dei file del sito", () => {
  it("contiene i file di pagamento", () => {
    for (const f of ["pagamento.php", "pagamento.html", "condizioni-di-vendita.html", "modulo-di-recesso.pdf"]) {
      expect(FILE_SITO).toContain(f);
    }
  });

  it("ogni voce esiste nel repo", () => {
    for (const f of FILE_SITO) expect(existsSync(join("sito", f)), f).toBe(true);
  });

  it("non carica mai impostazioni, .htaccess né la gestione", () => {
    const file = FILE_SITO.flatMap((f) => tutti(join("sito", f)));
    const vietati = file.filter((f) => /impostazioni|htaccess|(^|[\\/])gestione([\\/]|$)|(^|[\\/])\.env/i.test(f));
    expect(vietati).toEqual([]);
  });

  it("il workflow dello zip non ha un secondo elenco di file del sito", () => {
    const yml = readFileSync(".github/workflows/carica-dati-zip.yml", "utf8");
    expect(yml).not.toMatch(/for f in .*index\.html/);
    expect(yml).not.toMatch(/solo_sito/);
  });
});
