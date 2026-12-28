/**
 * Aste a cui non si può più partecipare (Daniele, 26/12/2026).
 * Il 26/12 sul sito c'erano 67 aste con il termine per le offerte già passato (es. 4636848: termine 18/12,
 * vendita 28/12): l'esportazione guardava solo la data di vendita. Qui si prova:
 *  - la condizione SQL: fuori appena passa il termine; se il termine manca vale la data di vendita; un termine
 *    precedente alla pubblicazione dell'annuncio (errore di battitura alla fonte: 34 delle 67) vale come mancante;
 *  - l'esportazione: per queste aste niente indice, scheda né foto, solo l'avviso per chi apre il link diretto;
 *  - la pagina: stesso filtro a ogni lettura, con l'ora di Roma (il giro è notturno), messaggio chiaro e aste simili;
 *  - sitemap: nessuna pagina d'asta.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { ASTA_IN_VENDITA, ASTA_SCADUTA, TERMINE_CREDIBILE, TERMINE_DA_VERIFICARE } from "../src/db/repo.js";
import { schedaScaduta } from "../src/sito/dati.js";
import { SUPABASE_FINTO } from "./supabase-finto.js";

describe("condizione dell'esportazione: termine delle offerte passato", () => {
  let db: PGlite;
  const q = async <T = any>(sql: string, params?: unknown[]) => (await db.query<T>(sql, params as any[])).rows as T[];
  const ADESSO = "(now() at time zone 'Europe/Rome')";

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(SUPABASE_FINTO);
    for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
      await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
    }
    // [id, termine, vendita, pubblicazione] rispetto ad adesso (ora di Roma)
    const casi: [number, string | null, string, string | null][] = [
      [1, "+ interval '9 days'", "+ interval '10 days'", "- interval '40 days'"], // regolare: si può ancora partecipare
      [2, "- interval '1 hour'", "+ interval '10 days'", "- interval '40 days'"], // termine passato da un'ora (caso 4636848)
      [3, null, "+ interval '10 days'", "- interval '40 days'"], // senza termine: vale la vendita, futura
      [4, "- interval '350 days'", "+ interval '16 days'", "- interval '30 days'"], // termine prima della pubblicazione: errore alla fonte
      [5, "+ interval '1 minute'", "+ interval '10 days'", "- interval '40 days'"], // scade tra un minuto: ancora dentro
      [6, "+ interval '12 days'", "+ interval '10 days'", "- interval '40 days'"], // termine dopo la vendita: vale la vendita
      [7, "- interval '2 days'", "+ interval '5 days'", null], // senza data di pubblicazione: il termine vale
      [8, "- interval '8 years'", "+ interval '900 years'", "- interval '3000 days'"], // anno di vendita sbagliato (2918): termine credibile, fuori
    ];
    for (const [id, termine, vendita, pubbl] of casi) {
      await q(
        `insert into aste (id_annuncio, categoria, stato, stato_annuncio_pvp, dettaglio_completo, data_ora_vendita, termine_offerte, data_pubblicazione)
         values ($1, 'residenziale', 'in_corso', 'P', true, ${ADESSO} ${vendita}, ${termine ? `${ADESSO} ${termine}` : "null"},
                 ${pubbl ? `(${ADESSO} ${pubbl})::date` : "null"})`,
        [id],
      );
    }
  }, 60000);

  it("fuori appena passa il termine; senza termine, o con un termine impossibile, vale la data di vendita", async () => {
    const r = await q<{ id_annuncio: string; scaduta: boolean }>(
      `select a.id_annuncio, ${ASTA_SCADUTA} scaduta from aste a
        where ${ASTA_IN_VENDITA} and a.data_ora_vendita >= ${ADESSO} order by a.id_annuncio`,
    );
    expect(Object.fromEntries(r.map((x) => [Number(x.id_annuncio), x.scaduta]))).toEqual({
      1: false, 2: true, 3: false, 4: false, 5: false, 6: false, 7: true, 8: true,
    });
  });
  it("il termine impossibile non si pubblica (vale come mancante); quello credibile resta", async () => {
    const r = await q<{ id_annuncio: string; c: boolean }>(`select a.id_annuncio, ${TERMINE_CREDIBILE} is not null c from aste a order by a.id_annuncio`);
    expect(Object.fromEntries(r.map((x) => [Number(x.id_annuncio), x.c]))).toEqual({ 1: true, 2: true, 3: false, 4: false, 5: true, 6: true, 7: true, 8: true });
  });
  it("termine da verificare: solo quando il PVP ne riporta uno che non è credibile (non quando manca)", async () => {
    const r = await q<{ id_annuncio: string; v: boolean }>(`select a.id_annuncio, ${TERMINE_DA_VERIFICARE} v from aste a order by a.id_annuncio`);
    expect(r.filter((x) => x.v).map((x) => Number(x.id_annuncio))).toEqual([4]);
  });
  it("le aste restano nel database: la condizione non cancella nulla", async () => {
    expect((await q<{ n: number }>("select count(*)::int n from aste"))[0].n).toBe(8);
  });
});

describe("esportazione: per un'asta scaduta resta solo l'avviso", () => {
  const sorgente = readFileSync("src/sito/esporta.ts", "utf8");
  it("usa la condizione e il termine credibile, e salta l'asta prima di foto, indice e scheda", () => {
    expect(sorgente).toContain("${ASTA_SCADUTA} scaduta");
    expect(sorgente).toContain("to_char(${TERMINE_CREDIBILE}, 'YYYY-MM-DD\"T\"HH24:MI') termine");
    const salto = sorgente.indexOf("if (r.scaduta) {");
    expect(salto).toBeGreaterThan(0);
    const blocco = sorgente.slice(salto, sorgente.indexOf("}", sorgente.indexOf("continue;", salto)));
    expect(blocco).toContain("schedaScaduta(");
    expect(blocco).toContain("continue;");
    // la scheda pubblica nasce in pubblico.ts (datiPubblici): anche quella viene dopo il salto
    for (const dopo of ["preparaFoto(", "indice.push(breve)", "tutte.push(id)", "datiPubblici(r, { nFoto, oggi })"]) expect(sorgente.indexOf(dopo)).toBeGreaterThan(salto);
    // l'avviso è un file pubblico: la tipologia è quella ripulita e passa dallo stesso controllo delle schede
    expect(blocco).toContain("tip: tipologiaPubblica(r)");
    expect(blocco).toContain("verificaPubblico(avviso");
  });
  it("l'avviso non si cancella come scheda uscita e conta nel controllo del calo; le foto online si tolgono", () => {
    expect(sorgente).toContain("new Set([...tutte, ...scadute].map((id) => `${id}.json`))");
    expect(sorgente).toContain("esportazioneSospetta(prima, tutte.length + scadute.length, limiteCalo)");
    // al caricamento le aste «vive» (quelle di cui restano le foto) sono solo quelle ancora partecipabili
    expect(sorgente).toContain("await pub.carica(USCITA, tutte, ");
  });
  it("l'avviso ha solo luogo, tipo e termine: niente prezzi, descrizione, foto o dati della perizia", () => {
    const a = schedaScaduta({ id: 4636848, tip: "Appartamento", cat: "residenziale", com: "Latina", pr: "LT", prov: "Latina", reg: "Lazio", termine: "2026-12-18T12:00" });
    expect(a).toEqual({ id: 4636848, scaduta: true, tip: "Appartamento", cat: "residenziale", com: "Latina", pr: "LT", prov: "Latina", reg: "Lazio", termine: "2026-12-18T12:00" });
    // anche se chi la chiama passa di più, esce solo questo
    const troppo = schedaScaduta({ id: 1, tip: "Box", cat: "box", com: null, pr: null, prov: null, reg: null, termine: null, off: 1000, descr: "x", foto: 3, occ: "libero" } as any);
    expect(Object.keys(troppo).sort()).toEqual(["cat", "com", "id", "pr", "prov", "reg", "scaduta", "termine", "tip"]);
  });
});

// le funzioni di sito/app.js tra i segnaposto <scadute> … </scadute>
const app = readFileSync("sito/app.js", "utf8");
const pezzo = app.slice(app.indexOf("// <scadute>"), app.indexOf("// </scadute>"));
const f = new Function(`${pezzo}; return { adessoRoma, finePartecipazione, astaScaduta, soloPartecipabili, asteSimili, testoChiusa, termineDaVerificare };`)() as {
  termineDaVerificare: (id: unknown) => string;
  adessoRoma: (d?: Date) => string;
  finePartecipazione: (a: object) => string;
  astaScaduta: (a: object, adesso: string) => boolean;
  soloPartecipabili: (d: any, adesso: string) => any;
  asteSimili: (a: object, aste: object[]) => { id: number }[];
  testoChiusa: (a: object | null) => string;
};

describe("pagina: filtro all'ora giusta (ora di Roma)", () => {
  it("l'ora è quella di Roma, d'inverno e d'estate, qualunque sia il fuso di chi guarda", () => {
    expect(f.adessoRoma(new Date("2026-12-26T09:17:30Z"))).toBe("2026-12-26T10:17");
    expect(f.adessoRoma(new Date("2027-07-01T22:30:00Z"))).toBe("2027-07-02T00:30"); // ora legale, e dopo mezzanotte
    expect(f.adessoRoma(new Date("2026-12-31T23:00:00Z"))).toBe("2027-01-01T00:00");
  });
  it("termine passato: scaduta dal minuto esatto; prima no", () => {
    const a = { id: 4636848, term: "2026-12-18T12:00", data: "2026-12-28T10:00" };
    expect(f.astaScaduta(a, "2026-12-18T11:59")).toBe(false);
    expect(f.astaScaduta(a, "2026-12-18T12:00")).toBe(true);
    expect(f.astaScaduta(a, "2026-12-26T10:00")).toBe(true);
  });
  it("senza termine vale la data di vendita; un termine dopo la vendita non allunga", () => {
    expect(f.astaScaduta({ term: null, data: "2026-12-28T10:00" }, "2026-12-28T09:59")).toBe(false);
    expect(f.astaScaduta({ term: null, data: "2026-12-28T10:00" }, "2026-12-28T10:00")).toBe(true);
    expect(f.finePartecipazione({ term: "2026-12-30T12:00", data: "2026-12-28T10:00" })).toBe("2026-12-28T10:00");
    // nella scheda il campo si chiama «termine»
    expect(f.astaScaduta({ termine: "2026-12-18T12:00", data: "2026-12-28T10:00" }, "2026-12-20T08:00")).toBe(true);
    // l'avviso scritto dal giro vale sempre
    expect(f.astaScaduta({ scaduta: true, termine: "2026-12-18T12:00" }, "2026-01-01T00:00")).toBe(true);
  });
  it("l'indice esce senza le aste scadute e con i numeri ricalcolati", () => {
    const d = {
      aggiornato: "2026-12-26T06:04:00.000Z",
      numeri: { attive: 4, nuoveOggi: 1, settimana: 3 },
      aste: [
        { id: 1, term: "2026-12-18T12:00", data: "2026-12-28T10:00" }, // scaduta
        { id: 2, term: "2026-12-27T12:00", data: "2026-12-28T10:00" },
        { id: 3, term: "2026-12-26T12:00", data: "2026-12-27T09:00" }, // scade oggi alle 12
        { id: 4, term: null, data: "2027-02-10T10:00" },
      ],
    };
    const mattina = f.soloPartecipabili(d, "2026-12-26T10:17");
    expect(mattina.aste.map((a: any) => a.id)).toEqual([2, 3, 4]);
    expect(mattina.numeri).toEqual({ attive: 3, nuoveOggi: 1, settimana: 2 });
    // alle 12:00 esce anche la 3, senza aspettare il giro della notte
    expect(f.soloPartecipabili(d, "2026-12-26T12:00").aste.map((a: any) => a.id)).toEqual([2, 4]);
    // niente da togliere: l'indice resta quello
    expect(f.soloPartecipabili(d, "2026-12-01T00:00")).toBe(d);
  });
  it("la pagina filtra a ogni lettura dell'indice e controlla la scheda aperta dal link", () => {
    expect(app).toContain("return dati.then(function(d){ return soloPartecipabili(d, adessoRoma()); });");
    expect(app).toContain("if (!x[0] || astaScaduta(x[0], adessoRoma())) { disegnaChiusa(id, x[0], x[1]);");
  });
});

describe("link diretto a un'asta scaduta: messaggio chiaro e aste simili", () => {
  it("messaggio con la data del termine; senza dati, messaggio generico", () => {
    expect(f.testoChiusa({ scaduta: true, termine: "2026-12-18T12:00" })).toBe(
      "Il termine per presentare le offerte è scaduto il 18/12/2026 alle 12:00: a questa asta non si può più partecipare.",
    );
    expect(f.testoChiusa({ termine: null, data: "2026-12-20T10:00" })).toBe("La vendita era fissata per il 20/12/2026 alle 10:00: a questa asta non si può più partecipare.");
    expect(f.testoChiusa(null)).toContain("non è più tra quelle in programma");
    expect(f.testoChiusa({ scaduta: true, termine: null })).toBe("A questa asta non si può più partecipare.");
  });
  it("simili: stessa categoria; prima il comune, poi la provincia, poi la regione; al massimo tre, mai la stessa asta", () => {
    const a = { id: 10, cat: "residenziale", com: "Latina", pr: "LT", reg: "Lazio" };
    const aste = [
      { id: 10, cat: "residenziale", com: "Latina", pr: "LT", reg: "Lazio", data: "2027-01-05T10:00" },
      { id: 11, cat: "residenziale", com: "Roma", pr: "RM", reg: "Lazio", data: "2027-01-02T10:00" },
      { id: 12, cat: "residenziale", com: "Aprilia", pr: "LT", reg: "Lazio", data: "2027-01-03T10:00" },
      { id: 13, cat: "residenziale", com: "LATINA", pr: "LT", reg: "Lazio", data: "2027-02-01T10:00" },
      { id: 14, cat: "box", com: "Latina", pr: "LT", reg: "Lazio", data: "2027-01-01T10:00" }, // altra categoria
      { id: 15, cat: "residenziale", com: "Milano", pr: "MI", reg: "Lombardia", data: "2027-01-01T10:00" }, // altra regione
      { id: 16, cat: "residenziale", com: "Latina", pr: "LT", reg: "Lazio", data: "2027-01-20T10:00" },
      { id: 17, cat: "residenziale", com: "Sezze", pr: "LT", reg: "Lazio", data: "2027-01-01T10:00" },
    ];
    expect(f.asteSimili(a, aste).map((x) => x.id)).toEqual([16, 13, 17]);
    expect(f.asteSimili(a, aste.filter((x) => x.pr !== "LT")).map((x) => x.id)).toEqual([11]);
    expect(f.asteSimili(a, [])).toEqual([]);
  });
  it("la pagina ha il posto per l'avviso, e l'avviso non mostra prezzi né foto dell'asta chiusa", () => {
    const html = readFileSync("sito/index.html", "utf8");
    expect(html).toContain('id="sc-chiusa" hidden');
    expect(html).toContain('id="sc-colonne"');
    const chiusa = app.slice(app.indexOf("function disegnaChiusa"), app.indexOf("function disegnaScheda"));
    expect(chiusa).toContain("astaCorrente = null"); // la richiesta di consulenza parte senza l'asta chiusa
    expect(chiusa).toContain("schedaChiusa(true)");
    expect(chiusa).toContain("asteSimili(a, d.aste)");
    for (const vietato of ["a.off", "a.base", "a.stima", "galleria(", "a.descr"]) expect(chiusa).not.toContain(vietato);
  });
});

describe("termine sbagliato alla fonte: non si mostra, la scheda rimanda al PVP", () => {
  it("l'esportazione segna la scheda (termVer) e non pubblica il termine", () => {
    const sorgente = readFileSync("src/sito/esporta.ts", "utf8");
    expect(sorgente).toContain("${TERMINE_DA_VERIFICARE} termine_da_verificare,");
    // la scheda pubblica la costruisce pubblico.ts
    expect(readFileSync("src/sito/pubblico.ts", "utf8")).toContain("...(r.termine_da_verificare ? { termVer: true } : {}),");
  });
  it("la frase è quella decisa, con il link alla pagina dell'asta sul PVP", () => {
    expect(f.termineDaVerificare(4674225)).toBe(
      'Termine da verificare sul <a href="https://pvp.giustizia.it/pvp/it/detail_annuncio.page?idAnnuncio=4674225" target="_blank" rel="noopener">Portale delle Vendite Pubbliche</a>',
    );
    // numero non valido: il link porta al portale, mai a un indirizzo costruito con testo qualunque
    expect(f.termineDaVerificare('1"><script>')).toContain('href="https://pvp.giustizia.it"');
  });
  it("nella scheda compare al posto del termine, solo se il termine non c'è e la scheda è segnata", () => {
    expect(app).toContain("else if (a.termVer) v.push({ k: 'verifica', e: 'Termine offerte', v: termineDaVerificare(a.id), n: '', html: true });");
    // l'asta con il termine da verificare resta aperta fino alla vendita
    expect(f.astaScaduta({ termVer: true, termine: null, data: "2027-01-14T10:00" }, "2026-12-26T10:00")).toBe(false);
    expect(f.astaScaduta({ termVer: true, termine: null, data: "2027-01-14T10:00" }, "2027-01-14T10:00")).toBe(true);
  });
});

describe("sitemap e pagine per città", () => {
  it("la sitemap non elenca pagine d'asta (le schede sono viste di index.html, non pagine a sé)", () => {
    const sitemap = readFileSync("sito/sitemap.xml", "utf8");
    expect(sitemap).not.toMatch(/#asta|asta\/|dati\//i);
  });
});
