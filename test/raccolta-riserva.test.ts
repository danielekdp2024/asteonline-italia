/**
 * Raccolta non riuscita (16/12): secondo tentativo dal Mac mini alle 08:00, segnalazione GitHub quando fallisce,
 * manifest del giro chiuso al web con dati/.htaccess.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const yml = readFileSync(".github/workflows/raccolta.yml", "utf8");

describe("raccolta non riuscita", () => {
  it("la raccolta apre una segnalazione quando fallisce, senza righe del registro diverse da quelle previste", () => {
    expect(yml).toMatch(/id: raccolta\n\s+shell: bash/);
    expect(yml).toMatch(/\| tee raccolta\.log/);
    expect(yml).toMatch(/if: failure\(\) && steps\.raccolta\.outcome == 'failure'/);
    expect(yml).toMatch(/TITOLO: "Raccolta aste non riuscita"/);
    expect(yml).toMatch(/grep -E "Richiesta fallita\|Fine esecuzione" raccolta\.log/);
  });

  it("lo script di riserva è valido e il plist ha due orari, 05:00 e 08:00", () => {
    execFileSync("zsh", ["-n", "scripts/mac/raccolta-riserva.sh"]);
    const plist = readFileSync("scripts/mac/it.asteonline.raccolta-riserva.plist", "utf8");
    const ore = [...plist.matchAll(/<key>Hour<\/key>\s*<integer>(\d+)<\/integer>/g)].map((m) => Number(m[1]));
    expect(ore).toEqual([5, 8]);
    const sh = readFileSync("scripts/mac/raccolta-riserva.sh", "utf8");
    expect(sh).toMatch(/>= 7 \)\) && secondo=true/);
    expect(sh).toMatch(/-e workflow_dispatch/);
  });

  it("dati/.htaccess chiude il manifest e non è un file del giro", () => {
    const h = readFileSync("sito/htaccess-dati.txt", "utf8");
    expect(h).toMatch(/<FilesMatch "\^manifest\.\*\\\.json\$">/);
    expect(h).toMatch(/Require all denied/);
    // l'elenco dei file del giro (FILE_SITO) non contiene htaccess
    const elenco = readFileSync("src/sito/pubblica.ts", "utf8").match(/FILE_SITO = \[[\s\S]*?\];/)?.[0] ?? "";
    expect(elenco).toContain("index.html");
    expect(elenco).not.toMatch(/htaccess/);
  });
});
