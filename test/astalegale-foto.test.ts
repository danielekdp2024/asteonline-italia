import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { classificaPagina, eUrlAstalegale, fotoDaCandidati, immaginiDaCandidati, ESTRAI_CANDIDATI, ESTRAI_SCHEDA_AL, dividiSchedaAL, fotoGrande, ePlanimetria, ordineFotoAl, type Candidato } from "../src/fonti/astalegale.js";
import { conTurno, PortaleSpento } from "../src/fonti/turno.js";
import type { Query, Transazione } from "../src/db/repo.js";

const MIGRAZIONE = readFileSync("supabase/migrations/0024_interruttore_astalegale.sql", "utf8");
const SCHEDA = "https://www.astalegale.net/Aste/Dettaglio/B2442280";

async function db() {
  const pg = new PGlite();
  await pg.exec("create role anon; create role authenticated;");
  await pg.exec(MIGRAZIONE);
  const q: Query = async (t, p = []) => (await pg.query(t, p as any[])).rows as any;
  const transazione: Transazione = (fn) => pg.transaction((tx) => fn(async (t, p = []) => (await tx.query(t, p as any[])).rows as any)) as any;
  return { pg, q, transazione };
}

describe("astalegale.net: indirizzi", () => {
  it("solo schede https su www.astalegale.net/Aste/", () => {
    expect(eUrlAstalegale(SCHEDA)).toBe(true);
    expect(eUrlAstalegale("http://www.astalegale.net/Aste/Dettaglio/B1")).toBe(false);
    expect(eUrlAstalegale("https://pvp.astalegale.net/astalegale.svc?wsdl")).toBe(false);
    expect(eUrlAstalegale("https://www.spazioaste.it/Aste/Dettaglio/B2436455")).toBe(false);
    expect(eUrlAstalegale("https://www.astalegale.net.example.com/Aste/Dettaglio/B1")).toBe(false);
  });
});

describe("astalegale.net: blocchi, sessione PRO, schede tolte", () => {
  const base = { status: 200, url: SCHEDA, titolo: "Appartamento", testo: "x".repeat(3000), password: false };
  it("pagina normale", () => expect(classificaPagina(base).tipo).toBe("ok"));
  it("403/429, captcha e uso eccessivo sono blocchi", () => {
    expect(classificaPagina({ ...base, status: 429 }).tipo).toBe("blocco");
    expect(classificaPagina({ ...base, status: 403 }).tipo).toBe("blocco");
    expect(classificaPagina({ ...base, testo: "Completa il reCAPTCHA per continuare" }).tipo).toBe("blocco");
    expect(classificaPagina({ ...base, testo: "Abbiamo rilevato un utilizzo eccessivo del servizio" }).tipo).toBe("blocco");
    expect(classificaPagina({ ...base, testo: "Limite giornaliero di consultazioni raggiunto" }).tipo).toBe("blocco");
    expect(classificaPagina({ ...base, titolo: "Too Many Requests" }).tipo).toBe("blocco");
  });
  it("modulo di accesso = sessione PRO assente (il programma non fa mai l'accesso)", () => {
    expect(classificaPagina({ ...base, password: true }).tipo).toBe("senza_sessione");
    expect(classificaPagina({ ...base, url: "https://www.astalegale.net/Account/Login?ReturnUrl=%2FAste" }).tipo).toBe("senza_sessione");
  });
  it("404 o rimando fuori dalle schede = scheda non trovata", () => {
    expect(classificaPagina({ ...base, status: 404 }).tipo).toBe("non_trovata");
    expect(classificaPagina({ ...base, url: "https://www.astalegale.net/" }).tipo).toBe("non_trovata");
  });
});

describe("astalegale.net: foto tra le immagini della pagina", () => {
  const c = (u: string, x: Partial<Candidato> = {}): Candidato => ({ u, w: 800, h: 600, galleria: false, daLink: false, ...x });
  const D = "https://documents.astalegale.net/images/0/ab/";
  it("tiene le foto della galleria, toglie loghi, icone, svg e miniature, senza doppioni (versione grande)", () => {
    const foto = fotoDaCandidati([
      c("https://www.astalegale.net/img/logo.png"),
      c("https://www.astalegale.net/img/icona.svg"),
      c(D + "2492966-B?w=590&h=360&format=webp&zl=19", { galleria: true }),
      c(D + "2492966-B?w=1600", { galleria: true }),
      c(D + "2492926-B.webp", { galleria: true }),
      c(D + "altra.jpg"),
      c(D + "mini.jpg", { w: 90, h: 60, galleria: true }),
    ]);
    expect(foto).toEqual([D + "2492966-B", D + "2492926-B.webp"]);
  });
  it("senza galleria riconosciuta tiene le immagini grandi; i link a jpg contano anche senza misure", () => {
    expect(fotoDaCandidati([c(D + "a.jpg"), c("http://documents.astalegale.net/images/0/ab/b.jpg"), c(D + "c.jpg", { w: 0, h: 0, daLink: true })]))
      .toEqual([D + "a.jpg", D + "c.jpg"]);
    expect(fotoDaCandidati([c(D + "immagine?id=5", { w: 100, h: 100 })])).toEqual([]);
  });
  it("18/12: banner PRO, avatar del chatbot e riquadri della mappa non sono foto; /file/ sì", () => {
    expect(fotoDaCandidati([
      c("https://www.astalegale.net/api/media/file/astalegale-pro-1.png"),
      c("https://www.astalegale.net/_nuxt/bot.DLf9ILYE.webp"),
      c("https://tile.openstreetmap.org/16/34147/23511.png"),
      c("https://documents.astalegale.net/file/0/0e/2518288-C?w=445&h=360&format=webp&zl=19"),
    ])).toEqual(["https://documents.astalegale.net/file/0/0e/2518288-C"]);
  });
  it("19/12: planimetria riconosciuta dal testo della pagina (alt, titolo del link), tenuta fuori dalle foto", () => {
    const r = immaginiDaCandidati([
      c(D + "2518288-C?w=445", { galleria: true, testo: "Planimetria piano terra" }),
      c(D + "2518289-C?w=445", { galleria: true, testo: "Foto 2" }),
      c(D + "2518290-C", { galleria: true }),
      c(D + "2518290-C", { w: 0, h: 0, daLink: true, testo: "pianta appartamento" }),
      c(D + "2518291-C", { galleria: true }),
    ]);
    expect(r.foto).toEqual([D + "2518289-C", D + "2518291-C"]);
    expect(r.planimetrie).toEqual([
      { u: D + "2518288-C", testo: "Planimetria piano terra", da: "testo" },
      { u: D + "2518290-C", testo: "pianta appartamento", da: "testo" },
    ]);
  });
  it("il codice eseguito nella pagina è JavaScript valido", () => {
    expect(() => new Function(`return ${ESTRAI_CANDIDATI}`)).not.toThrow();
  });
  it("19/12: foto = galleria intera; planimetrie = sezione «Planimetria» o allegato col nome; altri allegati ignorati", () => {
    const F = "https://documents.astalegale.net/file/0/ab/";
    const r = dividiSchedaAL({
      galleria: { dichiarate: 3, inPagina: 2, trovate: [D + "1-C", D + "2-C", D + "3-C"], fonte: "slider" },
      planimetrie: [{ u: F + "10-C", sezione: "Planimetria", dichiarate: 1 }, { u: F + "11-C", sezione: "", dichiarate: null }],
      allegati: [{ u: F + "20-C", nome: "Perizia 1" }, { u: F + "21-C", nome: "Planimetria 2" }, { u: F + "22-C", nome: "Avviso di Vendita" }],
      api: [],
    });
    expect(r.foto).toHaveLength(3);
    expect(r.planimetrie.map((p) => p.u)).toEqual([F + "10-C", F + "21-C"]);
    expect(r.ignorati.map((a) => a.nome)).toEqual(["Perizia 1", "Avviso di Vendita"]);
    expect(r.senzaSezione.map((p) => p.u)).toEqual([F + "11-C"]);
    expect(() => new Function(`return ${ESTRAI_SCHEDA_AL}`)).not.toThrow();
  });
  it("numero d'ordine sopra PVP, Fallco e Aste Giudiziarie, sotto il limite dell'intero", () => {
    expect(ordineFotoAl(1)).toBe(2_100_000_001);
    expect(ordineFotoAl(500)).toBe(2_100_000_099);
    expect(ordineFotoAl(500)).toBeLessThan(2 ** 31);
  });
});

describe("interruttore unico e turno comune (0024)", { timeout: 60_000 }, () => {
  it("astalegale.net parte SPENTO e il turno lo rifiuta finché Daniele non lo accende", async () => {
    const { q, transazione } = await db();
    expect((await q("select acceso from portali_esterni where portale = 'astalegale.net'"))[0].acceso).toBe(false);
    let chiamata = false;
    await expect(conTurno(transazione, "astalegale.net", 0, async () => { chiamata = true; })).rejects.toBeInstanceOf(PortaleSpento);
    expect(chiamata).toBe(false);
    await q("update portali_esterni set acceso = true, motivo = 'acceso da Daniele', cambiato_il = now() where portale = 'astalegale.net'");
    expect(await conTurno(transazione, "astalegale.net", 0, async () => 7)).toBe(7);
  });
  it("il blocco automatico spegne; dopo una richiesta si aspettano almeno 6 secondi", async () => {
    const { q } = await db();
    await q("update portali_esterni set acceso = true where portale = 'astalegale.net'");
    await q("select portale_fatto('astalegale.net')");
    const att = Number((await q("select attesa_s from portale_turno('astalegale.net', 6)"))[0].attesa_s);
    expect(att).toBeGreaterThan(5);
    await q("select portale_spegni('astalegale.net', 'captcha')");
    expect((await q("select acceso, motivo from portali_esterni"))[0]).toEqual({ acceso: false, motivo: "captcha" });
  });
  it("si applica due volte senza errori (convive con la 0023 della PR #102) e il sito non la vede", async () => {
    const { pg } = await db();
    await pg.exec(MIGRAZIONE);
    expect(MIGRAZIONE).toMatch(/revoke all on portali_esterni from anon, authenticated/);
    expect(MIGRAZIONE).not.toMatch(/astegiudiziarie\.it', true/);
  });
});


describe("fotoGrande (18/12)", () => {
  it("toglie i parametri di ridimensionamento solo da documents.astalegale.net/images", () => {
    expect(fotoGrande("https://documents.astalegale.net/images/0/1b2d/2492966-B?w=590&h=360&format=webp&zl=19"))
      .toBe("https://documents.astalegale.net/images/0/1b2d/2492966-B");
    expect(fotoGrande("https://documents.astalegale.net/images/0/x/1-C?w=445&h=360&altro=1"))
      .toBe("https://documents.astalegale.net/images/0/x/1-C?altro=1");
    expect(fotoGrande("https://cdn.example.it/foto/1.jpg?w=800")).toBe("https://cdn.example.it/foto/1.jpg?w=800");
    expect(fotoGrande("non un indirizzo")).toBe("non un indirizzo");
  });
});

describe("planimetrie separate dalle foto (18/12)", () => {
  it("riconosce le planimetrie dal nome del file", () => {
    expect(ePlanimetria("https://documents.astalegale.net/images/0/ab/2518288_c_planimetria.jpg")).toBe(true);
    expect(ePlanimetria("https://documents.astalegale.net/images/0/ab/Planimetrie%20piano%20terra.jpg")).toBe(true);
    expect(ePlanimetria("https://documents.astalegale.net/images/0/ab/2492966-B")).toBe(false);
    expect(ePlanimetria("https://cdn.example.it/foto/soggiorno.jpg")).toBe(false);
  });
});
