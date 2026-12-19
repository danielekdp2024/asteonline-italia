/**
 * Archivio interno dei portali (Daniele, 19/12/2026): foto di astalegale, Aste Giudiziarie e Fallco solo per uso
 * interno, mai in Supabase né sul sito; registro delle autorizzazioni; cancellazione per portale; cortesia
 * (8 s, 1.500 al giorno, niente 01:00–06:30); stop al primo blocco; solo aste SENZA foto PVP, tutte le foto.
 */
import { PGlite } from "@electric-sql/pglite";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { DestinazioneDisco, RX_SCHEDA } from "../src/archivio/archivio.js";
import { Cortesia, FermoRegola, inFermo } from "../src/archivio/cortesia.js";
import { ArchivioDb } from "../src/archivio/db.js";
import { Bloccato, controllaBlocco, salvaAstaHttp, type Lettore } from "../src/archivio/portali-http.js";
import { Repo } from "../src/db/repo.js";
import { SUPABASE_FINTO } from "./supabase-finto.js";

const jpg = (w: number, h = Math.round(w * 0.75)) => sharp({ create: { width: w, height: h, channels: 3, background: "#888" } }).jpeg().toBuffer();
const html = (s: string) => ({ status: 200, corpo: Buffer.from(s), tipo: "text/html; charset=utf-8" });

/** Orologio finto: dormi() fa avanzare il tempo, così si vede la pausa. */
function orologio(inizio = Date.parse("2026-12-19T10:00:00Z")) {
  let t = inizio;
  const attese: number[] = [];
  return { adesso: () => t, dormi: async (ms: number) => { attese.push(ms); t += ms; }, avanza: (ms: number) => { t += ms; }, attese, imposta: (x: number) => { t = x; } };
}

describe("database dell'archivio", () => {
  it("primo avvio: tutti spenti, autorizzazioni «in attesa» senza data, regole di Daniele", () => {
    const db = new ArchivioDb(":memory:");
    for (const p of ["astalegale.net", "astegiudiziarie.it", "fallcoaste.it"] as const) {
      expect(db.portale(p).acceso).toBe(0);
      expect(db.autorizzazione(p)).toMatchObject({ stato: "in_attesa", data_richiesta: null });
    }
    expect(db.portale("astegiudiziarie.it")).toMatchObject({ pausa_s: 8, tetto_giorno: 1500, fermo_da: "01:00", fermo_a: "06:30" });
    expect(db.portale("fallcoaste.it")).toMatchObject({ pausa_s: 8, tetto_giorno: 1500 });
  });
  it("autorizzazione: storia con data; «negata» spegne il portale e non si riaccende", () => {
    const db = new ArchivioDb(":memory:");
    db.accendi("fallcoaste.it", "prova");
    db.segnaAutorizzazione("fallcoaste.it", "in_attesa", "2026-12-18", "PEC inviata");
    expect(db.autorizzazione("fallcoaste.it")).toMatchObject({ stato: "in_attesa", data_richiesta: "2026-12-18" });
    db.segnaAutorizzazione("fallcoaste.it", "negata", null, "risposta di Fallco");
    expect(db.autorizzazione("fallcoaste.it")).toMatchObject({ stato: "negata", data_richiesta: "2026-12-18" });
    expect(db.portale("fallcoaste.it").acceso).toBe(0);
    expect(() => db.accendi("fallcoaste.it", "di nuovo")).toThrow(/negata/);
    expect(db.storiaAutorizzazioni("fallcoaste.it").map((x) => x.stato)).toEqual(["in_attesa", "in_attesa", "negata"]);
    expect(() => db.segnaAutorizzazione("fallcoaste.it", "concessa", "18/12/2026", null)).toThrow(/AAAA-MM-GG/);
  });
  it("aste fatte: con foto sempre; senza galleria o solo piccole per 14 giorni; errori per un giorno", () => {
    const db = new ArchivioDb(":memory:");
    const v = (id: number, esito: string, giorni: number) => {
      db.segnaVisita({ portale: "fallcoaste.it", id_annuncio: id, url: "u", esito, foto: 0, piccole: 0, planimetrie: 0 });
      db.db.prepare("update visite set controllato_il = datetime('now', ?) where id_annuncio = ?").run(`-${giorni} days`, id);
    };
    v(1, "con_foto", 100);
    v(2, "senza_foto", 10);
    v(3, "senza_foto", 15);
    v(4, "solo_foto_piccole", 15);
    v(5, "errore", 0);
    v(6, "errore", 2);
    expect([...db.asteFatte("fallcoaste.it")].sort()).toEqual([1, 2, 5]);
  });
});

describe("cortesia: una richiesta alla volta, 8 s, tetto, fascia", () => {
  it("fascia di fermo, anche a cavallo della mezzanotte", () => {
    expect(inFermo("01:00", "06:30", "03:00")).toBe(true);
    expect(inFermo("01:00", "06:30", "06:30")).toBe(false);
    expect(inFermo("23:00", "07:00", "00:30")).toBe(true);
    expect(inFermo(null, null, "03:00")).toBe(false);
  });
  it("spento, in fascia o al tetto: niente richieste", async () => {
    const db = new ArchivioDb(":memory:");
    const o = orologio(Date.parse("2026-12-19T10:00:00Z"));
    const c = new Cortesia(db, "astegiudiziarie.it", o.adesso, o.dormi, () => 0);
    expect(c.puo()).toMatchObject({ puo: false, motivo: expect.stringMatching(/spento/) });
    db.accendi("astegiudiziarie.it", "prova");
    expect(c.puo().puo).toBe(true);
    o.imposta(Date.parse("2026-12-19T02:00:00Z")); // 03:00 a Roma
    expect(c.puo()).toMatchObject({ puo: false, motivo: expect.stringMatching(/fascia/) });
    await expect(c.richiesta(async () => 1)).rejects.toBeInstanceOf(FermoRegola);
    o.imposta(Date.parse("2026-12-19T10:00:00Z"));
    db.db.prepare("update portali set tetto_giorno = 2 where portale = 'astegiudiziarie.it'").run();
    await c.richiesta(async () => 1);
    await c.richiesta(async () => 1);
    expect(c.puo()).toMatchObject({ puo: false, motivo: expect.stringMatching(/tetto/), richieste: 2 });
  });
  it("almeno 8 s fra due richieste; ogni richiesta conta; il contatore riparte il giorno dopo", async () => {
    const db = new ArchivioDb(":memory:");
    db.accendi("fallcoaste.it", "prova");
    const o = orologio();
    const c = new Cortesia(db, "fallcoaste.it", o.adesso, o.dormi, () => 0);
    await c.richiesta(async () => 1);
    o.avanza(3000);
    await c.richiesta(async () => 1);
    expect(o.attese).toEqual([5000]);
    await expect(c.richiesta(async () => { throw new Error("rete"); })).rejects.toThrow("rete");
    expect(c.puo().richieste).toBe(3);
    o.avanza(24 * 3600 * 1000);
    expect(c.puo().richieste).toBe(0);
  });
});

describe("Aste Giudiziarie e Fallco: lettura, tutte le foto, blocchi", () => {
  const URL_AG = "https://www.astegiudiziarie.it/vendita-appartamento-roma-l2345317-p1321772";
  const galleriaAg = (n: number) =>
    Array.from({ length: n }, (_, i) => `<a data-fslightbox="galleryFoto" href="/allegato/foto-casa-${i + 1}.jpg/2345317">x</a>`).join("\n");
  const pronto = () => {
    const db = new ArchivioDb(":memory:");
    db.accendi("astegiudiziarie.it", "prova");
    db.accendi("fallcoaste.it", "prova");
    const o = orologio();
    return { db, o, cort: (p: "astegiudiziarie.it" | "fallcoaste.it") => new Cortesia(db, p, o.adesso, o.dormi, () => 0) };
  };

  it("salva TUTTE le foto della galleria (anche più di 8), segna le piccole, tutto nell'archivio", async () => {
    const { db, cort } = pronto();
    const dir = mkdtempSync(join(tmpdir(), "archivio-"));
    const grande = await jpg(1024);
    const piccola = await jpg(360, 800);
    const chieste: string[] = [];
    const leggi: Lettore = async (u) => {
      chieste.push(u);
      if (u === URL_AG) return html(`<html>${galleriaAg(11)}</html>`);
      return { status: 200, corpo: u.includes("-11.jpg") ? piccola : grande, tipo: "image/jpeg" };
    };
    const e = await salvaAstaHttp("astegiudiziarie.it", { id: 4600001, url: URL_AG, provincia: "RM" }, { db, dest: new DestinazioneDisco(dir), cortesia: cort("astegiudiziarie.it"), leggi });
    expect(e).toMatchObject({ esito: "con_foto", dichiarate: 11, richieste: 12 });
    expect(e.salvati).toHaveLength(11);
    expect(e.salvati.filter((s) => s.piccola)).toHaveLength(1);
    const nomi = readdirSync(join(dir, "astegiudiziarie.it", "RM", "4600001")).sort();
    expect(nomi).toContain("foto-11-piccola.jpg");
    expect(nomi).toContain("foto-10.jpg");
    expect(db.conteggi("astegiudiziarie.it")).toMatchObject({ aste: 1, foto: 11, piccole: 1 });
  });
  it("solo foto piccole → «solo_foto_piccole» (si ricontrolla dopo 14 giorni)", async () => {
    const { db, cort } = pronto();
    const piccola = await jpg(500);
    const leggi: Lettore = async (u) => (u === URL_AG ? html(galleriaAg(2)) : { status: 200, corpo: piccola, tipo: "image/jpeg" });
    const e = await salvaAstaHttp("astegiudiziarie.it", { id: 4600002, url: URL_AG, provincia: "RM" }, { db, dest: new DestinazioneDisco(mkdtempSync(join(tmpdir(), "a-"))), cortesia: cort("astegiudiziarie.it"), leggi });
    expect(e.esito).toBe("solo_foto_piccole");
  });
  it("Fallco: foto della galleria dal CDN, una richiesta per foto", async () => {
    const { db, cort } = pronto();
    const f = (id: number) => `<figure class="item img-container" data-src="https://d1abc.cloudfront.net/1/2/${id}.jpg"></figure>`;
    const img = await jpg(1200);
    const leggi: Lettore = async (u) => (u.includes("fallcoaste.it") ? html(f(11) + f(12) + f(13)) : { status: 200, corpo: img, tipo: "image/jpeg" });
    const e = await salvaAstaHttp("fallcoaste.it", { id: 4600003, url: "https://www.fallcoaste.it/vendita/123", provincia: "RM" }, { db, dest: new DestinazioneDisco(mkdtempSync(join(tmpdir(), "f-"))), cortesia: cort("fallcoaste.it"), leggi });
    expect(e).toMatchObject({ esito: "con_foto", dichiarate: 3, richieste: 4 });
  });
  it("prova (senza destinazione): solo la scheda, una richiesta, nessun file", async () => {
    const { db, cort } = pronto();
    const leggi: Lettore = async () => html(galleriaAg(5));
    const e = await salvaAstaHttp("astegiudiziarie.it", { id: 4600004, url: URL_AG, provincia: "RM" }, { db, dest: null, cortesia: cort("astegiudiziarie.it"), leggi });
    expect(e).toMatchObject({ dichiarate: 5, richieste: 1, salvati: [] });
  });
  it("403, 429, captcha o pagina di verifica: Bloccato (anche al posto di una foto)", async () => {
    expect(() => controllaBlocco({ status: 403, corpo: Buffer.alloc(0), tipo: "" }, "u")).toThrow(Bloccato);
    expect(() => controllaBlocco({ status: 429, corpo: Buffer.alloc(0), tipo: "" }, "u")).toThrow(Bloccato);
    expect(() => controllaBlocco({ status: 401, corpo: Buffer.alloc(0), tipo: "" }, "u")).toThrow(Bloccato);
    expect(() => controllaBlocco(html("<html><title>Just a moment...</title></html>"), "u")).toThrow(Bloccato);
    expect(() => controllaBlocco(html('<div class="g-recaptcha">'), "u")).toThrow(Bloccato);
    expect(() => controllaBlocco(html("<html>scheda normale</html>"), "u")).not.toThrow();
    // Fallco (19/12 sera): ogni scheda carica reCAPTCHA v3 invisibile e lo cita nella privacy, senza bloccare nulla
    const schedaFallco = `<head><script src="https://www.google.com/recaptcha/api.js?render=6Lf"></script>
      <script>RecaptchaManager.setKey("6Lf")</script></head><body><h1>Abitazione in villino</h1>
      <script>window.RecaptchaManager.check("referente_info", function () {})</script>
      <p class="underline">Google reCAPTCHA (Google Inc.)</p></body>`;
    expect(() => controllaBlocco(html(schedaFallco), "u")).not.toThrow();
    expect(() => controllaBlocco(html('<iframe src="https://www.google.com/recaptcha/api2/anchor?k=1"></iframe>'), "u")).toThrow(Bloccato);
    expect(() => controllaBlocco(html('<form><div data-sitekey="x"></div></form>'), "u")).toThrow(Bloccato);
    const { db, cort } = pronto();
    const leggi: Lettore = async (u) => (u === URL_AG ? html(galleriaAg(3)) : html("<html>captcha-delivery</html>"));
    await expect(salvaAstaHttp("astegiudiziarie.it", { id: 4600005, url: URL_AG, provincia: "RM" }, { db, dest: new DestinazioneDisco(mkdtempSync(join(tmpdir(), "b-"))), cortesia: cort("astegiudiziarie.it"), leggi }))
      .rejects.toBeInstanceOf(Bloccato);
  });
  it("scheda sparita (404): non_trovata, nessuna foto", async () => {
    const { db, cort } = pronto();
    const leggi: Lettore = async () => ({ status: 404, corpo: Buffer.from(""), tipo: "text/html" });
    const e = await salvaAstaHttp("astegiudiziarie.it", { id: 4600006, url: URL_AG, provincia: "RM" }, { db, dest: null, cortesia: cort("astegiudiziarie.it"), leggi });
    expect(e.esito).toBe("non_trovata");
  });
});

describe("cancellazione per portale", () => {
  it("toglie file e visite di quel portale, non degli altri", () => {
    const db = new ArchivioDb(":memory:");
    const f = (p: "fallcoaste.it" | "astegiudiziarie.it", url: string) =>
      db.salvaFile({ portale: p, id_annuncio: 1, url, tipo: "foto", formato: "jpg", ordine: 1, piccola: false, byte: 10, sha256: "x", drive_id: "d" });
    f("fallcoaste.it", "a");
    f("fallcoaste.it", "b");
    f("astegiudiziarie.it", "c");
    db.segnaVisita({ portale: "fallcoaste.it", id_annuncio: 1, url: "u", esito: "con_foto", foto: 2, piccole: 0, planimetrie: 0 });
    expect(db.cancellaPortale("fallcoaste.it")).toEqual({ file: 2, visite: 1 });
    expect(db.conteggi("fallcoaste.it").file).toBe(0);
    expect(db.conteggi("astegiudiziarie.it").file).toBe(1);
  });
  it("il comando chiede di scrivere il nome del portale e non parte senza Terminale", () => {
    const cli = readFileSync("src/archivio-cli.ts", "utf8");
    expect(cli).toMatch(/Per confermare scrivi il nome del portale/);
    expect(cli).toMatch(/if \(risposta !== p\)/);
    expect(cli).toMatch(/process\.stdin\.isTTY/);
  });
});

describe("scelta delle aste (Supabase, sola lettura)", () => {
  let db: PGlite;
  const q = async <T = any>(sql: string, params?: unknown[]) => (await db.query<T>(sql, params as any[])).rows as T[];
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(SUPABASE_FINTO);
    for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
    const asta = (id: number, regione: string, giorni: number, url: string, categoria = "residenziale") =>
      q(`insert into aste (id_annuncio, categoria, stato, regione, data_ora_vendita, raw_dettaglio)
         values ($1, $2, 'in_corso', $3, (now() at time zone 'Europe/Rome') + make_interval(days => $4), $5::jsonb)`,
        [id, categoria, regione, giorni, JSON.stringify({ siti: [{ urlInserizione: url }] })]);
    await asta(1, "Lombardia", 5, "https://www.fallcoaste.it/v/1");
    await asta(2, "Lazio", 30, "https://asteivg.fallcoaste.it/v/2");
    await asta(3, "Lazio", 10, "https://www.fallcoaste.it/v/3");
    await asta(4, "Lazio", 1, "https://www.fallcoaste.it/v/4");                   // entro 48 ore
    await asta(5, "Lazio", 10, "https://www.fallcoaste.it/v/5", "beni_mobili");   // non immobile
    await asta(6, "Lazio", 10, "https://www.fallcoaste.it/v/6");                   // ha foto PVP
    await asta(7, "Lazio", 10, "https://www.astegiudiziarie.it/x-l1-p2");           // altro portale
    await asta(8, "Lazio", 12, "https://www.fallcoaste.it/v/8");                   // solo foto Fallco (vecchie): si fa
    await q("insert into immagini (id_annuncio, ordine, url_pvp, drive_file_id, fonte) values (6, 1, 'p', 'd', 'pvp'), (8, 1, 'f', 'd', 'fallco')");
  }, 60000);
  it("solo SENZA foto PVP, immobili, oltre 48 ore; prima il Lazio; dominio del portale (anche sottodomini)", async () => {
    const r = await new Repo(q).astePerArchivio(RX_SCHEDA["fallcoaste.it"]);
    expect(r.map((x) => x.id)).toEqual([3, 8, 2, 1]);
    expect((await new Repo(q).astePerArchivio(RX_SCHEDA["astegiudiziarie.it"])).map((x) => x.id)).toEqual([7]);
  });
});

describe("mai in Supabase né sul sito", () => {
  it("il giro astalegale non scrive più immagini, allegati o fonti_esterne in Supabase", () => {
    const s = readFileSync("src/foto-astalegale.ts", "utf8");
    expect(s).not.toMatch(/salvaImmagineEsterna|salvaAllegatoEsterno|segnaFonteEsterna/);
    expect(s).toMatch(/salvaNellArchivio/);
    expect(s).not.toMatch(/FOTO_PER_ASTA_AL/);
  });
  it("il vecchio giro di Aste Giudiziarie è dismesso e la fase Fallco della raccolta è spenta per default", () => {
    expect(readFileSync("src/foto-ag.ts", "utf8")).toMatch(/DISMESSO/);
    expect(readFileSync("src/index.ts", "utf8")).toMatch(/process\.env\.FONTI_MAX \|\| 0/);
  });
  it("l'archivio non importa nulla che scriva in Supabase", () => {
    for (const f of ["src/archivio/db.ts", "src/archivio/archivio.ts", "src/archivio/portali-http.ts", "src/archivio/cortesia.ts"]) {
      expect(readFileSync(f, "utf8")).not.toMatch(/insert into (immagini|allegati|fonti_esterne)|connettiPostgres/);
    }
  });
});
