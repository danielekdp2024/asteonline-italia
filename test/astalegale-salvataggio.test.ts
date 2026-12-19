/**
 * Salvataggio vero delle foto astalegale (Daniele, 19/12/2026), migrazione 0027 e regole pure:
 * - immagini.tipo 'foto' | 'planimetria' (le planimetrie mai nella galleria);
 * - portali_esterni: fascia oraria (vuota = H24), tetto del giorno (contano tutte le richieste), precedenza ai clienti;
 * - selezione delle aste: prima il Lazio, solo vendite oltre 48 ore, ricontrollo dopo 14 giorni;
 * - foto «piccole» (0028): sotto gli 800 px, salvate ma mai nella galleria; da sole valgono come «senza foto»;
 * - tipo del file dai primi byte (immagine o PDF), blocco o sessione caduta al posto del file.
 * Postgres reale (PGlite) con tutte le migrazioni.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Repo } from "../src/db/repo.js";
import { ePiccolaAl, esitoFile, FOTO_PER_ASTA_AL, fotoGrande, idFileAl, LARGHEZZA_MIN_AL, ordineFotoAl, ordinePlanimetriaAl, tipoFile } from "../src/fonti/astalegale.js";
import { SUPABASE_FINTO } from "./supabase-finto.js";

let db: PGlite;
const q = async <T = any>(sql: string, params?: unknown[]) => (await db.query<T>(sql, params as any[])).rows as T[];
const P = "astalegale.net";
const lavoro = async () => (await q<{ puo: boolean; motivo: string; richieste_oggi: number; tetto: number | null }>("select * from portale_lavoro($1)", [P]))[0];
/** Quello che fa ogni richiesta (turno.ts): turno, richiesta, portale_fatto. */
const unaRichiesta = () => q("select portale_fatto($1)", [P]);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_FINTO);
  for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
  }
  // la 0027 si può rilanciare
  await db.exec(readFileSync("supabase/migrations/0027_foto_astalegale_salvataggio.sql", "utf8"));
}, 60000);

beforeEach(async () => {
  await db.exec(`delete from richieste_annuncio;
    update portali_esterni set acceso = true, motivo = 'prova', fascia_inizio = null, fascia_fine = null, tetto_giorno = 8000,
      giorno = null, richieste_giorno = 0 where portale = '${P}';`);
});

describe("migrazione 0027", () => {
  it("il numero non si sovrappone: un solo file per numero fra le migrazioni", () => {
    const numeri = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).map((f) => f.slice(0, 4));
    expect(new Set(numeri).size).toBe(numeri.length);
  });
  it("astalegale.net resta spento di default e ha il tetto di 8.000", async () => {
    const d = new PGlite();
    await d.exec(SUPABASE_FINTO);
    for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) await d.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
    const [r] = (await d.query<any>("select acceso, tetto_giorno, fascia_inizio, fascia_fine from portali_esterni where portale = $1", [P])).rows;
    expect(r).toEqual({ acceso: false, tetto_giorno: 8000, fascia_inizio: null, fascia_fine: null });
  }, 60000);
  it("immagini.tipo: 'foto' di default, 'planimetria' ammesso, altro rifiutato", async () => {
    await q("insert into aste (id_annuncio, categoria, stato, data_ora_vendita) values (1, 'residenziale', 'in_corso', now()) on conflict do nothing");
    await q("insert into immagini (id_annuncio, ordine, url_pvp, fonte) values (1, 1, 'x', 'pvp')");
    expect((await q("select tipo from immagini where id_annuncio = 1"))[0].tipo).toBe("foto");
    await q("insert into immagini (id_annuncio, ordine, url_pvp, fonte, tipo) values (1, 2, 'y', 'astalegale', 'planimetria')");
    await expect(q("insert into immagini (id_annuncio, ordine, url_pvp, fonte, tipo) values (1, 3, 'z', 'astalegale', 'perizia')")).rejects.toThrow();
    await q("delete from immagini where id_annuncio = 1");
  });
});

describe("portale_lavoro: interruttore, fascia, tetto, clienti", () => {
  it("acceso, H24, sotto il tetto, coda vuota: si lavora", async () => {
    expect(await lavoro()).toMatchObject({ puo: true, motivo: "ok", richieste_oggi: 0, tetto: 8000 });
  });
  it("spento: non si lavora", async () => {
    await q("update portali_esterni set acceso = false, motivo = 'automatico: blocco' where portale = $1", [P]);
    expect(await lavoro()).toMatchObject({ puo: false });
    expect((await lavoro()).motivo).toMatch(/interruttore spento/);
  });
  it("ogni richiesta conta (trigger), il contatore riparte il giorno dopo", async () => {
    await unaRichiesta();
    await unaRichiesta();
    expect((await lavoro()).richieste_oggi).toBe(2);
    await q("update portali_esterni set giorno = giorno - 1 where portale = $1", [P]);
    expect((await lavoro()).richieste_oggi).toBe(0);      // ieri non conta
    await unaRichiesta();
    expect((await lavoro()).richieste_oggi).toBe(1);      // e il contatore riparte da 1
  });
  it("al tetto il lavoro di fondo si ferma (le richieste continuano a contare)", async () => {
    await q("update portali_esterni set tetto_giorno = 3 where portale = $1", [P]);
    for (let i = 0; i < 3; i++) await unaRichiesta();
    const l = await lavoro();
    expect(l.puo).toBe(false);
    expect(l.motivo).toMatch(/tetto del giorno raggiunto \(3 su 3\)/);
    await unaRichiesta();                                  // una richiesta per un cliente passa e conta
    expect((await lavoro()).richieste_oggi).toBe(4);
    await q("update portali_esterni set tetto_giorno = null where portale = $1", [P]);
    expect((await lavoro()).puo).toBe(true);
  });
  it("clienti in coda o in lavorazione: precedenza ai clienti", async () => {
    for (const stato of ["in_coda", "in_lettura", "in_ricerca_perizia"]) {
      await q("delete from richieste_annuncio");
      await q("insert into richieste_annuncio (link, email, consenso_il, stato) values ('https://pvp.giustizia.it/x', 'a@esempio.it', now(), $1)", [stato]);
      expect(await lavoro()).toMatchObject({ puo: false, motivo: "richieste clienti in coda: precedenza ai clienti" });
    }
    await q("update richieste_annuncio set stato = 'pronta', finita_il = now()");
    expect((await lavoro()).puo).toBe(true);
  });
  it("fascia oraria (ora di Roma), anche a cavallo della mezzanotte", async () => {
    const roma = "(now() at time zone 'Europe/Rome')::time";
    // fascia che comincia fra un'ora e finisce fra due: adesso si è fuori
    await q(`update portali_esterni set fascia_inizio = ${roma} + interval '1 hour', fascia_fine = ${roma} + interval '2 hours' where portale = $1`, [P]);
    expect((await lavoro()).puo).toBe(false);
    expect((await lavoro()).motivo).toMatch(/^fuori fascia \(\d\d:\d\d–\d\d:\d\d\)$/);
    // fascia «al contrario» (inizio dopo la fine): copre la mezzanotte e quindi anche adesso
    await q(`update portali_esterni set fascia_inizio = ${roma} + interval '1 hour', fascia_fine = ${roma} + interval '30 minutes' where portale = $1`, [P]);
    expect((await lavoro()).puo).toBe(true);
    // 00:00–07:00 confrontata con l'ora vera
    await q("update portali_esterni set fascia_inizio = '00:00', fascia_fine = '07:00' where portale = $1", [P]);
    const [{ dentro }] = await q<{ dentro: boolean }>(`select ${roma} < '07:00'::time dentro`);
    expect((await lavoro()).puo).toBe(dentro);
  });
});

describe("selezione delle aste (asteSenzaFotoAstalegale)", () => {
  const siti = (id: number) => JSON.stringify({ siti: [{ urlInserizione: `https://www.astalegale.net/Aste/Detail/P${id}` }] });
  const asta = (id: number, regione: string, giorni: number, categoria = "residenziale") =>
    q(`insert into aste (id_annuncio, categoria, stato, regione, sigla_provincia, data_ora_vendita, raw_dettaglio)
       values ($1, $2, 'in_corso', $3, null, (now() at time zone 'Europe/Rome') + make_interval(days => $4), $5::jsonb)`, [id, categoria, regione, giorni, siti(id)]);
  beforeEach(async () => {
    await db.exec("delete from immagini where id_annuncio >= 900000; delete from fonti_esterne where id_annuncio >= 900000; delete from aste where id_annuncio >= 900000;");
  });
  it("prima il Lazio, poi le altre dalla vendita più vicina; niente vendite entro 48 ore né beni mobili", async () => {
    await asta(900001, "Lombardia", 5);
    await asta(900002, "Lazio", 40);
    await asta(900003, "Marche", 3);
    await asta(900004, "Lazio", 10);
    await asta(900005, "Lazio", 1);                 // entro 48 ore: no
    await asta(900006, "Toscana", 20, "beni_mobili");
    const r = await new Repo(q).asteSenzaFotoAstalegale(50);
    expect(r.map((x) => x.id)).toEqual([900004, 900002, 900003, 900001]);
  });
  it("una planimetria non vale come foto; una foto PVP o astalegale sì", async () => {
    await asta(900011, "Lazio", 10);
    await asta(900012, "Lazio", 11);
    await q("insert into immagini (id_annuncio, ordine, url_pvp, fonte, tipo) values (900011, $1, 'p', 'astalegale', 'planimetria')", [ordinePlanimetriaAl(1)]);
    await q("insert into immagini (id_annuncio, ordine, url_pvp, fonte) values (900012, 5, 'f', 'pvp')");
    expect((await new Repo(q).asteSenzaFotoAstalegale(50)).map((x) => x.id)).toEqual([900011]);
  });
  it("solo foto piccole (0028): l'asta resta da fare; una foto grande basta", async () => {
    await asta(900031, "Lazio", 10);
    await asta(900032, "Lazio", 11);
    await q("insert into immagini (id_annuncio, ordine, url_pvp, fonte, tipo, piccola) values (900031, $1, 'f', 'astalegale', 'foto', true)", [ordineFotoAl(1)]);
    await q("insert into immagini (id_annuncio, ordine, url_pvp, fonte, tipo, piccola) values (900032, $1, 'f', 'astalegale', 'foto', true), (900032, $2, 'g', 'astalegale', 'foto', false)", [ordineFotoAl(1), ordineFotoAl(2)]);
    expect((await new Repo(q).asteSenzaFotoAstalegale(50)).map((x) => x.id)).toEqual([900031]);
  });
  it("senza galleria ('niente') si ricontrolla dopo 14 giorni, non dopo 7", async () => {
    await asta(900021, "Lazio", 30);
    await q("insert into fonti_esterne (id_annuncio, sito, url, esito, perizie, foto, controllato_il) values (900021, 'astalegale', 'u', 'niente', 0, 0, now() - interval '8 days')");
    expect(await new Repo(q).asteSenzaFotoAstalegale(50)).toEqual([]);
    await q("update fonti_esterne set controllato_il = now() - interval '15 days' where id_annuncio = 900021");
    expect((await new Repo(q).asteSenzaFotoAstalegale(50)).map((x) => x.id)).toEqual([900021]);
  });
});

describe("sito: le planimetrie non vanno nella galleria, le foto PVP vincono", () => {
  it("l'esportazione legge solo tipo 'foto' e, se ci sono foto PVP, solo quelle", () => {
    const sql = readFileSync("src/sito/esporta.ts", "utf8");
    expect(sql).toMatch(/i\.tipo = 'foto'/);
    expect(sql).toMatch(/i\.fonte = 'pvp' or not exists \(select 1 from immagini p/);
    expect(sql).toMatch(/i\.tipo = 'foto' and not i\.piccola/);
    expect(sql).toMatch(/p\.tipo = 'foto' and not p\.piccola/);
  });
  it("immagini.piccola (0028): falso di default; salvaImmagineEsterna lo scrive e lo aggiorna", async () => {
    await db.exec("delete from immagini where id_annuncio = 900041; delete from aste where id_annuncio = 900041;");
    await q("insert into aste (id_annuncio, categoria, stato) values (900041, 'residenziale', 'in_corso')");
    const repo = new Repo(q);
    await repo.salvaImmagineEsterna(900041, ordineFotoAl(1), "u1", "d1", "l1", "astalegale");
    await repo.salvaImmagineEsterna(900041, ordineFotoAl(2), "u2", "d2", "l2", "astalegale", "foto", true);
    const r = await q<{ ordine: number; piccola: boolean }>("select ordine, piccola from immagini where id_annuncio = 900041 order by ordine");
    expect(r.map((x) => x.piccola)).toEqual([false, true]);
    await repo.salvaImmagineEsterna(900041, ordineFotoAl(2), "u2", "d2", "l2", "astalegale", "foto", false);
    expect((await q<{ piccola: boolean }>("select piccola from immagini where id_annuncio = 900041 and ordine = $1", [ordineFotoAl(2)]))[0].piccola).toBe(false);
  });
});

describe("foto piccole (Daniele, 19/12)", () => {
  it("sotto gli 800 px o senza misura è piccola; da 800 in su no", () => {
    expect(LARGHEZZA_MIN_AL).toBe(800);
    expect(ePiccolaAl(360)).toBe(true);
    expect(ePiccolaAl(799)).toBe(true);
    expect(ePiccolaAl(undefined)).toBe(true);
    expect(ePiccolaAl(800)).toBe(false);
    expect(ePiccolaAl(2560)).toBe(false);
  });
  it("la versione grande è l'indirizzo senza parametri di misura", () => {
    expect(fotoGrande("https://documents.astalegale.net/images/0/ac8687464b778dd83e6e04e07f75b4f3/2524114-C?w=360&h=360&format=webp&zl=19"))
      .toBe("https://documents.astalegale.net/images/0/ac8687464b778dd83e6e04e07f75b4f3/2524114-C");
  });
});

describe("file letti dalla scheda", () => {
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20)]);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]);
  const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), Buffer.alloc(10)]);
  const pdf = Buffer.from("%PDF-1.7\n1 0 obj\n");
  const html = (corpo: string) => Buffer.from(`<!DOCTYPE html><html><body>${corpo}</body></html>`);

  it("tipo dai primi byte: jpg, png, webp, pdf, html, altro", () => {
    expect([jpg, png, webp, pdf].map(tipoFile)).toEqual(["jpg", "png", "webp", "pdf"]);
    expect(tipoFile(Buffer.concat([Buffer.from("\r\n"), pdf]))).toBe("pdf");   // qualche byte prima di %PDF
    expect(tipoFile(html("ciao"))).toBe("html");
    expect(tipoFile(Buffer.from("PK\x03\x04zip"))).toBe("altro");
  });
  it("blocco e sessione caduta fermano; file tolti o strani si saltano", () => {
    expect(esitoFile(200, jpg)).toEqual({ tipo: "ok", file: "jpg" });
    expect(esitoFile(200, pdf)).toEqual({ tipo: "ok", file: "pdf" });
    expect(esitoFile(429, jpg).tipo).toBe("blocco");
    expect(esitoFile(403, Buffer.alloc(0)).tipo).toBe("blocco");
    expect(esitoFile(200, html("Too many requests, riprova più tardi")).tipo).toBe("blocco");
    expect(esitoFile(200, html('<form action="/account/login"><input type="password"></form>'))).toEqual({ tipo: "senza_sessione" });
    expect(esitoFile(404, Buffer.alloc(0))).toEqual({ tipo: "salta", motivo: "HTTP 404" });
    expect(esitoFile(200, html("pagina qualsiasi")).tipo).toBe("salta");
    expect(esitoFile(200, Buffer.from("boh")).tipo).toBe("salta");
  });
  it("numeri d'ordine e id: foto e planimetrie separate, unici per asta, dentro i limiti", () => {
    expect(FOTO_PER_ASTA_AL).toBe(8);
    expect(ordineFotoAl(8)).toBeLessThan(ordinePlanimetriaAl(1));
    expect(ordinePlanimetriaAl(99)).toBeLessThan(2 ** 31);
    const ids = new Set<number>();
    for (const asta of [4645771, 4655530, 14645771, 4645772]) {
      for (let n = 1; n <= 8; n++) ids.add(idFileAl(asta, ordineFotoAl(n)));
      for (let k = 1; k <= 5; k++) ids.add(idFileAl(asta, ordinePlanimetriaAl(k)));
    }
    expect(ids.size).toBe(4 * 13);
    for (const id of ids) {
      expect(id).toBeLessThan(-1_900_000_000_000);         // lontano dagli id di Fallco (~ -1,8·10^12)
      expect(Number.isSafeInteger(id)).toBe(true);
    }
  });
});
