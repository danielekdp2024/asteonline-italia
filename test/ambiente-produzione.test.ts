/**
 * Ambiente «produzione» di GitHub (17/12/2026): database, FTP e cartella del sito non stanno più a livello di repository
 * ma in un ambiente usabile solo da main. Stessi nomi in ogni ambiente, così se ne può aggiungere uno di prova.
 */
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const CARTELLA = ".github/workflows";
const SEGRETI_DI_AMBIENTE = /secrets\.(DATABASE_URL|FTP_HOST|FTP_UTENTE|FTP_PASSWORD)\b/;

/** I lavori di tutti i workflow: nome del file, nome del lavoro e testo del suo blocco. */
function lavori(): { file: string; nome: string; testo: string }[] {
  const tutti: { file: string; nome: string; testo: string }[] = [];
  for (const file of readdirSync(CARTELLA).filter((f) => f.endsWith(".yml"))) {
    const y = readFileSync(join(CARTELLA, file), "utf8");
    const dopoJobs = y.slice(y.search(/^jobs:\n/m));
    const inizi = [...dopoJobs.matchAll(/^  ([a-z0-9_-]+):\n/gm)];
    inizi.forEach((m, i) => tutti.push({ file, nome: m[1], testo: dopoJobs.slice(m.index!, inizi[i + 1]?.index ?? dopoJobs.length) }));
  }
  return tutti;
}
/** Il blocco senza il passo di controllo (che nomina i segreti solo per sapere se ci sono). */
const senzaControllo = (t: string) => t.replace(/      - name: Controllo dell'ambiente\n(        .*\n|          .*\n)+/, "");

describe("workflow: chi usa database o FTP gira nell'ambiente «produzione»", () => {
  // il workflow del sito di prova gira nell'ambiente «prova»: le sue regole sono in ambiente-prova.test.ts
  const tutti = lavori().filter((l) => l.file !== "prova.yml");
  const conSegreti = tutti.filter((l) => SEGRETI_DI_AMBIENTE.test(senzaControllo(l.testo)));

  it("i lavori trovati sono quelli attesi (se ne aggiungi uno, deve passare da qui)", () => {
    expect(tutti.length).toBeGreaterThanOrEqual(8);
    expect(conSegreti.map((l) => `${l.file}/${l.nome}`).sort()).toEqual([
      "carica-dati-zip.yml/carica",
      "foto-ag.yml/foto",
      "htaccess-dati.yml/htaccess",
      "pulizia-richieste.yml/pulizia",
      "raccolta.yml/raccolta",
      "raccolta.yml/sito",
      "ricostruisci-manifest.yml/manifest",
      "sito-dati.yml/sito",
      "togli-foto-esterne.yml/togli",
    ]);
  });
  it("ognuno dichiara l'ambiente e parte con il controllo, subito dopo il checkout", () => {
    for (const l of conSegreti) {
      const chi = `${l.file}/${l.nome}`;
      expect([chi, /^    environment: produzione$/m.test(l.testo)]).toEqual([chi, true]);
      const passi = [...l.testo.matchAll(/^      - (?:name: (.*)|uses: (\S+)|run: (.*))$/gm)].map((m) => m[1] ?? m[2] ?? m[3]);
      expect([chi, passi[0], passi[1]]).toEqual([chi, "actions/checkout@v4", "Controllo dell'ambiente"]);
    }
  });
  it("il controllo chiede proprio ciò che il lavoro usa: database, FTP o tutti e due", () => {
    for (const l of conSegreti) {
      const chi = `${l.file}/${l.nome}`;
      const uso = senzaControllo(l.testo);
      const attesi = [/secrets\.DATABASE_URL\b/.test(uso) ? "database" : "", /secrets\.FTP_/.test(uso) ? "ftp" : ""].filter(Boolean).join(" ");
      const chiesti = l.testo.match(/run: bash scripts\/controllo-ambiente\.sh produzione(.*)$/m)?.[1].trim();
      expect([chi, chiesti]).toEqual([chi, attesi]);
      // al controllo arrivano solo «c'è / non c'è», mai il valore dei segreti
      const passo = l.testo.match(/      - name: Controllo dell'ambiente\n(        .*\n|          .*\n)+/)?.[0] ?? "";
      expect([chi, [...passo.matchAll(/\$\{\{ secrets\.[A-Z_]+ (.*?)\}\}/g)].every((m) => m[1] === "!= '' ")]).toEqual([chi, true]);
      expect([chi, /\$\{\{ secrets\.[A-Z_]+ \}\}/.test(passo)]).toEqual([chi, false]);
    }
  });
  it("chi non usa database né FTP non entra nell'ambiente (i test delle PR devono girare su qualunque ramo)", () => {
    for (const l of tutti.filter((x) => !conSegreti.includes(x))) expect([`${l.file}/${l.nome}`, /^    environment:/m.test(l.testo)]).toEqual([`${l.file}/${l.nome}`, false]);
  });
  it("nessun workflow sceglie la cartella del sito o il limite del database con un valore fisso", () => {
    for (const l of conSegreti) {
      for (const riga of l.testo.split("\n").filter((r) => /^\s+(FTP_CARTELLA|CARTELLA|DB_LIMITE_MB):/.test(r)))
        expect([`${l.file}/${l.nome}`, /\$\{\{ vars\.(FTP_CARTELLA|DB_LIMITE_MB) \}\}/.test(riga)]).toEqual([`${l.file}/${l.nome}`, true]);
    }
  });
});

describe("scripts/controllo-ambiente.sh", () => {
  const TUTTO = { AMBIENTE: "produzione", HA_DATABASE_URL: "true", HA_FTP_HOST: "true", HA_FTP_UTENTE: "true", HA_FTP_PASSWORD: "true", FTP_CARTELLA: "/www.esempio.it" };
  const lancia = (argomenti: string[], env: Record<string, string>) => {
    const r = spawnSync("bash", ["scripts/controllo-ambiente.sh", ...argomenti], { encoding: "utf8", env: { PATH: process.env.PATH ?? "", ...env } });
    return { codice: r.status, uscita: r.stdout + r.stderr };
  };
  const senza = (chiave: keyof typeof TUTTO) => Object.fromEntries(Object.entries(TUTTO).filter(([k]) => k !== chiave));

  it("tutto a posto: passa e dice ambiente e cartella", () => {
    const r = lancia(["produzione", "database", "ftp"], TUTTO);
    expect(r.codice).toBe(0);
    expect(r.uscita).toContain("✓ Ambiente «produzione»: database ftp presenti, cartella del sito /www.esempio.it");
  });
  it("solo database: non chiede l'FTP", () => {
    expect(lancia(["produzione", "database"], { AMBIENTE: "produzione", HA_DATABASE_URL: "true" }).codice).toBe(0);
  });
  it("AMBIENTE assente o di un altro ambiente: stop (niente ripiego silenzioso)", () => {
    for (const valore of [undefined, "", "prova", "Produzione"]) {
      const r = lancia(["produzione", "database"], { ...senza("AMBIENTE"), ...(valore === undefined ? {} : { AMBIENTE: valore }) });
      expect([valore, r.codice]).toEqual([valore, 1]);
      expect(r.uscita).toContain("la variabile AMBIENTE vale");
    }
  });
  it("un ambiente «prova» con gli stessi nomi passa, ma non in un lavoro di produzione", () => {
    expect(lancia(["prova", "database", "ftp"], { ...TUTTO, AMBIENTE: "prova", RAMO: "prova", FTP_CARTELLA: "/prova.esempio.it" }).codice).toBe(0);
    expect(lancia(["produzione", "database", "ftp"], { ...TUTTO, AMBIENTE: "prova" }).codice).toBe(1);
    expect(lancia(["prova", "database"], TUTTO).codice).toBe(1);
  });
  it("manca un segreto o la cartella: stop, con il nome di ciò che manca", () => {
    for (const [chiave, testo] of [
      ["HA_DATABASE_URL", "manca il segreto DATABASE_URL"],
      ["HA_FTP_HOST", "manca il segreto FTP_HOST"],
      ["HA_FTP_UTENTE", "manca il segreto FTP_UTENTE"],
      ["HA_FTP_PASSWORD", "manca il segreto FTP_PASSWORD"],
      ["FTP_CARTELLA", "manca la variabile FTP_CARTELLA"],
    ] as const) {
      const r = lancia(["produzione", "database", "ftp"], senza(chiave));
      expect([chiave, r.codice]).toEqual([chiave, 1]);
      expect(r.uscita).toContain(testo);
      expect(r.uscita).toContain("Settings → Environments → produzione");
    }
    // segreto vuoto: GitHub passa «false»
    expect(lancia(["produzione", "database"], { AMBIENTE: "produzione", HA_DATABASE_URL: "false" }).codice).toBe(1);
  });
  it("uso sbagliato: ambiente o controllo sconosciuto", () => {
    expect(lancia([], TUTTO).codice).toBe(1);
    expect(lancia(["collaudo", "database"], { ...TUTTO, AMBIENTE: "collaudo" }).codice).toBe(1);
    expect(lancia(["produzione", "posta"], TUTTO).uscita).toContain("controllo sconosciuto");
  });
});
