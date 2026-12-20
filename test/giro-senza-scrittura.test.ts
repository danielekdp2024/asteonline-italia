/**
 * Il giro non scrive più su main (17/12/2026): main accetta solo PR. La pianificazione resta attiva grazie allo script
 * di riserva del Mac mini, che riaccende i workflow pianificati se GitHub li spegne per inattività.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { testoAvanzamento, TITOLO_AVANZAMENTO } from "../scripts/avanzamento.js";

const CARTELLA = ".github/workflows";
const workflow = readdirSync(CARTELLA).filter((f) => f.endsWith(".yml"));
const leggi = (f: string) => readFileSync(join(CARTELLA, f), "utf8");
const SCRIPT = "scripts/mac/raccolta-riserva.sh";
const haZsh = spawnSync("zsh", ["--version"]).status === 0;

describe("nessun workflow scrive nel repository", () => {
  it("niente «git push», niente «git commit» e nessun permesso di scrittura sui contenuti", () => {
    for (const f of workflow) {
      const y = leggi(f);
      expect([f, /git push/.test(y)]).toEqual([f, false]);
      expect([f, /git commit/.test(y)]).toEqual([f, false]);
      expect([f, /contents:\s*write/.test(y)]).toEqual([f, false]);
    }
  });
  it("la raccolta non ha più il passo che salvava config/regioni.json su main", () => {
    const y = leggi("raccolta.yml");
    expect(y).not.toMatch(/Salva l'avanzamento/);
    expect(y).toMatch(/contents: read/);
    expect(y).toMatch(/issues: write/); // gli avvisi restano
    expect(y).toMatch(/actions: write/); // la ripartenza resta
    expect(y).toMatch(/hashFiles\('avviso-\*\.md'\)/); // avviso-avanzamento.md diventa una segnalazione come gli altri
  });
  it("l'avanzamento non aggiorna più la data ogni 30 giorni; se cambia davvero, prepara la segnalazione con il file nuovo", () => {
    const s = readFileSync("scripts/avanzamento.ts", "utf8");
    expect(s).not.toMatch(/giorni >= 30/);
    expect(s).toContain('avviso("avanzamento", TITOLO_AVANZAMENTO, testoAvanzamento(nuovo))');
    const nuovo = { pubblicate: ["Lazio", "Lombardia"], inCaricamento: "Sicilia", coda: ["Piemonte"], completata: null, ultimoControllo: "2027-02-01" };
    const testo = testoAvanzamento(nuovo);
    expect(TITOLO_AVANZAMENTO).toBe("Avanzamento regioni da salvare con una PR");
    expect(testo).toContain("```json\n" + JSON.stringify(nuovo, null, 2) + "\n```");
    expect(JSON.parse(testo.split("```json\n")[1].split("\n```")[0])).toEqual(nuovo);
  });
});

describe("pianificazione tenuta attiva dallo script di riserva del Mac mini", () => {
  const sh = readFileSync(SCRIPT, "utf8");
  const pianificati = (sh.match(/^PIANIFICATI=\(([^)]*)\)/m)?.[1] ?? "").split(/\s+/).filter(Boolean);

  it("l'elenco dello script contiene tutti i workflow con un orario (e solo quelli)", () => {
    const conOrario = workflow.filter((f) => /^\s+schedule:/m.test(leggi(f))).sort();
    expect(conOrario.length).toBeGreaterThan(0);
    expect([...pianificati].sort()).toEqual(conOrario);
  });

  /** Lancia lo script con un «gh» e un «osascript» finti: nessuna chiamata vera a GitHub, nessuna notifica. */
  function lancia(argomenti: string[], env: Record<string, string>) {
    const dir = mkdtempSync(join(tmpdir(), "riserva-"));
    const registro = join(dir, "chiamate.txt");
    writeFileSync(registro, "");
    writeFileSync(
      join(dir, "gh"),
      `#!/bin/sh
echo "$*" >> "${registro}"
case "$*" in
  *"-X PUT"*"/enable"*) exit \${ESITO_PUT:-0} ;;
  "api repos/"*"/actions/workflows/raccolta.yml --jq .state") echo "\${STATO_RACCOLTA:-active}" ;;
  "api repos/"*"/actions/workflows/"*" --jq .state") echo "\${STATO_ALTRI:-active}" ;;
  "run list"*) echo 1 ;;
  *) exit 1 ;;
esac
`,
    );
    writeFileSync(join(dir, "osascript"), `#!/bin/sh\necho "notifica: $*" >> "${registro}"\n`);
    chmodSync(join(dir, "gh"), 0o755);
    chmodSync(join(dir, "osascript"), 0o755);
    const r = spawnSync("zsh", [SCRIPT, ...argomenti], { encoding: "utf8", env: { PATH: `${dir}:/usr/bin:/bin`, HOME: dir, ...env } });
    return { uscita: r.stdout + r.stderr, codice: r.status, chiamate: readFileSync(registro, "utf8").trim().split("\n") };
  }
  const accensioni = (c: string[]) => c.filter((x) => x.includes("-X PUT"));

  it.skipIf(!haZsh)("sintassi dello script valida", () => {
    execFileSync("zsh", ["-n", SCRIPT]);
  });
  it.skipIf(!haZsh)("workflow tutti accesi: nessuna accensione, lo script prosegue come prima", () => {
    const r = lancia([], {});
    expect(accensioni(r.chiamate)).toEqual([]);
    expect(r.chiamate.filter((x) => x.includes("--jq .state")).length).toBe(pianificati.length);
    expect(r.uscita).toMatch(/già in corso o in coda/);
    expect(r.codice).toBe(0);
  });
  it.skipIf(!haZsh)("raccolta spenta da GitHub per inattività: la riaccende, avvisa e prosegue", () => {
    const r = lancia([], { STATO_RACCOLTA: "disabled_inactivity" });
    expect(accensioni(r.chiamate)).toEqual(["api -X PUT repos/danielekdp2024/asteonline-italia/actions/workflows/raccolta.yml/enable"]);
    expect(r.uscita).toMatch(/raccolta\.yml era spento \(disabled_inactivity\): riacceso/);
    expect(r.chiamate.some((x) => x.startsWith("notifica:") && x.includes("riacceso"))).toBe(true);
    expect(r.chiamate.some((x) => x.startsWith("run list"))).toBe(true); // dopo, il resto dello script gira
    expect(r.codice).toBe(0);
  });
  it.skipIf(!haZsh)("--prova: dice che la riaccenderebbe e non tocca niente", () => {
    const r = lancia(["--prova"], { STATO_RACCOLTA: "disabled_inactivity" });
    expect(accensioni(r.chiamate)).toEqual([]);
    expect(r.uscita).toMatch(/PROVA: raccolta\.yml è «disabled_inactivity», lo riaccenderei/);
  });
  it.skipIf(!haZsh)("raccolta spenta a mano: non la riaccende, avvisa e non avvia niente", () => {
    const r = lancia([], { STATO_RACCOLTA: "disabled_manually" });
    expect(accensioni(r.chiamate)).toEqual([]);
    expect(r.uscita).toMatch(/raccolta\.yml è «disabled_manually» \(non spento da GitHub per inattività\): non lo riaccendo/);
    expect(r.chiamate.some((x) => x.startsWith("notifica:") && x.includes("non lo riaccendo"))).toBe(true);
    expect(r.uscita).toMatch(/non avvio niente/);
    expect(r.chiamate.some((x) => x.startsWith("run list") || x.startsWith("workflow run"))).toBe(false);
    expect(r.codice).toBe(0);
  });
  it.skipIf(!haZsh)("un altro workflow spento a mano: solo l'avviso, la raccolta prosegue come prima", () => {
    const r = lancia([], { STATO_ALTRI: "disabled_manually" });
    expect(accensioni(r.chiamate)).toEqual([]);
    expect(r.chiamate.some((x) => x.startsWith("notifica:") && x.includes("pulizia-richieste.yml") && x.includes("non lo riaccendo"))).toBe(true);
    expect(r.chiamate.some((x) => x.startsWith("run list"))).toBe(true);
    expect(r.codice).toBe(0);
  });
  it.skipIf(!haZsh)("--prova con un workflow spento a mano: lo dice e non manda notifiche", () => {
    const r = lancia(["--prova"], { STATO_RACCOLTA: "disabled_manually" });
    expect(accensioni(r.chiamate)).toEqual([]);
    expect(r.uscita).toMatch(/non lo riaccendo/);
    expect(r.chiamate.some((x) => x.startsWith("notifica:"))).toBe(false);
  });
  it.skipIf(!haZsh)("accensione non riuscita: errore nel registro e notifica, ma lo script non si ferma lì", () => {
    const r = lancia([], { STATO_RACCOLTA: "disabled_inactivity", ESITO_PUT: "1" });
    expect(r.uscita).toMatch(/ERRORE: raccolta\.yml è spento \(disabled_inactivity\) e non riesco a riaccenderlo/);
    expect(r.chiamate.some((x) => x.startsWith("notifica:") && x.includes("non riesco"))).toBe(true);
    expect(r.chiamate.some((x) => x.startsWith("run list"))).toBe(true);
  });
  it.skipIf(!haZsh)("stato illeggibile (GitHub non risponde): nessuna accensione alla cieca", () => {
    const r = lancia([], { STATO_RACCOLTA: "HTTP 502: Bad Gateway" });
    expect(accensioni(r.chiamate)).toEqual([]);
    expect(r.uscita).toMatch(/non riesco a leggere lo stato di raccolta\.yml/);
  });
});
