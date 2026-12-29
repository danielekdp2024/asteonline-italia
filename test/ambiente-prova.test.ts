/**
 * Sito di PROVA (Daniele, 17/12/2026): ambiente «prova» di GitHub, pubblicazione solo dal ramo «prova», nessun valore
 * di produzione usato in silenzio (workflow, PHP, database), sito chiuso da password e fuori dai motori di ricerca.
 */
import { PGlite } from "@electric-sql/pglite";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AmbienteSbagliato, controllaDatabase, CREA_AMBIENTE, statoDatabase, type Query } from "../src/ambiente-db.js";
import {
  conNoindex, eLaNostraPagina, erroriProva, htaccessProva, IMPOSTAZIONI_A_MANO, PAUSA_PASSWORD_MS, preparaCartella, PROTEZIONE, ProvaBloccata, pubblicaProva, ROBOTS_PROVA,
  rigaImpostazioni, TENTATIVI_PASSWORD, titoloPagina, verificaChiusura, type Leggi, type Valori,
} from "../src/sito/prova.js";
import type { Ftp } from "../src/sito/pubblica.js";
import { SUPABASE_FINTO, comeUtente } from "./supabase-finto.js";

const MIGRAZIONI = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();
const migra = async (db: PGlite) => { for (const f of MIGRAZIONI) await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8")); };
const query = (db: PGlite): Query => async (sql) => ((await db.exec(sql)).at(-1)?.rows ?? []) as Record<string, unknown>[];
const VALORI: Valori = {
  AMBIENTE: "prova", RAMO: "prova", FTP_HOST: "ftp.sito-di-prova.it", FTP_UTENTE: "utente", FTP_PASSWORD: "segreta",
  FTP_CARTELLA: "/www.sito-di-prova.it", SITO_URL: "https://www.sito-di-prova.it", PROVA_UTENTE: "prova",
  PROVA_PASSWORD: "una-password-lunga", HTPASSWD_PERCORSO: "/web/htdocs/www.sito-di-prova.it/home/.htpasswd",
};

describe("il database dichiara il suo ambiente (migrazione 0026)", () => {
  let db: PGlite;
  const ip = createHash("sha256").update("ip").digest("hex");
  /** Una chiamata del sito (ruolo anon) con le intestazioni indicate. */
  async function dalSito(sql: string, params: unknown[], intestazioni: Record<string, string> = {}) {
    await db.exec("begin;" + comeUtente("anon"));
    try {
      await db.query("select set_config('request.headers', $1, true)", [JSON.stringify(intestazioni)]);
      const r = (await db.query<{ r: any }>(sql, params as any[])).rows[0].r;
      await db.exec("commit;");
      return r;
    } catch (e) {
      await db.exec("rollback;");
      throw e;
    }
  }
  const richiesta = (n: number, intestazioni = {}) => dalSito("select richiesta_crea($1, $2, false, $3) as r", [`https://www.immobiliare.it/annunci/${n}/`, `u${n}@esempio.it`, ip], intestazioni);
  const iscrizione = (n: number, intestazioni = {}) => dalSito("select contatto_iscrivi('Mario', $1, 'ebook_prezzo_basso', true, '{}'::jsonb, '/p.html', $2) as r", [`u${n}@esempio.it`, ip], intestazioni);
  const pagamento = (n: number, intestazioni = {}) => dalSito("select pagamento_crea($1, '10', $2::jsonb, true, null, $3, null) as r",
    [`u${n}@esempio.it`, JSON.stringify({ tipo: "privato", nome: "A", cognome: "B", codice_fiscale: "RSSMRA80A01H501U", indirizzo: "Via Roma 1", cap: "00100", comune: "Roma", provincia: "RM", nazione: "IT" }), ip], intestazioni);
  const scritte = async () => (await db.query<{ n: number }>("select (select count(*) from richieste_annuncio) + (select count(*) from contatti_liste) + (select count(*) from pagamenti) as n")).rows[0].n;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(SUPABASE_FINTO);
    await migra(db);
    await db.exec(`insert into listino (prodotto, nome, prezzo_cent, schede, mesi_validita, ricorrente, attivo)
                   values ('10', 'Pacchetto da 10 schede', 1900, 10, 12, false, true) on conflict do nothing`);
  }, 60000);

  it("dopo le migrazioni un database è «produzione»: è il valore che non fa danni", async () => {
    expect((await db.query("select ambiente_nome() n")).rows).toEqual([{ n: "produzione" }]);
    await expect(db.exec("insert into ambiente (uno, nome) values (false, 'prova')")).rejects.toThrow(); // una riga sola
    await expect(db.exec("update ambiente set nome = 'collaudo'")).rejects.toThrow();
  });
  it("produzione: il sito di prima (senza intestazione) e quello nuovo (x-aoi-ambiente: produzione) passano", async () => {
    expect((await richiesta(1)).ok).toBe(true);
    expect((await iscrizione(2, { "x-aoi-ambiente": "produzione" })).ok).toBe(true);
    expect((await pagamento(3, { "x-aoi-ambiente": "produzione" })).ok).toBe(true);
  });
  it("produzione: una chiamata del sito di PROVA viene rifiutata e non scrive nulla", async () => {
    const prima = await scritte();
    for (const r of [await richiesta(10, { "x-aoi-ambiente": "prova" }), await iscrizione(11, { "x-aoi-ambiente": "prova" }), await pagamento(12, { "x-aoi-ambiente": "prova" })])
      expect(r).toEqual({ ok: false, errore: "ambiente_sbagliato" });
    expect(await scritte()).toBe(prima);
  });
  it("prova: passa solo chi dichiara «prova»; senza intestazione o con «produzione» è rifiutato", async () => {
    await db.exec("update ambiente set nome = 'prova'");
    try {
      const prima = await scritte();
      for (const intestazioni of [{}, { "x-aoi-ambiente": "produzione" }, { "x-aoi-ambiente": "" }])
        for (const r of [await richiesta(20, intestazioni), await iscrizione(21, intestazioni), await pagamento(22, intestazioni)])
          expect([intestazioni, r]).toEqual([intestazioni, { ok: false, errore: "ambiente_sbagliato" }]);
      expect(await scritte()).toBe(prima);
      expect((await richiesta(23, { "x-aoi-ambiente": "prova" })).ok).toBe(true);
      expect((await pagamento(24, { "x-aoi-ambiente": "prova" })).ok).toBe(true);
    } finally {
      await db.exec("update ambiente set nome = 'produzione'");
    }
  });
  it("riga dell'ambiente cancellata: il sito è rifiutato (nessun ambiente preso per buono)", async () => {
    await db.exec("begin; delete from ambiente;");
    try {
      expect((await db.query("select ambiente_nome() n")).rows).toEqual([{ n: null }]);
      await db.exec(comeUtente("anon") + "select set_config('request.headers', '{}', true);");
      expect((await db.query<{ r: any }>("select richiesta_crea('https://www.immobiliare.it/annunci/30/', 'u30@esempio.it', false, $1) as r", [ip])).rows[0].r.errore).toBe("ambiente_sbagliato");
    } finally {
      await db.exec("rollback;");
    }
  });
  it("il servizio (collegamento diretto, non dal sito) non passa da questo controllo, e il sito non legge la tabella", async () => {
    expect((await db.query<{ r: any }>("select richiesta_crea('https://www.immobiliare.it/annunci/40/', 'u40@esempio.it', false, null) as r")).rows[0].r.ok).toBe(true);
    await expect(dalSito("select ambiente_nome() as r", [])).rejects.toThrow(/permission denied/i);
    await expect(dalSito("select (select nome from ambiente) as r", [])).rejects.toThrow(/permission denied/i);
  });
});

describe("controllo del database prima di scriverci (workflow «Sito di prova»)", () => {
  const nuovo = async (migrato: boolean) => {
    const db = new PGlite();
    await db.exec(SUPABASE_FINTO); // ruoli e schema auth: quello che un progetto Supabase appena creato ha già
    if (migrato) await migra(db);
    return db;
  };
  it("database vuoto: con --prepara viene dichiarato «prova», e le migrazioni lo lasciano «prova»", async () => {
    const db = await nuovo(false);
    expect(await statoDatabase(query(db))).toBe("vuoto");
    await expect(controllaDatabase(query(db), "prova")).rejects.toThrow(AmbienteSbagliato);
    expect(await statoDatabase(query(db))).toBe("vuoto"); // senza --prepara non scrive nulla
    expect(await controllaDatabase(query(db), "prova", true)).toContain("dichiarato «prova»");
    await migra(db);
    expect(await statoDatabase(query(db))).toBe("prova");
    expect(await controllaDatabase(query(db), "prova", true)).toContain("dichiara «prova»");
  }, 60000);
  it("database di produzione al posto di quello di prova: stop, e il database resta com'è", async () => {
    const db = await nuovo(true);
    const tabelle = async () => (await db.query<{ n: number }>("select count(*)::int n from information_schema.tables where table_schema = 'public'")).rows[0].n;
    const prima = await tabelle();
    await expect(controllaDatabase(query(db), "prova", true)).rejects.toThrow(/dichiara «produzione»\. Non è stato toccato/);
    expect([await statoDatabase(query(db)), await tabelle()]).toEqual(["produzione", prima]);
    expect(await controllaDatabase(query(db), "produzione")).toContain("dichiara «produzione»");
  }, 60000);
  it("database con tabelle ma senza dichiarazione (la produzione prima della 0026): stop, senza dichiararlo", async () => {
    const db = await nuovo(false);
    await db.exec("create table aste (id int)");
    for (const atteso of ["prova", "produzione"] as const)
      await expect(controllaDatabase(query(db), atteso, true)).rejects.toThrow(/non dichiara il suo ambiente/);
    expect(await statoDatabase(query(db))).toBe("senza-dichiarazione");
  }, 60000);
  it("database di prova al posto di quello di produzione: stop", async () => {
    const db = await nuovo(false);
    await db.exec(CREA_AMBIENTE + "insert into ambiente (nome) values ('prova');");
    await expect(controllaDatabase(query(db), "produzione")).rejects.toThrow(/dichiara «prova»/);
  }, 60000);
  it("la tabella creata dal controllo è la stessa della migrazione", () => {
    const pulito = (s: string) => s.replace(/--.*$/gm, "").replace(/\s+/g, " ").trim();
    const migrazione = readFileSync("supabase/migrations/0026_ambiente.sql", "utf8");
    expect(pulito(migrazione)).toContain(pulito(CREA_AMBIENTE));
  });
});

describe("valori dell'ambiente «prova»: nessuno può mancare, nessuno può essere di produzione", () => {
  it("tutti presenti: nessun errore", () => expect(erroriProva(VALORI)).toEqual([]));
  it("ne manca uno qualsiasi: errore con il suo nome", () => {
    for (const nome of Object.keys(VALORI)) {
      const e = erroriProva({ ...VALORI, [nome]: undefined });
      expect([nome, e.length >= 1, e.join(" ").includes(nome === "RAMO" ? "ramo" : nome)]).toEqual([nome, true, true]);
      expect([nome, erroriProva({ ...VALORI, [nome]: "" }).length >= 1]).toEqual([nome, true]);
    }
  });
  it("mai da main e mai con un altro ambiente", () => {
    expect(erroriProva({ ...VALORI, RAMO: "main" }).join(" ")).toContain("solo dal ramo «prova», mai da main");
    expect(erroriProva({ ...VALORI, AMBIENTE: "produzione" }).join(" ")).toContain("solo nell'ambiente «prova»");
  });
  it("un valore di produzione (GitHub passa quello del repository se nell'ambiente manca): stop", () => {
    for (const [nome, valore] of [["FTP_CARTELLA", "/www.asteonlineitalia.it"], ["SITO_URL", "https://www.asteonlineitalia.it"], ["FTP_HOST", "ftp.AsteOnlineItalia.it"],
      ["HTPASSWD_PERCORSO", "/web/htdocs/www.asteonlineitalia.it/home/.htpasswd"]])
      expect([nome, erroriProva({ ...VALORI, [nome]: valore }).join(" ").includes(`${nome} è un valore di PRODUZIONE`)]).toEqual([nome, true]);
  });
  it("valori scritti male: indirizzo senza https, cartella «/», password corta, percorso relativo", () => {
    for (const [nome, valore] of [["SITO_URL", "http://www.sito-di-prova.it"], ["SITO_URL", "https://www.sito-di-prova.it/"], ["FTP_CARTELLA", "/"], ["FTP_CARTELLA", "www.sito-di-prova.it"],
      ["PROVA_PASSWORD", "corta"], ["PROVA_UTENTE", "a:b"], ["HTPASSWD_PERCORSO", ".htpasswd"], ["HTPASSWD_PERCORSO", "/web/htdocs/x/home/"]])
      expect([nome, valore, erroriProva({ ...VALORI, [nome]: valore }).length]).toEqual([nome, valore, 1]);
  });
  it("gli errori non riportano mai il valore di un segreto", () => {
    const e = erroriProva({ ...VALORI, PROVA_PASSWORD: "corta-123", FTP_PASSWORD: "segretissima", AMBIENTE: "x", RAMO: "main" }).join(" ");
    expect(e).not.toContain("corta-123");
    expect(e).not.toContain("segretissima");
  });
});

describe("pagine e protezione del sito di prova", () => {
  it("noindex in ogni pagina: aggiunto, oppure al posto di quello che c'è; una pagina senza <head> è un errore", () => {
    expect(conNoindex("<!doctype html><html><head><title>x</title></head></html>")).toContain('<head><meta name="robots" content="noindex, nofollow"><title>');
    const gia = conNoindex('<head><meta name="robots" content="index, follow"></head>');
    expect(gia).toBe('<head><meta name="robots" content="noindex, nofollow"></head>');
    expect(() => conNoindex("<p>senza testa</p>")).toThrow();
  });
  it("robots.txt del sito di prova vieta tutto, anche se il sito vero ne ha uno suo; nessuna mappa del sito", () => {
    const sito = mkdtempSync(join(tmpdir(), "sito-robots-")), d = mkdtempSync(join(tmpdir(), "prova-robots-"));
    writeFileSync(join(sito, "index.html"), "<!doctype html><html><head><title>x</title></head><body></body></html>");
    writeFileSync(join(sito, "htaccess-cache.txt"), "# cache\n");
    writeFileSync(join(sito, "robots.txt"), "User-agent: *\nAllow: /\nSitemap: https://www.esempio.it/sitemap.xml\n");
    writeFileSync(join(sito, "sitemap.xml"), "<urlset/>");
    const file = preparaCartella(sito, d, { utente: "prova", impronta: "$apr1$sale$impronta", percorsoHtpasswd: VALORI.HTPASSWD_PERCORSO! });
    expect(readFileSync(join(d, "robots.txt"), "utf8")).toBe("User-agent: *\nDisallow: /\n");
    expect(ROBOTS_PROVA).not.toMatch(/^Allow:|Sitemap/im);
    expect(file.filter((f) => f === "robots.txt")).toEqual(["robots.txt"]);
    expect(file).not.toContain("sitemap.xml");
    expect(existsSync(join(d, "sitemap.xml"))).toBe(false);
    // anche partendo dal sito vero di oggi
    const d2 = mkdtempSync(join(tmpdir(), "prova-robots2-"));
    expect(preparaCartella("sito", d2, { utente: "prova", impronta: "$apr1$sale$impronta", percorsoHtpasswd: VALORI.HTPASSWD_PERCORSO! })).toContain("robots.txt");
    expect(readFileSync(join(d2, "robots.txt"), "utf8")).toBe(ROBOTS_PROVA);
  });

  it(".htaccess: password su tutto, noindex su tutto, file .ht* non scaricabili", () => {
    const h = htaccessProva("/web/htdocs/www.sito-di-prova.it/home/.htpasswd", "# cache\nHeader set Cache-Control \"no-cache\"");
    expect(h).toContain('AuthUserFile "/web/htdocs/www.sito-di-prova.it/home/.htpasswd"');
    expect(h).toMatch(/^AuthType Basic$/m);
    expect(h).toMatch(/^Require valid-user$/m);
    expect(h).toContain('Header always set X-Robots-Tag "noindex, nofollow, noarchive"');
    expect(h).toMatch(/<FilesMatch "\^\\\.ht">\n  Require all denied/);
    expect(h).toContain("Cache-Control");
  });
  it(".htaccess: la pagina principale è index.html, non la pagina lasciata dal fornitore (index.php)", () => {
    const h = htaccessProva("/web/htdocs/www.sito-di-prova.it/home/.htpasswd", "# cache");
    expect(h).toMatch(/^DirectoryIndex index\.html$/m);
    expect(h.match(/^DirectoryIndex/gm)).toHaveLength(1);
    expect(h).not.toMatch(/DirectoryIndex.*php/);
    expect(h.indexOf("DirectoryIndex")).toBeLessThan(h.indexOf("AuthType Basic"));
    // la riga entra nel file che il workflow carica davvero
    const d = mkdtempSync(join(tmpdir(), "prova-indice-"));
    preparaCartella("sito", d, { utente: "prova", impronta: "$apr1$sale$impronta", percorsoHtpasswd: VALORI.HTPASSWD_PERCORSO! });
    expect(readFileSync(join(d, ".htaccess"), "utf8")).toMatch(/^DirectoryIndex index\.html$/m);
    expect(existsSync(join(d, "index.html"))).toBe(true);
  });
  it("riconosce la nostra pagina dal titolo", () => {
    const nostra = readFileSync("sito/index.html", "utf8");
    expect(titoloPagina(nostra)).toBeTruthy();
    expect(eLaNostraPagina(conNoindex(nostra), nostra)).toBe(true);
    expect(eLaNostraPagina("<html><head><title>Sito in costruzione</title></head></html>", nostra)).toBe(false);
    expect(eLaNostraPagina("", nostra)).toBe(false);
    expect(eLaNostraPagina(undefined, nostra)).toBe(false);
    expect(eLaNostraPagina("<p>senza titolo</p>", "<p>senza titolo</p>")).toBe(false); // senza titolo non si riconosce nulla
  });
  it("la cartella preparata da sito/: tutte le pagine con noindex, protezione in testa, niente esempi né dati", () => {
    const d = mkdtempSync(join(tmpdir(), "prova-"));
    const file = preparaCartella("sito", d, { utente: "prova", impronta: "$apr1$sale$impronta", percorsoHtpasswd: VALORI.HTPASSWD_PERCORSO! });
    expect(file.slice(0, 3)).toEqual(PROTEZIONE);
    expect(PROTEZIONE.slice(0, 2)).toEqual([".htpasswd", ".htaccess"]); // prima il file delle password, poi la regola che lo usa
    const pagine = file.filter((f) => f.endsWith(".html"));
    expect(pagine).toEqual(expect.arrayContaining(["index.html", "pagamento.html", "privacy.html", "analisi.html", "libro.html"]));
    for (const p of pagine) expect([p, /<meta name="robots" content="noindex, nofollow">/.test(readFileSync(join(d, p), "utf8"))]).toEqual([p, true]);
    expect(file).toEqual(expect.arrayContaining(["pagamento.php", "analizza.php", "iscrizione.php", "richiesta.php", "styles.css"]));
    expect(file.filter((f) => /esempio|\.md$|^dati\/|^gestione\/|htaccess-cache|DS_Store/.test(f))).toEqual([]);
    expect(readFileSync(join(d, ".htpasswd"), "utf8")).toBe("prova:$apr1$sale$impronta\n");
    expect(spawnSync("php", ["-r", `echo require '${join(d, "ambiente-sito.php")}';`], { encoding: "utf8" }).stdout || "prova").toBe("prova");
    // i file del repo non sono toccati, e il segnale «sito di prova» non entra mai nel repo
    expect(existsSync("sito/ambiente-sito.php")).toBe(false);
    expect(readFileSync(".gitignore", "utf8")).toContain("sito/ambiente-sito.php");
  });
});

describe("pubblicazione del sito di prova: prima la protezione, poi le pagine", () => {
  const cartella = mkdtempSync(join(tmpdir(), "prova-pub-"));
  const file = preparaCartella("sito", cartella, { utente: "prova", impronta: "$apr1$sale$impronta", percorsoHtpasswd: VALORI.HTPASSWD_PERCORSO! });
  /** FTP finto: ricorda cosa viene caricato, in ordine. */
  function ftpFinto(radice = ["www.sito-di-prova.it"]) {
    const caricati: string[] = [];
    const ftp: Ftp = {
      list: async () => radice.map((name) => ({ name, isDirectory: true })),
      cd: async () => {}, downloadTo: async () => {}, ensureDir: async () => {}, remove: async () => {}, close: () => {},
      uploadFrom: async (_s, a) => { caricati.push(a); },
    };
    return { ftp, caricati };
  }
  /** Sito finto: chiede la password solo dopo che .htaccess e .htpasswd sono stati caricati. */
  const NOSTRA = readFileSync(join(cartella, "index.html"), "utf8");
  const DEL_FORNITORE = "<html><head><title>Sito in costruzione</title></head><body>pagina del fornitore</body></html>";
  /**
   * Sito finto: chiede la password solo dopo che .htaccess e .htpasswd sono stati caricati.
   * inMemoria: per le prime N letture senza password risponde ancora 200 con la pagina vecchia (cache del fornitore).
   * paginaConPassword: che cosa si apre con la password (di norma la nostra pagina).
   */
  const sito = (caricati: string[], o: { senzaProtezione?: number; robots?: string | null; inMemoria?: number; paginaConPassword?: string } = {}): Leggi => {
    let vecchie = o.inMemoria ?? 0;
    return async (url, accesso) => {
      const protetto = caricati.includes("/www.sito-di-prova.it/.htaccess") && caricati.includes("/www.sito-di-prova.it/.htpasswd");
      if (o.senzaProtezione) return { stato: o.senzaProtezione, robots: null };
      if (!protetto) return { stato: 200, robots: null };
      if (url.endsWith("/.htpasswd")) return { stato: 403, robots: null };
      if (!accesso && vecchie > 0) { vecchie--; return { stato: 200, robots: null, corpo: DEL_FORNITORE }; }
      return accesso ? { stato: 200, robots: o.robots === undefined ? "noindex, nofollow, noarchive" : o.robots, corpo: o.paginaConPassword ?? NOSTRA } : { stato: 401, robots: null };
    };
  };
  const pubblica = (valori: Valori, f: ReturnType<typeof ftpFinto>, leggi: Leggi, attese: number[] = []) =>
    pubblicaProva({ valori, cartella, file, ftp: f.ftp, leggi, log: () => {}, aspetta: async (ms) => { attese.push(ms); } });

  it("tutto a posto: protezione per prima, poi tutte le pagine, nella cartella del sito di prova", async () => {
    const f = ftpFinto();
    expect(await pubblica(VALORI, f, sito(f.caricati))).toBe(file.length - PROTEZIONE.length);
    expect(f.caricati.slice(0, 3)).toEqual(PROTEZIONE.map((p) => `/www.sito-di-prova.it/${p}`));
    expect(f.caricati).toContain("/www.sito-di-prova.it/pagamento.html");
    expect(f.caricati.every((p) => p.startsWith("/www.sito-di-prova.it/"))).toBe(true);
  });
  it("manca un valore: non si collega nemmeno al server", async () => {
    const f = ftpFinto();
    await expect(pubblica({ ...VALORI, FTP_CARTELLA: undefined }, f, sito(f.caricati))).rejects.toThrow(/manca la variabile FTP_CARTELLA/);
    await expect(pubblica({ ...VALORI, RAMO: "main" }, f, sito(f.caricati))).rejects.toThrow(ProvaBloccata);
    expect(f.caricati).toEqual([]);
  });
  it("lo spazio FTP è quello di produzione (segreti mancanti nell'ambiente «prova»): non carica nulla", async () => {
    const f = ftpFinto(["www.asteonlineitalia.it", "logs"]);
    await expect(pubblica(VALORI, f, sito(f.caricati))).rejects.toThrow(/è quello di PRODUZIONE\. Non ho caricato nulla/);
    expect(f.caricati).toEqual([]);
  });
  it("il sito non chiede la password dopo aver caricato la protezione: le pagine NON vengono caricate", async () => {
    for (const stato of [200, 500, 404]) {
      const f = ftpFinto();
      await expect(pubblica(VALORI, f, sito(f.caricati, { senzaProtezione: stato }))).rejects.toThrow(new RegExp(`risponde ${stato} invece di 401`));
      expect(f.caricati).toEqual(PROTEZIONE.map((p) => `/www.sito-di-prova.it/${p}`));
    }
  });
  it("il server non manda l'intestazione noindex: il lavoro fallisce e lo dice", async () => {
    const f = ftpFinto();
    await expect(pubblica(VALORI, f, sito(f.caricati, { robots: null }))).rejects.toThrow(/X-Robots-Tag/);
  });
  it("pagina vecchia in memoria dal fornitore: riprova a distanza, e quando arriva il 401 pubblica", async () => {
    const f = ftpFinto(), attese: number[] = [];
    expect(await pubblica(VALORI, f, sito(f.caricati, { inMemoria: 3 }), attese)).toBe(file.length - PROTEZIONE.length);
    expect(attese).toEqual([PAUSA_PASSWORD_MS, PAUSA_PASSWORD_MS, PAUSA_PASSWORD_MS]);
    expect(f.caricati).toContain("/www.sito-di-prova.it/index.html");
  });
  it("il 200 non passa mai: dopo tutti i tentativi si ferma, e le pagine NON vengono caricate", async () => {
    const f = ftpFinto(), attese: number[] = [];
    await expect(pubblica(VALORI, f, sito(f.caricati, { inMemoria: 99 }), attese)).rejects.toThrow(/risponde 200 invece di 401[\s\S]*HiSpeed Cache/);
    expect(attese).toHaveLength(TENTATIVI_PASSWORD - 1);
    expect(f.caricati).toEqual(PROTEZIONE.map((p) => `/www.sito-di-prova.it/${p}`));
    // un errore del server (500, 404) non è una pagina in memoria: si ferma subito, senza aspettare
    const g = ftpFinto(), nessuna: number[] = [];
    await expect(pubblica(VALORI, g, sito(g.caricati, { senzaProtezione: 500 }), nessuna)).rejects.toThrow(/risponde 500/);
    expect(nessuna).toEqual([]);
  });
  it("con la password si apre la pagina del fornitore invece della nostra: il lavoro fallisce e lo dice", async () => {
    const f = ftpFinto();
    await expect(pubblica(VALORI, f, sito(f.caricati, { paginaConPassword: DEL_FORNITORE }))).rejects.toThrow(/apre un'altra pagina \(«Sito in costruzione»\) invece della nostra/);
    const g = ftpFinto();
    await expect(pubblica(VALORI, g, sito(g.caricati, { paginaConPassword: "" }))).rejects.toThrow(/invece della nostra/);
  });
});

describe("verifica finale: con la password si apre, senza password resta chiuso anche subito dopo", () => {
  const INDIRIZZI = [
    { percorso: "", nome: "pagina principale", nostro: (c: string) => c.includes("nostra") },
    { percorso: "dati/indice.json", nome: "indice delle aste", nostro: (c: string) => c.includes("aste") },
    { percorso: "assets/share.jpg", nome: "immagine" },
  ];
  const CORPI: Record<string, string> = { "": "la nostra pagina", "dati/indice.json": '{"aste":[1]}', "assets/share.jpg": "…" };
  const percorso = (url: string) => url.replace("https://www.sito-di-prova.it/", "");
  const verifica = (leggi: Leggi) => verificaChiusura({ valori: VALORI, indirizzi: INDIRIZZI, leggi, aspetta: async () => {} });

  it("sito chiuso bene: tutte le righe a posto, e ogni indirizzo è chiesto prima con e poi senza password", async () => {
    const ordine: string[] = [];
    const righe = await verifica(async (url, accesso) => {
      ordine.push(`${accesso ? "con" : "senza"} /${percorso(url)}`);
      return accesso ? { stato: 200, robots: null, corpo: CORPI[percorso(url)] } : { stato: 401, robots: null };
    });
    expect(righe).toHaveLength(3);
    expect(righe.every((r) => r.startsWith("✓") && r.endsWith("con la password 200, senza password 401"))).toBe(true);
    expect(ordine.slice(0, 4)).toEqual(["con /", "senza /", "senza /", "senza /"]);
    expect(JSON.stringify(righe)).not.toContain(VALORI.PROVA_PASSWORD);
  });
  it("il fornitore tiene in memoria ciò che ha dato a chi aveva la password: stop, con l'indirizzo aperto", async () => {
    const aperti = new Set<string>();
    const colabrodo: Leggi = async (url, accesso) => {
      if (accesso) { aperti.add(url); return { stato: 200, robots: null, corpo: CORPI[percorso(url)] }; }
      return aperti.has(url) && url.endsWith("indice.json") ? { stato: 200, robots: null, corpo: CORPI["dati/indice.json"] } : { stato: 401, robots: null };
    };
    await expect(verifica(colabrodo)).rejects.toThrow(/indice delle aste \(\/dati\/indice\.json\): SENZA password risponde 200 invece di 401/);
    await expect(verifica(colabrodo)).rejects.toThrow(ProvaBloccata);
  });
  it("aperto solo alla seconda lettura senza password: lo vede lo stesso", async () => {
    let letture = 0;
    await expect(verifica(async (url, accesso) => {
      if (accesso) return { stato: 200, robots: null, corpo: CORPI[percorso(url)] };
      return ++letture === 2 ? { stato: 200, robots: null } : { stato: 401, robots: null };
    })).rejects.toThrow(/pagina principale \(\/\): SENZA password risponde 200/);
  });
  it("con la password non si apre, o si apre un'altra cosa: stop", async () => {
    await expect(verifica(async (_u, accesso) => (accesso ? { stato: 404, robots: null } : { stato: 401, robots: null }))).rejects.toThrow(/con la password risponde 404 invece di 200/);
    await expect(verifica(async (_u, accesso) => (accesso ? { stato: 200, robots: null, corpo: "Sito in costruzione" } : { stato: 401, robots: null })))
      .rejects.toThrow(/pagina principale \(\/\): con la password si apre, ma non è il contenuto atteso/);
  });
  it("i due file di impostazioni creati a mano: il lavoro non li carica mai, e la verifica dice se ci sono", () => {
    expect(IMPOSTAZIONI_A_MANO).toEqual(["impostazioni-coda.php", "impostazioni-consulenza.php"]);
    const d = mkdtempSync(join(tmpdir(), "prova-imp-"));
    const caricati = preparaCartella("sito", d, { utente: "prova", impronta: "$apr1$sale$impronta", percorsoHtpasswd: VALORI.HTPASSWD_PERCORSO! });
    for (const f of IMPOSTAZIONI_A_MANO) expect([f, caricati.includes(f), existsSync(join(d, f))]).toEqual([f, false, false]);
    expect(readFileSync("src/sito/prova.ts", "utf8")).not.toMatch(/ftp\.remove\(/); // la pubblicazione di prova non cancella nulla dal server
    expect(rigaImpostazioni("impostazioni-coda.php", 200)).toBe("✓ impostazioni-coda.php: presente sul server");
    expect(rigaImpostazioni("impostazioni-coda.php", 404)).toMatch(/^⚠️ impostazioni-coda\.php: NON c'è sul server/);
    expect(rigaImpostazioni("impostazioni-coda.php", 500)).toMatch(/risponde 500/);
  });
  it("il comando gira solo nell'ambiente «prova», ed è l'ultimo passo del workflow", () => {
    const r = spawnSync("npx", ["tsx", "scripts/verifica-prova.ts"], { env: { ...process.env, AMBIENTE: "produzione", SITO_URL: "", PROVA_UTENTE: "", PROVA_PASSWORD: "" }, encoding: "utf8" });
    expect([r.status, /Gira solo nell'ambiente «prova»/.test(r.stderr)]).toEqual([1, true]);
    const y = readFileSync(".github/workflows/prova.yml", "utf8");
    expect(y.indexOf("npm run prova:verifica")).toBeGreaterThan(y.indexOf("npm run sito:esporta"));
    expect(y.trimEnd().endsWith("run: npm run prova:verifica")).toBe(true);
  }, 60000);
});

describe("scripts/controllo-ambiente.sh per l'ambiente «prova»", () => {
  const TUTTO = { AMBIENTE: "prova", RAMO: "prova", HA_DATABASE_URL: "true", HA_FTP_HOST: "true", HA_FTP_UTENTE: "true", HA_FTP_PASSWORD: "true", HA_PROVA_PASSWORD: "true",
    FTP_CARTELLA: "/www.sito-di-prova.it", SITO_URL: "https://www.sito-di-prova.it", PROVA_UTENTE: "prova", HTPASSWD_PERCORSO: "/web/htdocs/www.sito-di-prova.it/home/.htpasswd" };
  const lancia = (argomenti: string[], env: Record<string, string>) => {
    const r = spawnSync("bash", ["scripts/controllo-ambiente.sh", ...argomenti], { encoding: "utf8", env: { PATH: process.env.PATH ?? "", ...env } });
    return { codice: r.status, uscita: r.stdout + r.stderr };
  };
  const ARGOMENTI = ["prova", "database", "ftp", "sito"];
  it("tutto a posto: passa", () => expect(lancia(ARGOMENTI, TUTTO)).toMatchObject({ codice: 0 }));
  it("ogni valore è obbligatorio: se manca, stop con il suo nome", () => {
    for (const nome of Object.keys(TUTTO)) {
      const r = lancia(ARGOMENTI, Object.fromEntries(Object.entries(TUTTO).filter(([k]) => k !== nome)));
      expect([nome, r.codice]).toEqual([nome, 1]);
      expect(r.uscita).toContain(nome === "RAMO" ? "il ramo è «»" : nome.replace(/^HA_/, ""));
      expect(r.uscita).toContain("Settings → Environments → prova");
    }
  });
  it("da main, o con i valori di produzione: stop", () => {
    expect(lancia(ARGOMENTI, { ...TUTTO, RAMO: "main" }).uscita).toContain("solo dal ramo «prova», mai da main");
    expect(lancia(ARGOMENTI, { ...TUTTO, FTP_CARTELLA: "/www.asteonlineitalia.it" }).uscita).toContain("FTP_CARTELLA è un valore di PRODUZIONE");
    expect(lancia(ARGOMENTI, { ...TUTTO, SITO_URL: "https://www.asteonlineitalia.it" }).uscita).toContain("SITO_URL è un valore di PRODUZIONE");
    expect(lancia(ARGOMENTI, { ...TUTTO, AMBIENTE: "produzione" }).codice).toBe(1);
  });
  it("la produzione non cambia: non chiede il ramo e non accetta il controllo «sito»", () => {
    const produzione = { AMBIENTE: "produzione", HA_DATABASE_URL: "true", HA_FTP_HOST: "true", HA_FTP_UTENTE: "true", HA_FTP_PASSWORD: "true", FTP_CARTELLA: "/www.asteonlineitalia.it" };
    expect(lancia(["produzione", "database", "ftp"], produzione).codice).toBe(0);
    expect(lancia(["produzione", "sito"], { ...TUTTO, AMBIENTE: "produzione" }).uscita).toContain("vale solo per l'ambiente «prova»");
  });
});

describe("workflow «Sito di prova»", () => {
  const y = readFileSync(".github/workflows/prova.yml", "utf8");
  it("parte solo dal ramo «prova» o a mano, mai a orario; due lavori, tutti e due nell'ambiente «prova»", () => {
    expect(y).toMatch(/^on:\n  push:\n    branches: \[prova\]\n  workflow_dispatch:/m);
    expect(y.replace(/#.*$/gm, "")).not.toMatch(/schedule|cron|main/);
    expect([...y.matchAll(/^    environment: (\S+)$/gm)].map((m) => m[1])).toEqual(["prova", "prova"]);
    expect(y).toMatch(/RAMO: \$\{\{ github\.ref_name \}\}/);
  });
  it("la sola verifica parte solo a mano, è la scelta predefinita e non scrive nulla (Daniele, 29/12/2026)", () => {
    expect(y).toMatch(/options: \[verifica, pubblica\]\n        default: verifica/);
    const verifica = y.slice(y.indexOf("\n  verifica:"), y.indexOf("\n  prova:"));
    expect(verifica).toContain("if: github.event_name == 'workflow_dispatch' && inputs.azione == 'verifica'");
    expect(verifica).toContain("run: bash scripts/controllo-ambiente.sh prova database ftp");
    expect(verifica).toContain("run: npm run db:ambiente -- prova\n");
    expect(verifica).toContain("run: npm run prova:accessi");
    expect(verifica).not.toMatch(/--prepara|db:migra|prova:pubblica|prova:riempi|sito:esporta|ritorno|PROVA_PASSWORD/);
    // la pubblicazione: con un aggiornamento del ramo, oppure a mano solo scegliendo «pubblica»
    expect(y.slice(y.indexOf("\n  prova:"))).toContain("if: github.event_name == 'push' || inputs.azione == 'pubblica'");
    const script = readFileSync("scripts/verifica-accessi-prova.ts", "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    expect(script).not.toMatch(/upload|remove|rename|ensureDir|clearWorkingDir|\.send\(|\$\{\s*(?:FTP_UTENTE|FTP_PASSWORD|FTP_HOST|e\b|String\(e)/);
    expect(script).toContain('AMBIENTE !== "prova"');
  });
  it("comincia con il controllo dell'ambiente, e controlla il database prima di scriverci", () => {
    const passi = [...y.matchAll(/^      - (?:name: (.*)|uses: (\S+)|run: (.*))$/gm)].map((m) => m[1] ?? m[2] ?? m[3]);
    expect(passi.slice(0, 2)).toEqual(["actions/checkout@v4", "Controllo dell'ambiente"]);
    expect(y).toContain("run: bash scripts/controllo-ambiente.sh prova database ftp sito");
    const [controllo, migrazioni, pubblica, dati] = ["npm run db:ambiente -- prova --prepara", "npm run db:migra", "npm run prova:pubblica", "npm run sito:esporta"].map((t) => y.indexOf(t));
    expect(controllo).toBeGreaterThan(0);
    expect([controllo < migrazioni, migrazioni < pubblica, pubblica < dati]).toEqual([true, true, true]);
  });
  it("usa solo i valori dell'ambiente «prova» dichiarati in testa al file, e nessun valore fisso al loro posto", () => {
    const segreti = [...new Set([...y.matchAll(/secrets\.([A-Z_]+)/g)].map((m) => m[1]))].sort();
    const variabili = [...new Set([...y.matchAll(/vars\.([A-Z_]+)/g)].map((m) => m[1]))].sort();
    expect(segreti).toEqual(["DATABASE_URL", "FTP_HOST", "FTP_PASSWORD", "FTP_UTENTE", "PROVA_PASSWORD"]);
    expect(variabili).toEqual(["AMBIENTE", "FTP_CARTELLA", "HTPASSWD_PERCORSO", "PROVA_UTENTE", "SITO_URL"]);
    expect(y).not.toMatch(/\|\|\s*'/); // nessun «valore || ripiego»
    expect(y).not.toMatch(/asteonlineitalia|aoi-prova/);
  });
  it("gli altri workflow non usano l'ambiente «prova» né il ramo «prova»", () => {
    for (const f of readdirSync(".github/workflows").filter((f) => f.endsWith(".yml") && f !== "prova.yml"))
      expect([f, /environment: prova|branches: \[prova\]|controllo-ambiente\.sh prova|vars\.(SITO_URL|PROVA_UTENTE|HTPASSWD_PERCORSO)|secrets\.PROVA_PASSWORD/.test(readFileSync(join(".github/workflows", f), "utf8"))]).toEqual([f, false]);
  });
});

const HA_PHP = spawnSync("php", ["-v"]).status === 0;
describe.skipIf(!HA_PHP)("PHP: le impostazioni devono essere dell'ambiente del sito", () => {
  let finto: Server, vero: ChildProcess, prova: ChildProcess;
  const porte = { vero: 0, prova: 0 };
  const chiamate: { url?: string; ambiente: unknown }[] = [];
  const d = mkdtempSync(join(tmpdir(), "php-ambiente-"));
  const imp = join(d, "impostazioni-coda.php"), impConsulenza = join(d, "impostazioni-consulenza.php");
  const scrivi = (righe: string) => writeFileSync(imp, `<?php return ['supabase_url' => 'http://127.0.0.1:${(finto.address() as any).port}', 'anon_key' => 'chiave-anon', 'cartella_limiti' => '${d}', ${righe}];`);
  const scriviConsulenza = (righe: string) => writeFileSync(impConsulenza, `<?php return ['destinatario' => 'test@esempio.it', 'mittente' => 'test@esempio.it', 'modo' => 'file', 'file_prova' => '${join(d, "consulenze.txt")}', 'cartella_limiti' => '${d}', ${righe}];`);

  beforeAll(async () => {
    finto = createServer((req, res) => {
      req.on("data", () => {});
      req.on("end", () => {
        chiamate.push({ url: req.url, ambiente: req.headers["x-aoi-ambiente"] });
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ ok: true, codice: "a".repeat(32) }));
      });
    });
    await new Promise<void>((ok) => finto.listen(0, "127.0.0.1", () => ok()));
    // il sito di prova: gli stessi file, più il segnale che carica il workflow
    const sitoProva = join(d, "sito-prova");
    cpSync("sito", sitoProva, { recursive: true, filter: (f) => !f.includes("/dati") });
    writeFileSync(join(sitoProva, "ambiente-sito.php"), "<?php\nreturn 'prova';\n");
    const avvia = (cartella: string) => {
      const porta = 20000 + Math.floor(Math.random() * 20000);
      return { porta, processo: spawn("php", ["-S", `127.0.0.1:${porta}`, "-t", cartella], { env: { ...process.env, ANALISI_IMPOSTAZIONI: imp, CONSULENZA_IMPOSTAZIONI: impConsulenza }, stdio: "ignore" }) };
    };
    ({ porta: porte.vero, processo: vero } = avvia("sito"));
    ({ porta: porte.prova, processo: prova } = avvia(sitoProva));
    for (const p of [porte.vero, porte.prova])
      for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${p}/libro.html`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  }, 30000);
  afterAll(() => { vero?.kill(); prova?.kill(); finto?.close(); });

  const invia = async (sito: "vero" | "prova", pagina: string, campi: Record<string, string>) => {
    chiamate.length = 0;
    const r = await fetch(`http://127.0.0.1:${porte[sito]}/${pagina}`, { method: "POST", body: new URLSearchParams({ secondi: "9", sito_web: "", ...campi }) });
    return { http: r.status, j: await r.json() as any };
  };
  const MODULI: [string, Record<string, string>, string][] = [
    ["iscrizione.php", { lista: "ebook", nome: "Mario", email: "mario@esempio.it", consenso: "1" }, "/rest/v1/rpc/contatto_iscrivi"],
    ["analizza.php", { link: "https://www.immobiliare.it/annunci/123456/", email: "mario@esempio.it", consenso_scheda: "1", contatto: "0" }, "/rest/v1/rpc/richiesta_crea"],
    ["pagamento.php", { email: "mario@esempio.it", prodotto: "10", consenso_recesso: "1", codice_promo: "PROVA" }, "/rest/v1/rpc/pagamento_crea"],
  ];

  it("sito di prova con le impostazioni di prova: funziona e dichiara «prova» al database", async () => {
    scrivi("'ambiente' => 'prova', 'sale_ip' => 'sale-di-prova'");
    for (const [pagina, campi, funzione] of MODULI) {
      const r = await invia("prova", pagina, campi);
      expect([pagina, r.http]).toEqual([pagina, 200]);
      expect([pagina, chiamate.filter((c) => c.url === funzione).map((c) => c.ambiente)]).toEqual([pagina, ["prova"]]);
    }
  });
  it("sito di prova con le impostazioni di produzione (file copiato): si ferma e non chiama nessun database", async () => {
    for (const righe of ["'sale_ip' => 'sale'", "'ambiente' => 'produzione', 'sale_ip' => 'sale'"]) {
      scrivi(righe);
      for (const [pagina, campi] of MODULI) {
        const r = await invia("prova", pagina, campi);
        expect([righe, pagina, r.http, r.j.ok]).toEqual([righe, pagina, 500, false]);
        expect(r.j.errore).toContain("Sito «prova»: le impostazioni sono di un altro ambiente o incomplete");
        expect(chiamate).toEqual([]);
      }
    }
  });
  it("sito di prova senza il sale dell'impronta IP: si ferma (nessun valore di ripiego)", async () => {
    scrivi("'ambiente' => 'prova'");
    const r = await invia("prova", "iscrizione.php", MODULI[0][1]);
    expect([r.http, chiamate]).toEqual([500, []]);
  });
  it("sito vero: funziona come prima senza la riga 'ambiente', e dichiara «produzione» al database", async () => {
    for (const righe of ["'sale_ip' => 'sale'", "'ambiente' => 'produzione'"]) {
      scrivi(righe);
      for (const [pagina, campi, funzione] of MODULI) {
        const r = await invia("vero", pagina, campi);
        expect([righe, pagina, r.http]).toEqual([righe, pagina, 200]);
        expect([pagina, chiamate.filter((c) => c.url === funzione).map((c) => c.ambiente)]).toEqual([pagina, ["produzione"]]);
      }
    }
  });
  it("sito vero con le impostazioni di prova: si ferma e non chiama nessun database", async () => {
    scrivi("'ambiente' => 'prova', 'sale_ip' => 'sale'");
    for (const [pagina, campi] of MODULI) {
      const r = await invia("vero", pagina, campi);
      expect([pagina, r.http, chiamate]).toEqual([pagina, 500, []]);
    }
  });
  it("modulo della consulenza: sul sito di prova accetta solo impostazioni di prova", async () => {
    const campi = { nome: "Mario Rossi", email: "mario@esempio.it", telefono: "3331234567", messaggio: "Vorrei una consulenza su un'asta.", consenso: "1", privacy: "1" };
    scriviConsulenza("'ambiente' => 'produzione'");
    const no = await invia("prova", "richiesta.php", campi);
    expect([no.http, no.j.errore]).toEqual([500, "Sito «prova»: le impostazioni sono di un altro ambiente o incomplete. Nessun dato è stato inviato."]);
    expect(existsSync(join(d, "consulenze.txt"))).toBe(false);
    scriviConsulenza("'ambiente' => 'prova'");
    expect((await invia("vero", "richiesta.php", campi)).http).toBe(500);
    expect(existsSync(join(d, "consulenze.txt"))).toBe(false);
  });
  it("disiscrizione: sul sito di prova con impostazioni di produzione non chiama il database", async () => {
    scrivi("'sale_ip' => 'sale'");
    chiamate.length = 0;
    await fetch(`http://127.0.0.1:${porte.prova}/disiscrizione.php?t=11111111-2222-3333-4444-555555555555`, { method: "POST", body: new URLSearchParams({ conferma: "1" }) });
    expect(chiamate).toEqual([]);
    scrivi("'ambiente' => 'prova', 'sale_ip' => 'sale'");
    await fetch(`http://127.0.0.1:${porte.prova}/disiscrizione.php?t=11111111-2222-3333-4444-555555555555`, { method: "POST", body: new URLSearchParams({ conferma: "1" }) });
    expect(chiamate.map((c) => [c.url, c.ambiente])).toEqual([["/rest/v1/rpc/contatto_disiscrivi", "prova"]]);
  });
});
