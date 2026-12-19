/**
 * Collauda la migration e la funzione salva_asta su un Postgres reale (PGlite, in memoria).
 * Verifica: idempotenza (seconda esecuzione = nessun duplicato), variazioni, completamento.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { righeDaDettaglio, rigaStorico } from "../src/normalizza/asta.js";
import { anagraficaDaFiltri, Geografia, slug } from "../src/normalizza/geografia.js";
import { Dettaglio, valida } from "../src/pvp/schemi.js";

const anag = anagraficaDaFiltri(JSON.parse(readFileSync("test/fixtures/filtri.json", "utf8")));
const geo = new Geografia(anag);
let db: PGlite;

function payload(id: number, modifica?: (raw: any) => void) {
  const f = JSON.parse(readFileSync(`test/fixtures/dettaglio-${id}.json`, "utf8"));
  modifica?.(f.dettaglio);
  const d = valida(Dettaglio, f.dettaglio, "test");
  const r = righeDaDettaglio(d, f.dettaglio, geo);
  const storico = (f.storico as any[]).map((s) => rigaStorico(d.lotto.idLotto, valida(Dettaglio, s, "storico")));
  return { ...r, storico, raw_elenco: null };
}

const salva = async (p: unknown) =>
  (await db.query<{ r: any }>("select salva_asta($1::jsonb) as r", [JSON.stringify(p)])).rows[0].r;
const conta = async (t: string) => Number((await db.query<{ n: number }>(`select count(*)::int n from ${t}`)).rows[0].n);

beforeAll(async () => {
  db = new PGlite();
  // ruoli Supabase assenti in PGlite: li creo per far passare i REVOKE
  await db.exec("create role anon; create role authenticated;");
  await db.exec(readFileSync("supabase/migrations/0001_schema.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/0002_caratteristiche.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/0003_caratteristiche_v2.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/0004_fonti_esterne.sql", "utf8"));
  // dalla 0027 (foto astalegale): immagini.tipo, letto dalle query delle foto (le altre parti della 0027 qui non servono)
  await db.exec("alter table immagini add column if not exists tipo text not null default 'foto';");
  // dalla 0028: immagini.piccola (foto sotto gli 800 px, mai nella galleria)
  await db.exec("alter table immagini add column if not exists piccola boolean not null default false;");
  // anagrafica (solo Lazio per velocità)
  const lazio = anag.regioni.find((r) => r.nome === "Lazio")!;
  await db.query("insert into regioni values ($1,$2,$3)", [lazio.cod, lazio.nome, slug(lazio.nome)]);
  for (const p of anag.province.filter((p) => p.codRegione === lazio.cod)) {
    await db.query("insert into province values ($1,$2,$3,$4)", [p.sigla, p.nome, slug(p.nome), p.codRegione]);
  }
  for (const c of anag.comuni.filter((c) => ["RM", "VT", "RI", "LT", "FR"].includes(c.sigla))) {
    await db.query("insert into comuni values ($1,$2,$3,$4) on conflict do nothing", [c.cod, c.nome, slug(c.nome), c.sigla]);
  }
}, 60000);

describe("salva_asta", () => {
  it("prima esecuzione inserisce", async () => {
    expect(await salva(payload(4657704))).toEqual({ nuova: true, variazioni: 0 });
    expect(await salva(payload(4567080))).toEqual({ nuova: true, variazioni: 0 });
    expect(await conta("aste")).toBe(2);
    expect(await conta("allegati")).toBe(6);
    expect(await conta("storico_vendite")).toBe(1);
    const r = (await db.query<any>("select sigla_provincia, cod_comune, regione, stato, link_pvp from aste where id_annuncio=4657704")).rows[0];
    expect(r).toMatchObject({ sigla_provincia: "RM", cod_comune: 58091, regione: "Lazio", stato: "in_corso" });
    expect(r.link_pvp).toBe("https://pvp.giustizia.it/pvp/it/detail_annuncio.page?idAnnuncio=4657704");
  });

  it("seconda esecuzione identica: nessun duplicato, nessuna variazione", async () => {
    expect(await salva(payload(4657704))).toEqual({ nuova: false, variazioni: 0 });
    expect(await salva(payload(4567080))).toEqual({ nuova: false, variazioni: 0 });
    expect(await conta("aste")).toBe(2);
    expect(await conta("allegati")).toBe(6);
    expect(await conta("variazioni")).toBe(0);
  });

  it("registra le variazioni (rinvio con ribasso)", async () => {
    const r = await salva(
      payload(4657704, (raw) => {
        raw.impoBaseAsta = 250000;
        raw.dataVendita = "25/03/2027";
      }),
    );
    expect(r).toEqual({ nuova: false, variazioni: 2 });
    const v = (await db.query<any>("select campo, valore_prima, valore_dopo from variazioni order by campo")).rows;
    expect(v.map((x: any) => x.campo)).toEqual(["data_ora_vendita", "prezzo_base"]);
  });

  it("mantiene il riferimento Drive degli allegati già caricati", async () => {
    await db.query("update allegati set drive_file_id='abc' where id_annuncio=4657704");
    await salva(payload(4657704));
    const n = (await db.query<any>("select count(*)::int n from allegati where id_annuncio=4657704 and drive_file_id='abc'")).rows[0].n;
    expect(n).toBe(2);
    const ok = (await db.query<any>("select chiudi_asta_se_completa(4657704) as ok")).rows[0].ok;
    expect(ok).toBe(true);
    const ko = (await db.query<any>("select chiudi_asta_se_completa(4567080) as ok")).rows[0].ok;
    expect(ko).toBe(null);
  });

  it("dati non validi: la transazione si annulla per intero", async () => {
    const p = payload(4567080);
    (p.asta as any).categoria = "categoria_inesistente";
    const prima = await conta("variazioni");
    await expect(salva(p)).rejects.toThrow();
    expect(await conta("variazioni")).toBe(prima);
  });
});

describe("annunci fuori zona (pvp_config)", () => {
  it("li ricorda, non duplica, dimentica quelli vecchi e si azzera se cambiano le zone", async () => {
    const { Repo } = await import("../src/db/repo.js");
    const repo = new Repo(async (sql: string, params?: unknown[]) => (await db.query<any>(sql, params as any[])).rows);
    const F = "zone-A";
    expect((await repo.fuoriZonaNoti(F)).size).toBe(0);
    await repo.ricordaFuoriZona([111, 222], F);
    await repo.ricordaFuoriZona([222, 333], F);
    expect([...(await repo.fuoriZonaNoti(F))].sort()).toEqual([111, 222, 333]);
    // una voce vecchia di un anno viene tolta alla scrittura successiva
    const v = await repo.leggiConfig<any>("fuori_zona");
    await repo.scriviConfig("fuori_zona", { ...v, ids: { ...v.ids, 999: "2025-01-01" } });
    await repo.ricordaFuoriZona([444], F);
    expect((await repo.fuoriZonaNoti(F)).has(999)).toBe(false);
    expect((await repo.fuoriZonaNoti(F)).size).toBe(4);
    // zone cambiate (es. aggiunta una provincia): la memoria non vale più
    expect((await repo.fuoriZonaNoti("zone-B")).size).toBe(0);
  });
});

describe("ricontrollo solo delle aste future", () => {
  it("le aste passate non si ricontrollano; le future sì se sparite dall'elenco o non viste da giorni", async () => {
    const { Repo } = await import("../src/db/repo.js");
    const repo = new Repo(async (sql: string, params?: unknown[]) => (await db.query<any>(sql, params as any[])).rows);
    await db.query("update aste set dettaglio_completo = true, stato = 'in_corso', ultimo_controllo = now()");
    await db.query("update aste set data_ora_vendita = now() + interval '20 days' where id_annuncio = 4657704");
    await db.query("update aste set data_ora_vendita = now() - interval '2 days' where id_annuncio = 4567080");
    // appena controllata e presente nell'elenco: niente
    expect(await repo.daRicontrollare({ visti: new Set([4657704]), giorni: 7, limite: 100 })).toEqual([]);
    // sparita dall'elenco: si riapre
    expect(await repo.daRicontrollare({ visti: new Set(), giorni: 7, limite: 100 })).toEqual([4657704]);
    // non controllata da 8 giorni: si riapre; quella passata mai
    await db.query("update aste set ultimo_controllo = now() - interval '8 days'");
    expect(await repo.daRicontrollare({ visti: new Set([4657704]), giorni: 7, limite: 100 })).toEqual([4657704]);
    expect(await repo.daRicontrollare({ giorni: 7, limite: 100, forza: true })).toEqual([4657704]);
  });
});

const REGOLE = async () => {
  const c = await import("../config/perizie.js");
  const { PERTINENZE } = await import("../config/tassonomia.js");
  return {
    abitazioni: c.TIPOLOGIE_ABITAZIONE,
    negoziUffici: c.TIPOLOGIE_NEGOZI_UFFICI,
    sogliaCommerciali: c.SOGLIA_LOTTI_COMMERCIALI,
    parole: c.PAROLE_DA_LEGGERE,
    pertinenze: [...PERTINENZE],
  };
};

describe("caratteristiche dalle perizie", () => {
  it("sceglie le aste future con perizia non ancora letta, salva e non le ripropone", async () => {
    const { Repo } = await import("../src/db/repo.js");
    const { colonne } = await import("../src/fasi/caratteristiche.js");
    const repo = new Repo(async (sql: string, params?: unknown[]) => (await db.query<any>(sql, params as any[])).rows);
    await db.query("update aste set dettaglio_completo = true, stato = 'in_corso'");
    await db.query("update aste set data_ora_vendita = now() + interval '20 days' where id_annuncio = 4657704");
    await db.query("update aste set data_ora_vendita = now() - interval '2 days' where id_annuncio = 4567080");
    await db.query("update aste set tipologie_pvp = '{APPARTAMENTO}', categoria = 'residenziale' where id_annuncio = 4657704");
    await db.query("update allegati set tipo = 'PERIZ', drive_file_id = 'f' || id_allegato where id_annuncio = 4657704");
    const regole = await REGOLE();
    expect(await repo.asteDaLeggere(10, regole)).toEqual([4657704]);
    const perizie = (await repo.perizieAsta(4657704)).map((p) => Number(p.id_allegato));
    const scheda: any = {
      lotto_trovato: true, nota_lotto: null, leggibile: true,
      unita: [
        { tipologia: "box", vani_catastali: null, camere_da_letto: null, bagni: null, locali: null, mq: 15, mq_tipo: "lorda", piano: "S1", ascensore: null },
        { tipologia: "appartamento", vani_catastali: 5.5, camere_da_letto: 2, bagni: 1, locali: 4, mq: 84.6, mq_tipo: "commerciale", piano: "2", ascensore: true },
      ],
      stato_occupazione: "libero", stato_occupazione_nota: null, abusi: false, abusi_nota: null,
      costo_regolarizzazione_euro: null, spese_condominiali_insolute_euro: 1200.5, anno_costruzione: 1975,
      classe_energetica: "G", stato_manutenzione: "discreto", pertinenze: ["box"], sintesi: "Appartamento con box.",
    };
    const c = colonne(scheda);
    expect(c).toMatchObject({ tipologia: "appartamento", camere: 2, mq: 85, unita: 2 });
    await repo.salvaCaratteristiche({ id_annuncio: 4657704, esito: "ok", perizie, fonte: "testo", modello: "prova", ...c });
    expect(await repo.asteDaLeggere(10, regole)).toEqual([]);
    const r = (await db.query<any>("select camere, mq, spese_condominiali_insolute, dati->'unita'->1->>'piano' piano from caratteristiche")).rows[0];
    expect(r).toMatchObject({ camere: 2, mq: 85, piano: "2" });
    // arriva una perizia nuova: l'asta torna da leggere
    await db.query("insert into allegati (id_allegato, id_annuncio, tipo, nome_file, link_pvp, drive_file_id) values (999999, 4657704, 'PERIZ', 'nuova.pdf', '/x', 'f999999')");
    expect(await repo.asteDaLeggere(10, regole)).toEqual([4657704]);
    // scheda nuova (versione 2): le aste lette con la versione 1 si rileggono, una volta
    await repo.salvaCaratteristiche({ id_annuncio: 4657704, esito: "ok", perizie: [...perizie, 999999].sort((a, b) => a - b), dati: {} });
    expect(await repo.asteDaLeggere(10, { ...regole, versione: 2 })).toEqual([4657704]);
    await repo.salvaCaratteristiche({ id_annuncio: 4657704, esito: "ok", perizie: [...perizie, 999999].sort((a, b) => a - b), dati: {}, versione: 2 });
    expect(await repo.asteDaLeggere(10, { ...regole, versione: 2 })).toEqual([]);
  });
});

describe("quali perizie si leggono in automatico", () => {
  it("abitazioni (anche con pertinenze), negozi e uffici sì; box, cantine, capannoni, terreni e centri commerciali no", async () => {
    const { Repo } = await import("../src/db/repo.js");
    const repo = new Repo(async (sql: string, params?: unknown[]) => (await db.query<any>(sql, params as any[])).rows);
    await db.query("delete from caratteristiche");
    await db.query("update aste set data_ora_vendita = now() - interval '2 days'"); // le aste esistenti escono di scena
    const aste: [number, string, string[], string, string | null][] = [
      [9001, "residenziale", ["APPARTAMENTO", "CANTINA"], "P1", null],
      [9002, "industriale", ["MAGAZZINO", "ABITAZIONE_IN_VILLE"], "P2", null], // villa con magazzino
      [9003, "box", ["GARAGE_AUTORIMESSA"], "P3", null],
      [9004, "residenziale", ["CANTINA"], "P3", null], // cantina da sola
      [9005, "industriale", ["MAGAZZINI_E_DEPOSITO"], "P4", null],
      [9006, "terreni", ["LOTTO_EDIFICABILE"], "P4", null],
      [9007, "commerciale", ["NEGOZIO"], "P5", null], // negozio di una procedura piccola
      [9008, "commerciale", ["UFFICI_E_STUDI"], "P5", null],
      [9009, "altro", [], "P6", "Appartamento al secondo piano"],
      [9010, "altro", [], "P6", "Lastrico solare"],
      [9011, "commerciale", ["ALBERGHI_E_PENSIONI"], "P7", null],
    ];
    // centro commerciale: 6 lotti di negozi nella stessa procedura → a richiesta
    for (let i = 0; i < 6; i++) aste.push([9100 + i, "commerciale", ["NEGOZIO"], "CC", null]);
    for (const [id, cat, tip, proc, descr] of aste) {
      await db.query(
        `insert into aste (id_annuncio, categoria, tipologie_pvp, tribunale, procedura, anno_procedura, descrizione,
                           dettaglio_completo, stato, data_ora_vendita)
         values ($1, $2, $3, 'Tribunale di Prova', $4, 2024, $5, true, 'in_corso', now() + interval '30 days')`,
        [id, cat, tip, proc, descr],
      );
    }
    const scelte = await repo.asteDaLeggere(100, await REGOLE());
    expect(scelte.sort()).toEqual([9001, 9002, 9007, 9008, 9009]);
  });
});

describe("perizie e foto dai siti di pubblicità", () => {
  it("una perizia marcata non-disponibile non conta come presente: l'asta va ai siti esterni", async () => {
    const { Repo } = await import("../src/db/repo.js");
    const repo = new Repo(async (sql: string, params?: unknown[]) => (await db.query<any>(sql, params as any[])).rows);
    await db.query("delete from caratteristiche");
    await db.query("delete from allegati where id_annuncio = 4657704");
    await db.query("delete from immagini where id_annuncio = 4657704");
    const siti = [{ link: "https://www.fallcoaste.it", urlInserizione: "https://www.fallcoaste.it/vendita/casa-1.html" }];
    await db.query("update aste set raw_dettaglio = $1::jsonb, data_ora_vendita = now() + interval '20 days' where id_annuncio = 4657704", [JSON.stringify({ siti })]);
    await db.query(
      "insert into allegati (id_allegato, id_annuncio, tipo, nome_file, link_pvp, drive_file_id) values (-777001, 4657704, 'PERIZ', 'Perizia.pdf', 'https://pvp/x', 'non-disponibile')",
    );
    const da = await repo.asteDaFonteEsterna("fallco", "fallcoaste", 10);
    expect(da.map((a) => [a.id, a.manca_perizia])).toEqual([[4657704, true]]);
    await db.query("delete from allegati where id_allegato = -777001");
  });

  it("propone le aste future senza perizia con link Fallco, una volta; la perizia esterna entra nella lettura", async () => {
    const { Repo } = await import("../src/db/repo.js");
    const repo = new Repo(async (sql: string, params?: unknown[]) => (await db.query<any>(sql, params as any[])).rows);
    await db.query("delete from caratteristiche");
    await db.query("delete from allegati where id_annuncio = 4657704");
    await db.query("delete from immagini where id_annuncio = 4657704");
    const siti = [
      { link: "https://www.astegiudiziarie.it", urlInserizione: "https://www.astegiudiziarie.it/x" },
      { link: "https://www.fallcoaste.it", urlInserizione: "https://www.fallcoaste.it/vendita/casa-1.html" },
    ];
    await db.query("update aste set raw_dettaglio = $1::jsonb, data_ora_vendita = now() + interval '20 days' where id_annuncio = 4657704", [JSON.stringify({ siti })]);
    let da = await repo.asteDaFonteEsterna("fallco", "fallcoaste", 10);
    expect(da.map((a) => [a.id, a.url, a.manca_perizia, a.mancano_foto])).toEqual([[4657704, "https://www.fallcoaste.it/vendita/casa-1.html", true, true]]);
    // asta passata: mai
    expect((await repo.asteDaFonteEsterna("fallco", "fallcoaste", 10)).some((a) => a.id === 4567080)).toBe(false);

    await repo.salvaAllegatoEsterno({ id_allegato: -1809929717704, id_annuncio: 4657704, tipo: "PERIZ", nome_file: "PERIZIA.pdf", url: "https://cdn/x.pdf", fonte: "fallco", drive_file_id: "d1", drive_link: "l", sha256: "s", dimensione: 10 });
    await repo.segnaFonteEsterna({ id_annuncio: 4657704, sito: "fallco", url: "u", esito: "trovata", perizie: 1, foto: 0 });
    expect(await repo.asteDaFonteEsterna("fallco", "fallcoaste", 10)).toEqual([]);
    expect((await repo.perizieAsta(4657704)).map((p) => Number(p.id_allegato))).toEqual([-1809929717704]);
    expect(await repo.asteDaLeggere(10, await REGOLE())).toContain(4657704);
    // l'asta resta "completa": l'allegato esterno è già su Drive
    expect((await db.query<any>("select dettaglio_completo from aste where id_annuncio = 4657704")).rows[0].dettaglio_completo).toBe(true);

    // nulla trovato: si riprova dopo 7 giorni
    await repo.segnaFonteEsterna({ id_annuncio: 4657704, sito: "fallco", url: "u", esito: "niente", perizie: 0, foto: 0 });
    await db.query("delete from allegati where id_allegato = -1809929717704");
    expect(await repo.asteDaFonteEsterna("fallco", "fallcoaste", 10)).toEqual([]);
    await db.query("update fonti_esterne set controllato_il = now() - interval '8 days'");
    expect((await repo.asteDaFonteEsterna("fallco", "fallcoaste", 10)).map((a) => a.id)).toEqual([4657704]);
  });

  it("un'asta con il sito Fallco elencato due volte si visita una volta sola", async () => {
    const { Repo } = await import("../src/db/repo.js");
    const repo = new Repo(async (sql: string, params?: unknown[]) => (await db.query<any>(sql, params as any[])).rows);
    await db.query("delete from fonti_esterne where id_annuncio = 4657704");
    await db.query("delete from allegati where id_annuncio = 4657704 and drive_file_id is not null");
    await db.query("delete from immagini where id_annuncio = 4657704");
    const siti = [
      { link: "https://www.fallcoaste.it", urlInserizione: "https://www.fallcoaste.it/vendita/casa-1.html" },
      { link: "https://www.astegiudiziarie.it", urlInserizione: "https://www.astegiudiziarie.it/x" },
      { link: "https://www.fallcoaste.it", urlInserizione: "https://www.fallcoaste.it/vendita/casa-1-bis.html" },
    ];
    await db.query("update aste set raw_dettaglio = $1::jsonb, data_ora_vendita = now() + interval '20 days' where id_annuncio = 4657704", [JSON.stringify({ siti })]);
    const da = await repo.asteDaFonteEsterna("fallco", "fallcoaste", 10);
    expect(da.map((a) => [a.id, a.url])).toEqual([[4657704, "https://www.fallcoaste.it/vendita/casa-1.html"]]);
    // il limite vale dopo aver tolto i doppioni
    expect((await repo.asteDaFonteEsterna("fallco", "fallcoaste", 1)).map((a) => a.id)).toEqual([4657704]);
  });

  it("dopo 'trovata' si riprova solo se manca ancora la perizia, non per le sole foto", async () => {
    const { Repo } = await import("../src/db/repo.js");
    const repo = new Repo(async (sql: string, params?: unknown[]) => (await db.query<any>(sql, params as any[])).rows);
    await db.query("delete from fonti_esterne where id_annuncio = 4657704");
    await db.query("delete from allegati where id_annuncio = 4657704 and drive_file_id is not null");
    await db.query("delete from immagini where id_annuncio = 4657704");
    const siti = [{ link: "https://www.fallcoaste.it", urlInserizione: "https://www.fallcoaste.it/vendita/casa-1.html" }];
    await db.query("update aste set raw_dettaglio = $1::jsonb, data_ora_vendita = now() + interval '20 days' where id_annuncio = 4657704", [JSON.stringify({ siti })]);

    // trovate solo foto, perizia ancora assente: si riprova dopo 7 giorni
    await repo.salvaImmagineEsterna(4657704, 1, "https://cdn/f.jpg", "df1", "l", "fallco");
    await repo.segnaFonteEsterna({ id_annuncio: 4657704, sito: "fallco", url: "u", esito: "trovata", perizie: 0, foto: 1 });
    expect(await repo.asteDaFonteEsterna("fallco", "fallcoaste", 10)).toEqual([]);
    await db.query("update fonti_esterne set controllato_il = now() - interval '8 days' where id_annuncio = 4657704");
    expect((await repo.asteDaFonteEsterna("fallco", "fallcoaste", 10)).map((a) => [a.id, a.manca_perizia, a.mancano_foto])).toEqual([[4657704, true, false]]);

    // trovata la perizia ma non le foto: mai più, nemmeno dopo 7 giorni
    await db.query("delete from immagini where id_annuncio = 4657704");
    await repo.salvaAllegatoEsterno({ id_allegato: -1809929717705, id_annuncio: 4657704, tipo: "PERIZ", nome_file: "PERIZIA.pdf", url: "https://cdn/y.pdf", fonte: "fallco", drive_file_id: "d2", drive_link: "l", sha256: "s", dimensione: 10 });
    await repo.segnaFonteEsterna({ id_annuncio: 4657704, sito: "fallco", url: "u", esito: "trovata", perizie: 1, foto: 0 });
    await db.query("update fonti_esterne set controllato_il = now() - interval '8 days' where id_annuncio = 4657704");
    expect(await repo.asteDaFonteEsterna("fallco", "fallcoaste", 10)).toEqual([]);
    await db.query("delete from allegati where id_allegato = -1809929717705");
  });
});
