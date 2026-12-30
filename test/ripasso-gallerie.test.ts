/**
 * Ripasso delle gallerie già online (Daniele, 29/12/2026, punti C1 e C2): le copie corrette prendono il posto delle
 * foto vecchie solo a caricamento riuscito; con le foto sospese il giro del mattino non tocca nulla.
 * Server FTP finto in memoria (lo stesso di giro-protezioni.test.ts).
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Pubblicazione, type Ftp, type Manifest } from "../src/sito/pubblica.js";

const CARTELLA = "/www.prova.it";
const errFtp = (code: number, testo: string) => Object.assign(new Error(`${code} ${testo}`), { code });

/** Un server FTP in memoria: percorso → contenuto. `guasto` decide se un'operazione deve fallire. */
class ServerFinto {
  file = new Map<string, Buffer>();
  cartelleVuote = new Set<string>();
  operazioni: string[] = [];
  guasto: (op: string, percorso: string, n: number) => Error | null = () => null;
  private conta = new Map<string, number>();

  metti(percorso: string, contenuto: string | object) {
    this.file.set(`${CARTELLA}/${percorso}`, Buffer.from(typeof contenuto === "string" ? contenuto : JSON.stringify(contenuto)));
  }
  manifest(): Manifest {
    return JSON.parse(this.file.get(`${CARTELLA}/dati/manifest.json`)!.toString("utf8"));
  }
  percorsi(prefisso = ""): string[] {
    return [...this.file.keys()].map((p) => p.slice(CARTELLA.length + 1)).filter((p) => p.startsWith(prefisso)).sort();
  }
  private prova(op: string, percorso: string) {
    const chiave = `${op} ${percorso}`;
    const n = (this.conta.get(chiave) ?? 0) + 1;
    this.conta.set(chiave, n);
    this.operazioni.push(chiave);
    const e = this.guasto(op, percorso, n);
    if (e) throw e;
  }
  collega = async (): Promise<Ftp> => {
   let qui = "/"; // cartella corrente del collegamento
   return {
    cd: async (percorso: string) => {
      this.prova("cd", percorso);
      const p = percorso.replace(/\/$/, "") + "/";
      if (![...this.file.keys()].some((f) => f.startsWith(p)) && !this.cartelleVuote.has(percorso)) throw errFtp(550, "No such file or directory");
      qui = percorso;
    },
    list: async (percorso = qui) => {
      this.prova("list", percorso);
      const p = percorso.replace(/\/$/, "") + "/";
      const nomi = new Map<string, boolean>();
      for (const f of this.file.keys()) {
        if (!f.startsWith(p)) continue;
        const resto = f.slice(p.length).split("/");
        nomi.set(resto[0], resto.length > 1);
      }
      if (!nomi.size && !this.cartelleVuote.has(percorso)) throw errFtp(550, "No such file or directory");
      return [...nomi].map(([name, isDirectory]) => ({ name, isDirectory }));
    },
    downloadTo: async (dest: Writable, percorso: string) => {
      this.prova("download", percorso);
      const c = this.file.get(percorso);
      if (!c) throw errFtp(550, "No such file or directory");
      dest.write(c);
    },
    uploadFrom: async (sorgente: Readable | string, percorso: string) => {
      this.prova("upload", percorso);
      if (typeof sorgente === "string") this.file.set(percorso, readFileSync(sorgente));
      else {
        const pezzi: Buffer[] = [];
        for await (const c of sorgente) pezzi.push(Buffer.from(c));
        this.file.set(percorso, Buffer.concat(pezzi));
      }
    },
    ensureDir: async () => {},
    remove: async (percorso: string) => {
      this.prova("remove", percorso);
      if (!this.file.delete(percorso)) throw errFtp(550, "No such file or directory");
    },
    close: () => {},
   };
  };
}

let server: ServerFinto;
const collegaVero = Pubblicazione.collega, pausaVera = Pubblicazione.pausa;

beforeEach(() => {
  server = new ServerFinto();
  Pubblicazione.collega = server.collega;
  Pubblicazione.pausa = async () => {};
  process.env.FTP_CARTELLA = CARTELLA;
  delete process.env.GITHUB_STEP_SUMMARY;
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  Pubblicazione.collega = collegaVero;
  Pubblicazione.pausa = pausaVera;
  delete process.env.FTP_CARTELLA;
  vi.restoreAllMocks();
});

/** Una cartella di dati locale come la prepara l'esportazione. */
function datiLocali(schede: number[], foto: Record<number, string[]> = {}): string {
  const d = mkdtempSync(join(tmpdir(), "giro-"));
  mkdirSync(join(d, "aste"));
  writeFileSync(join(d, "indice.json"), JSON.stringify({ aste: schede.map((id) => ({ id })) }));
  for (const id of schede) writeFileSync(join(d, "aste", `${id}.json`), JSON.stringify({ id }));
  for (const [id, nomi] of Object.entries(foto)) {
    mkdirSync(join(d, "foto", id), { recursive: true });
    for (const n of nomi) writeFileSync(join(d, "foto", id, n), `foto ${id}/${n}`);
  }
  return d;
}
describe("ripasso delle gallerie online: le foto vecchie si tolgono solo dopo le nuove (Daniele, 29/12/2026, punto C2)", () => {
  /** Sul server l'asta 5 ha 3 foto vecchie (con le miniature), online e contate nel manifest. */
  function serverConGalleria() {
    const file: Record<string, string> = { "dati/aste/5.json": "s" };
    for (const n of ["1", "2", "3"]) for (const f of [`${n}.webp`, `${n}-p.webp`]) {
      server.metti(`dati/foto/5/${f}`, `vecchia ${f}`);
      file[`dati/foto/5/${f}`] = `vecchia-${f}`;
    }
    server.metti("dati/aste/5.json", "{}");
    server.metti("dati/manifest.json", { file, foto: [5], cartella: CARTELLA, fotoN: { "5": 3 } });
  }
  const contenuto = (p: string) => server.file.get(`${CARTELLA}/${p}`)?.toString("utf8");

  it("copie pronte: le nuove prendono il posto delle vecchie, quelle in più si tolgono, l'asta risulta rifatta", async () => {
    serverConGalleria();
    const pub = await Pubblicazione.apri();
    const rifatte = await pub.carica(datiLocali([5], { 5: ["1.webp", "1-p.webp", "2.webp", "2-p.webp"] }), [5], true, { conFoto: new Set([5]), vuote: new Set() });
    expect(rifatte).toEqual([5]);
    expect(server.percorsi("dati/foto/5/")).toEqual(["dati/foto/5/1-p.webp", "dati/foto/5/1.webp", "dati/foto/5/2-p.webp", "dati/foto/5/2.webp"]);
    expect(contenuto("dati/foto/5/1.webp")).toBe("foto 5/1.webp");
    expect(server.manifest().fotoN).toEqual({ "5": 2 });
    // le vecchie in più si tolgono solo dopo che tutte le nuove sono caricate
    const ops = server.operazioni;
    expect(ops.indexOf(`remove ${CARTELLA}/dati/foto/5/3.webp`)).toBeGreaterThan(ops.lastIndexOf(`upload ${CARTELLA}/dati/foto/5/2.webp`));
  });

  it("caricamento interrotto: nessuna foto vecchia tolta e l'asta NON risulta rifatta (domani si rifà)", async () => {
    serverConGalleria();
    server.guasto = (op, p) => (op === "upload" && p.endsWith("dati/foto/5/2.webp") ? errFtp(553, "Permission denied") : null);
    const pub = await Pubblicazione.apri();
    let rifatte: number[] | null = null;
    await expect(
      pub.carica(datiLocali([5], { 5: ["1.webp", "1-p.webp", "2.webp", "2-p.webp"] }), [5], true, { conFoto: new Set([5]), vuote: new Set() }).then((r) => { rifatte = r; }),
    ).rejects.toThrow("Permission denied");
    expect(rifatte).toBeNull();
    expect(server.operazioni.some((o) => o.startsWith("remove "))).toBe(false);
    expect(contenuto("dati/foto/5/3.webp")).toBe("vecchia 3.webp");
    expect(server.manifest().foto).toEqual([5]);
  });

  it("nessuna foto approvata: le vecchie si tolgono e l'asta resta senza foto (ed è segnata)", async () => {
    serverConGalleria();
    const pub = await Pubblicazione.apri();
    const rifatte = await pub.carica(datiLocali([5]), [5], true, { conFoto: new Set(), vuote: new Set([5]) });
    expect(rifatte).toEqual([5]);
    expect(server.percorsi("dati/foto/5/")).toEqual([]);
    expect(server.manifest().foto).toEqual([]);
  });

  it("un'asta online fuori dall'elenco del ripasso non si tocca", async () => {
    serverConGalleria();
    const pub = await Pubblicazione.apri();
    const rifatte = await pub.carica(datiLocali([5], { 5: ["1.webp"] }), [5], true);
    expect(rifatte).toEqual([]);
    expect(contenuto("dati/foto/5/1.webp")).toBe("vecchia 1.webp");
    expect(server.percorsi("dati/foto/5/")).toHaveLength(6);
  });

  it("un file vecchio che non si cancella: l'asta non risulta rifatta", async () => {
    serverConGalleria();
    server.guasto = (op, p) => (op === "remove" && p.endsWith("dati/foto/5/3.webp") ? errFtp(530, "Permission denied") : null);
    const pub = await Pubblicazione.apri();
    const rifatte = await pub.carica(datiLocali([5], { 5: ["1.webp", "2.webp"] }), [5], true, { conFoto: new Set([5]), vuote: new Set() });
    expect(rifatte).toEqual([]);
  });
});

describe("giro del mattino con le foto sospese (punto C1)", () => {
  // senza le righe di commento: contano i soli comandi
  const yml = readFileSync(".github/workflows/sito-mattino.yml", "utf8").split("\n").filter((r) => !/^\s*#/.test(r)).join("\n");
  it("con SITO_SENZA_FOTO=true si ferma prima di qualsiasi passo che tocca le foto", () => {
    const stop = yml.indexOf("vars.SITO_SENZA_FOTO == 'true'");
    expect(stop).toBeGreaterThan(0);
    expect(yml.slice(stop, stop + 400)).toContain("exit 1");
    expect(stop).toBeLessThan(yml.indexOf("gallerie-da-rifare.ts --scrivi"));
    expect(stop).toBeLessThan(yml.indexOf("sito:esporta"));
  });
  it("niente più togli-foto-esterne prima dell'esportazione, né --senza-foto; si segnano solo le rifatte", () => {
    expect(yml).not.toContain("togli-foto-esterne");
    expect(yml).not.toContain("--senza-foto");
    expect(yml).toContain("--rifai gallerie.txt --rifatte rifatte.txt");
    expect(yml).toContain("--segna rifatte.txt");
    expect(yml.indexOf("--segna rifatte.txt")).toBeGreaterThan(yml.indexOf("sito:esporta"));
  });
  it("l'esportazione rifiuta il ripasso con le foto sospese", () => {
    const s = readFileSync("src/sito/esporta.ts", "utf8");
    expect(s).toContain('if (fileRifai && senzaFoto) throw');
  });
});

describe("giro del mattino con due interruttori (Daniele, 29/12)", () => {
  const yml = readFileSync(".github/workflows/sito-mattino.yml", "utf8").split("\n").filter((r) => !/^\s*#/.test(r)).join("\n");
  const passo = (nome: string) => yml.slice(yml.indexOf(`- name: ${nome}`), yml.indexOf("- name:", yml.indexOf(`- name: ${nome}`) + 5));
  it("il ripasso delle gallerie online parte solo con B", () => {
    expect(passo("Gallerie da rifare")).toContain("if: steps.interruttore.outputs.ripasso == 'accesa'");
    expect(passo("Gallerie segnate come rifatte")).toContain("if: steps.interruttore.outputs.ripasso == 'accesa'");
    const esporta = passo("Esporta e carica");
    expect(esporta).toContain("RIPASSO_GALLERIE: ${{ steps.interruttore.outputs.ripasso }}");
    // --rifai solo nel ramo con B acceso; con solo A l'esportazione è quella normale
    expect(esporta.indexOf('if [ "$RIPASSO_GALLERIE" = "accesa" ]')).toBeLessThan(esporta.indexOf("--rifai"));
    expect(esporta.indexOf("--rifai")).toBeLessThan(esporta.indexOf("else"));
    expect(esporta.slice(esporta.indexOf("else"))).not.toContain("--rifai");
    expect(yml).not.toContain("outputs.stato");
  });
  it("l'esportazione rifiuta --rifai senza RIPASSO_GALLERIE=accesa", () => {
    const s = readFileSync("src/sito/esporta.ts", "utf8");
    expect(s).toContain('if (fileRifai && process.env.RIPASSO_GALLERIE !== "accesa") throw');
  });
});
