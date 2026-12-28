/**
 * Protezioni del giro notturno (audit del 14/12/2026, punti A2, A3, A4).
 * Il caricamento su Aruba gira contro un server FTP finto in memoria; lo scarico degli allegati contro un PVP finto.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, type Writable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { archiviaAllegati } from "../src/fasi/dettagli.js";
import { ErroreFatale, richiesta } from "../src/pvp/client.js";
import sharp from "sharp";
import { fotoLocali, preparaFoto } from "../src/sito/foto.js";
import {
  caloMassimo, esportazioneSospetta, GiroBloccato, leggiManifest, limiteVerifica, Pubblicazione, TITOLO_MANIFEST,
  type Ftp, type Manifest,
} from "../src/sito/pubblica.js";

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
const bloccato = async (p: Promise<unknown>) => p.then(() => null, (e) => e as GiroBloccato);

describe("manifest illeggibile: il giro si ferma, non ricarica tutto", () => {
  const MANIFEST: Manifest = { file: { "dati/aste/1.json": "aaa", "dati/indice.json": "bbb" }, foto: [1], cartella: CARTELLA, fotoN: { "1": 3 } };

  it("manifest leggibile: si parte da lì (con i conteggi delle foto)", async () => {
    server.metti("dati/manifest.json", MANIFEST);
    const pub = await Pubblicazione.apri();
    expect(pub.manifest).toEqual(MANIFEST);
  });
  it("errore passeggero (425) alla prima lettura: si riprova e si legge", async () => {
    server.metti("dati/manifest.json", MANIFEST);
    server.guasto = (op, _p, n) => (op === "download" && n === 1 ? errFtp(425, "Rejected data connection") : null);
    expect((await Pubblicazione.apri()).manifest.foto).toEqual([1]);
  });
  it("errore passeggero che non passa: STOP dopo 3 tentativi (l'11/12 ripartiva da «primo caricamento»)", async () => {
    server.metti("dati/manifest.json", MANIFEST);
    server.guasto = (op) => (op === "download" ? errFtp(425, "Rejected data connection") : null);
    const e = await bloccato(Pubblicazione.apri());
    expect(e).toBeInstanceOf(GiroBloccato);
    expect(e!.titolo).toBe(TITOLO_MANIFEST);
    expect(e!.message).toMatch(/dopo 3 tentativi/);
    expect(e!.message).toMatch(/il sito è rimasto com'è/);
    expect(server.operazioni.filter((o) => o.startsWith("download")).length).toBe(3);
  });
  it("errore non passeggero (es. permesso negato): STOP subito", async () => {
    server.metti("dati/manifest.json", MANIFEST);
    server.guasto = (op) => (op === "download" ? errFtp(530, "Login incorrect") : null);
    expect(await bloccato(Pubblicazione.apri())).toBeInstanceOf(GiroBloccato);
    expect(server.operazioni.filter((o) => o.startsWith("download")).length).toBe(1);
  });
  it("manifest troncato o non valido: STOP", async () => {
    for (const rotto of ["", '{"file":{"dati/aste/1.json":"aaa"', "[]", '{"file":{}}', '{"file":{},"foto":["x"]}']) {
      server.metti("dati/manifest.json", rotto);
      const e = await bloccato(Pubblicazione.apri());
      expect([rotto, e instanceof GiroBloccato]).toEqual([rotto, true]);
      expect(e!.message).toMatch(/non è leggibile/);
    }
  });
  it("manifest assente e server senza schede: è davvero il primo caricamento", async () => {
    const pub = await Pubblicazione.apri();
    expect(pub.manifest).toEqual({ file: {}, foto: [], cartella: CARTELLA });
  });
  it("manifest assente ma sul server ci sono già le schede: STOP (non è un primo caricamento)", async () => {
    server.metti("dati/aste/1.json", "{}");
    server.metti("dati/aste/2.json", "{}");
    const e = await bloccato(Pubblicazione.apri());
    expect(e).toBeInstanceOf(GiroBloccato);
    expect(e!.message).toMatch(/ci sono già 2 schede/);
  });
  it("quando il giro si ferma sul server non viene scritto né cancellato nulla", async () => {
    server.metti("dati/manifest.json", "{rotto");
    server.metti("dati/aste/1.json", "{}");
    const prima = server.percorsi();
    await bloccato(Pubblicazione.apri());
    expect(server.percorsi()).toEqual(prima);
    expect(server.operazioni.some((o) => o.startsWith("upload") || o.startsWith("remove"))).toBe(false);
  });
  it("leggiManifest accetta il manifest di oggi (senza conteggi) e quello nuovo", () => {
    expect(leggiManifest('{"file":{"a":"1"},"foto":[1,2]}').foto).toEqual([1, 2]);
    expect(leggiManifest('{"file":{},"foto":[],"fotoN":{"1":4}}').fotoN).toEqual({ "1": 4 });
    expect(() => leggiManifest('{"file":{},"foto":[],"fotoN":[]}')).toThrow();
  });
});

describe("esportazione vuota o molto più piccola del sito", () => {
  it("vuota: sempre sospetta", () => {
    expect(esportazioneSospetta(17000, 0)).toMatch(/vuota/);
    expect(esportazioneSospetta(0, 0)).toMatch(/vuota/);
  });
  it("molto più piccola del sito: sospetta, con i numeri nel messaggio", () => {
    expect(esportazioneSospetta(17040, 9000)).toBe("L'esportazione ha 9000 aste, sul sito ce ne sono 17040: 47% in meno (limite 20%).");
    expect(esportazioneSospetta(17040, 13000)).toMatch(/24% in meno/);
  });
  it("calo normale (aste scadute, le 198 non più in vendita) o crescita: va bene", () => {
    expect(esportazioneSospetta(17040, 16842)).toBeNull();
    expect(esportazioneSospetta(17040, 13700)).toBeNull(); // 19,6% in meno
    expect(esportazioneSospetta(17040, 25000)).toBeNull();
  });
  it("sito appena avviato (meno di 200 schede online) o primo caricamento: nessun confronto", () => {
    expect(esportazioneSospetta(0, 500)).toBeNull();
    expect(esportazioneSospetta(150, 20)).toBeNull();
  });
  it("SITO_CALO_MASSIMO: percentuale valida, altrimenti 20; con 100 il confronto è spento ma il vuoto resta bloccato", () => {
    expect(caloMassimo("35")).toBe(35);
    for (const v of [undefined, "", "abc", "-5", "150"]) expect(caloMassimo(v)).toBe(20);
    expect(esportazioneSospetta(17040, 300, caloMassimo("100"))).toBeNull();
    expect(esportazioneSospetta(17040, 0, caloMassimo("100"))).toMatch(/vuota/);
  });
  it("l'esportazione fa il controllo prima di caricare, e scrive l'avviso se si ferma", () => {
    const s = readFileSync("src/sito/esporta.ts", "utf8");
    expect(s.indexOf("esportazioneSospetta(prima, tutte.length")).toBeGreaterThan(0);
    expect(s.indexOf("esportazioneSospetta(prima, tutte.length")).toBeLessThan(s.indexOf("await pub.carica("));
    expect(s).toContain('writeFileSync("avviso-sito.md"');
  });
});

describe("foto: si dichiarano solo quelle che esistono davvero", () => {
  it("caricamento: l'asta diventa «online» con il numero vero di foto; senza la prima foto non lo diventa", async () => {
    const d = datiLocali([1, 2, 3], { 1: ["1.webp", "1-p.webp", "2.webp"], 2: ["2.webp"], 3: [] });
    const pub = await Pubblicazione.apri();
    await pub.carica(d, [1, 2, 3], true);
    const m = server.manifest();
    expect(m.foto).toEqual([1]);
    expect(m.fotoN).toEqual({ "1": 2 });
    expect(server.percorsi("dati/foto/")).toEqual(["dati/foto/1/1-p.webp", "dati/foto/1/1.webp", "dati/foto/1/2.webp"]);
  });
  it("i conteggi restano da un giro all'altro e spariscono con l'asta", async () => {
    server.metti("dati/manifest.json", { file: { "dati/aste/1.json": "x", "dati/aste/2.json": "y" }, foto: [1, 2], cartella: CARTELLA, fotoN: { "1": 4, "2": 6 } });
    server.metti("dati/aste/1.json", "{}");
    server.metti("dati/aste/2.json", "{}");
    const pub = await Pubblicazione.apri();
    await pub.carica(datiLocali([1]), [1], true);
    expect(server.manifest().foto).toEqual([1]);
    expect(server.manifest().fotoN).toEqual({ "1": 4 });
  });
  it("verifica sul server delle aste caricate prima: conta le foto in fila, toglie da «online» chi non ne ha", async () => {
    server.metti("dati/manifest.json", { file: {}, foto: [5, 6, 7, 8], cartella: CARTELLA });
    for (const n of ["1.webp", "1-p.webp", "2.webp", "4.webp"]) server.metti(`dati/foto/5/${n}`, "x"); // manca la 3
    server.cartelleVuote.add(`${CARTELLA}/dati/foto/7`); // cartella vuota (caso reale: asta 4633713, 7 foto dichiarate e nessuna online)
    server.metti("dati/foto/8/1.webp", "x");
    const pub = await Pubblicazione.apri();
    expect(await pub.verificaFoto([5, 6, 7, 8], 10)).toEqual({ verificate: 4, vuote: 2 });
    expect(pub.manifest.fotoN).toEqual({ "5": 2, "8": 1 });
    expect(pub.manifest.foto).toEqual([5, 8]); // la 6 (cartella assente) e la 7 (vuota) tornano tra quelle da preparare
    expect(server.operazioni.some((o) => o.startsWith("upload") || o.startsWith("remove"))).toBe(false); // sola lettura
  });
  it("verifica: al massimo N aste per giro, nell'ordine dato", async () => {
    server.metti("dati/manifest.json", { file: {}, foto: [5, 6, 7], cartella: CARTELLA });
    for (const id of [5, 6, 7]) server.metti(`dati/foto/${id}/1.webp`, "x");
    const pub = await Pubblicazione.apri();
    expect((await pub.verificaFoto([7, 5, 6], 2)).verificate).toBe(2);
    expect(pub.manifest.fotoN).toEqual({ "7": 1, "5": 1 });
    expect((await pub.verificaFoto([6], 0)).verificate).toBe(0);
  });
  it("verifica: un errore FTP non ferma il giro; ciò che è già contato resta, il resto al prossimo giro", async () => {
    server.metti("dati/manifest.json", { file: {}, foto: [5, 6, 7], cartella: CARTELLA });
    for (const id of [5, 6, 7]) server.metti(`dati/foto/${id}/1.webp`, "x");
    server.guasto = (op, p) => (op === "list" && p.endsWith("/6") ? errFtp(451, "Local error in processing") : null);
    const pub = await Pubblicazione.apri();
    // la cartella della 6 non si legge (nemmeno riprovando): si salta e si va avanti con la 7
    expect(await pub.verificaFoto([5, 6, 7], 10)).toEqual({ verificate: 2, vuote: 0 });
    expect(pub.manifest.fotoN).toEqual({ "5": 1, "7": 1 });
    expect(pub.manifest.foto).toEqual([5, 6, 7]); // la 6 non è stata verificata: NON viene tolta
    expect(server.operazioni.filter((o) => o.startsWith("list") && o.endsWith("/6")).length).toBe(3); // tre tentativi
  });
  it("verifica: se il server non risponde più (5 errori di fila) si smette, senza far fallire il giro né togliere aste", async () => {
    const ids = [1, 2, 3, 4, 5, 6, 7, 8];
    server.metti("dati/manifest.json", { file: {}, foto: ids, cartella: CARTELLA });
    for (const id of ids) server.metti(`dati/foto/${id}/1.webp`, "x");
    const pub = await Pubblicazione.apri();
    server.guasto = (op, p) => (op === "cd" && !p.endsWith("/1") ? errFtp(530, "Login incorrect") : null);
    expect(await pub.verificaFoto(ids, 10)).toEqual({ verificate: 1, vuote: 0 });
    expect(pub.manifest.foto).toEqual(ids);
    expect(server.operazioni.filter((o) => o.startsWith("cd ") && o.includes("/dati/foto/")).length).toBe(6); // la 1 e poi 5 errori
  });
  it("cartella mancante: il server può rispondere 550 all'ingresso oppure dare un elenco vuoto, vale lo stesso", async () => {
    server.metti("dati/manifest.json", { file: {}, foto: [5, 6], cartella: CARTELLA });
    server.cartelleVuote.add(`${CARTELLA}/dati/foto/5`); // esiste ma è vuota; la 6 non esiste (550)
    const pub = await Pubblicazione.apri();
    expect(await pub.verificaFoto([5, 6], 10)).toEqual({ verificate: 2, vuote: 2 });
    expect(pub.manifest.foto).toEqual([]);
  });
  it("FOTO_VERIFICA_PER_NOTTE: numero valido (anche 0 = nessuna), altrimenti 1500", () => {
    expect(limiteVerifica("300")).toBe(300);
    expect(limiteVerifica("0")).toBe(0);
    for (const v of [undefined, "", "abc", "-1", "2.5"]) expect(limiteVerifica(v)).toBe(1500);
  });
  it("preparazione: una foto che non si legge non lascia un buco (caso reale: asta 4656416, mancava la 5 di 8)", async () => {
    const immagine = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#789" } }).jpeg().toBuffer();
    const dir = join(mkdtempSync(join(tmpdir(), "foto-")), "4656416");
    const avvisi: string[] = [];
    const leggi = async (id: string) => {
      if (id === "rotta") throw new Error("file non trovato su Drive");
      return id === "non-immagine" ? Buffer.from("questo non è un'immagine") : immagine;
    };
    const r = await preparaFoto(leggi, dir, ["a", "rotta", "b", "non-immagine", "c"], (t) => avvisi.push(t));
    expect(r).toEqual({ nuove: 3, totale: 3 });
    expect(readdirSync(dir).sort()).toEqual(["1-p.webp", "1.webp", "2.webp", "3.webp"]);
    expect(fotoLocali(dir)).toBe(3);
    expect(avvisi.length).toBe(2);
    expect((await sharp(join(dir, "1-p.webp")).metadata()).width).toBe(480);
    // seconda esportazione in locale: non rifà nulla
    expect(await preparaFoto(leggi, dir, ["a", "rotta", "b"])).toEqual({ nuove: 0, totale: 3 });
  });
  it("preparazione: se la prima foto è rotta, la miniatura delle card viene dalla prima riuscita", async () => {
    const immagine = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#789" } }).jpeg().toBuffer();
    const dir = join(mkdtempSync(join(tmpdir(), "foto-")), "1");
    const r = await preparaFoto(async (id) => { if (id === "rotta") throw new Error("x"); return immagine; }, dir, ["rotta", "a"]);
    expect(r.totale).toBe(1);
    expect(readdirSync(dir).sort()).toEqual(["1-p.webp", "1.webp"]);
  });
  it("preparazione: nessuna foto riuscita = nessuna cartella (caso reale: asta 4633713, 7 dichiarate e 7 mancanti)", async () => {
    const dir = join(mkdtempSync(join(tmpdir(), "foto-")), "4633713");
    const r = await preparaFoto(async () => { throw new Error("file non trovato su Drive"); }, dir, ["a", "b", "c"]);
    expect(r).toEqual({ nuove: 0, totale: 0 });
    expect(existsSync(dir)).toBe(false);
    expect(fotoLocali(dir)).toBeNull();
  });
  it("l'esportazione dichiara il numero contato o preparato, non quello del database", () => {
    const s = readFileSync("src/sito/esporta.ts", "utf8");
    expect(s).toContain("contate: online ? (fotoContate[id] ?? null) : null, preparate }");
  });
});

describe("cancellazioni dal server", () => {
  const prepara = () => {
    server.metti("dati/manifest.json", { file: { "dati/aste/1.json": "x", "dati/aste/2.json": "y", "dati/aste/3.json": "z" }, foto: [], cartella: CARTELLA });
    for (const id of [1, 2, 3]) server.metti(`dati/aste/${id}.json`, "{}");
  };
  it("le schede delle aste uscite si tolgono e si contano", async () => {
    prepara();
    const pub = await Pubblicazione.apri();
    await pub.carica(datiLocali([1]), [1], true);
    expect(server.percorsi("dati/aste/")).toEqual(["dati/aste/1.json"]);
    expect(Object.keys(server.manifest().file).sort()).toEqual(["dati/aste/1.json", "dati/indice.json"]);
  });
  it("cancellazione fallita: il file resta nel manifest e il prossimo giro riprova (prima spariva dal manifest e restava sul server)", async () => {
    prepara();
    server.guasto = (op, p) => (op === "remove" && p.endsWith("/2.json") ? errFtp(553, "Permission denied") : null);
    let pub = await Pubblicazione.apri();
    await pub.carica(datiLocali([1]), [1], true);
    expect(server.percorsi("dati/aste/")).toEqual(["dati/aste/1.json", "dati/aste/2.json"]);
    expect(Object.keys(server.manifest().file)).toContain("dati/aste/2.json");
    server.guasto = () => null;
    pub = await Pubblicazione.apri();
    await pub.carica(datiLocali([1]), [1], true);
    expect(server.percorsi("dati/aste/")).toEqual(["dati/aste/1.json"]);
    expect(Object.keys(server.manifest().file)).not.toContain("dati/aste/2.json");
  });
  it("file che sul server non c'era già più (550): esce dal manifest senza errori", async () => {
    prepara();
    server.file.delete(`${CARTELLA}/dati/aste/3.json`);
    const pub = await Pubblicazione.apri();
    await pub.carica(datiLocali([1]), [1], true);
    expect(Object.keys(server.manifest().file).sort()).toEqual(["dati/aste/1.json", "dati/indice.json"]);
  });
});

describe("raccolta: allegati rotti saltati senza fermare la notte (13/12: tre PDF con errore 500)", () => {
  let base = Date.now() + 50_000_000;
  let errori: number[], archiviati: number[], chiuse: number[];
  const ctx = () => ({
    scadenza: Number.MAX_SAFE_INTEGER,
    conta: { nuove: 0, aggiornate: 0, variazioni: 0, file: 0, rimosse: 0 },
    ep: { ottieni: async () => ({ bucketsHost: "https://file.pvp" }), usa: (f: (e: object) => unknown) => f({ vendite: "https://api.pvp" }) },
    repo: {
      allegatiDaCaricare: async () => [1, 2, 3, 4, 5, 6].map((n) => ({ id_allegato: String(n), tipo: "PERIZ", nome_file: `f${n}.pdf`, link_pvp: `/doc/${n < 6 ? "rotto" : "buono"}-${n}.pdf`, sigla_provincia: "RM" })),
      registraErroreAllegato: async (id: number) => { errori.push(id); return { tentativi: 1, abbandonato: false }; },
      segnaAllegato: async (id: number) => { archiviati.push(id); },
      registraImmagine: async () => {},
      registraFonteFoto: async () => {},
      chiudiSeCompleta: async (id: number) => { chiuse.push(id); },
    },
    archivio: { carica: async () => ({ id: "drive-1", link: "https://drive/1" }) },
  }) as any;

  beforeEach(async () => {
    errori = []; archiviati = []; chiuse = [];
    vi.useFakeTimers();
    base += 10_000_000;
    vi.setSystemTime(base);
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 200 }));
    const azzera = richiesta("https://x/azzera"); // il contatore del client è globale: un successo lo azzera
    await vi.advanceTimersByTimeAsync(10_000);
    await azzera;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const esegui = async (p: Promise<unknown>) => {
    const esito = p.then(() => null, (e) => e as Error);
    await vi.advanceTimersByTimeAsync(900_000);
    return esito;
  };

  it("cinque allegati rotti di fila e il PVP che risponde: tutti contati, il sesto archiviato, nessuno stop", async () => {
    vi.stubGlobal("fetch", async (u: string) => (u.includes("rotto") ? new Response("x", { status: 500 }) : new Response('{"body":null}', { status: 200 })));
    expect(await esegui(archiviaAllegati(ctx(), 4636202))).toBeNull();
    expect(errori).toEqual([1, 2, 3, 4, 5]); // anche il terzo: prima non veniva contato e il blocco si ripeteva
    expect(archiviati).toEqual([6]);
    expect(chiuse).toEqual([4636202]);
  });
  it("il PVP è giù (non risponde nemmeno la scheda): stop, e nessun file viene contato come rotto", async () => {
    vi.stubGlobal("fetch", async () => new Response("x", { status: 500 }));
    const e = await esegui(archiviaAllegati(ctx(), 4636202));
    expect(e).toBeInstanceOf(ErroreFatale);
    expect(e!.message).toMatch(/Il PVP non risponde/);
    expect(errori).toEqual([]);
    expect(archiviati).toEqual([]);
  });
  it("la scheda dell'asta non esiste più (404) ma il PVP risponde: il file rotto si salta lo stesso", async () => {
    vi.stubGlobal("fetch", async (u: string) => new Response("x", { status: u.includes("rotto") ? 500 : u.includes("/vendite/") ? 404 : 200 }));
    expect(await esegui(archiviaAllegati(ctx(), 4636202))).toBeNull();
    expect(errori).toEqual([1, 2, 3, 4, 5]);
  });
});
