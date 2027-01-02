/**
 * Correzione automatica delle foto (Daniele, 28/12/2026, punti 7 e 8): interruttore, stato da scrivere nel database,
 * tetti di spesa, ordine della coda, gallerie da rifare, migrazione 0035 e il suo ritorno indietro.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { asteConFotoOnline, CODA_SQL, decisione, inCoda, INTERRUTTORI_SQL, interruttoreAcceso, leggiInterruttori, motivoFermo, oltre, tettoRimasto, type Esito } from "../src/foto/correzione.js";
import { astePrima, CONTA_SQL, PRONTE_SQL } from "../src/sito/gallerie-da-rifare.js";
import { SUPABASE_FINTO } from "./supabase-finto.js";

describe("due interruttori: A foto nuove, B ripasso delle gallerie online (Daniele, 29/12)", () => {
  it("si leggono separati; assenti o diversi da «accesa» = spenti", () => {
    expect(leggiInterruttori([])).toEqual({ nuove: false, ripasso: false });
    expect(leggiInterruttori([{ chiave: "correzione_foto_nuove", valore: "accesa" }])).toEqual({ nuove: true, ripasso: false });
    expect(leggiInterruttori([{ chiave: "correzione_foto_nuove", valore: "accesa" }, { chiave: "ripasso_gallerie", valore: "Accesa" }])).toEqual({ nuove: true, ripasso: false });
    expect(leggiInterruttori([{ chiave: "ripasso_gallerie", valore: "accesa" }])).toEqual({ nuove: false, ripasso: true });
    // la vecchia chiave unica non accende nulla
    expect(leggiInterruttori([{ chiave: "correzione_foto", valore: "accesa" }])).toEqual({ nuove: false, ripasso: false });
  });
  it("con acceso solo A entrano in coda solo le aste senza foto online", () => {
    const soloA = { nuove: true, ripasso: false };
    expect(inCoda(false, soloA)).toBe(true);
    expect(inCoda(true, soloA)).toBe(false);
    expect(inCoda(true, { nuove: false, ripasso: true })).toBe(true);
    expect(inCoda(false, { nuove: false, ripasso: true })).toBe(false);
  });
  it("aste con foto online dall'indice pubblico; indice vuoto o illeggibile = errore", () => {
    expect(asteConFotoOnline({ aste: [{ id: 1, foto: 3 }, { id: 2, foto: 0 }, { id: 3 }] })).toEqual([1]);
    expect(() => asteConFotoOnline({ aste: [] })).toThrow();
    expect(() => asteConFotoOnline(null)).toThrow();
  });
});

describe("doppioni nella stessa galleria (Daniele, 29/12)", () => {
  it("la stessa foto due volte nella stessa asta: la seconda è «esclusa», in galleria ne va una sola", () => {
    const prima: Esito = { id: "4655052/03", stato: "approvata", dopo: null };
    const copia: Esito = { id: "4655052/01", stato: "uguale", uguale_a: "4655052/03" };
    const perId = new Map([[prima.id, prima], [copia.id, copia]]);
    expect(decisione(copia, perId).stato).toBe("esclusa");
    expect(decisione(prima, perId).stato).toBe("approvata");
    // la stessa foto in un'altra asta prende invece la decisione della prima
    const altra: Esito = { id: "4700000/02", stato: "uguale", uguale_a: "4655052/03" };
    expect(decisione(altra, new Map([...perId, [altra.id, altra]])).stato).toBe("approvata");
  });
});

describe("interruttore", () => {
  it("acceso solo con «accesa»", () => {
    expect(interruttoreAcceso("accesa")).toBe(true);
    for (const v of ["spenta", "Accesa", true, 1, null, undefined, ""]) expect(interruttoreAcceso(v)).toBe(false);
  });
});

describe("dall'esito della correzione allo stato", () => {
  const m = (e: Esito[]) => new Map(e.map((x) => [x.id, x]));
  it("approvata corretta → copia corretta; approvata intatta → l'originale", () => {
    expect(decisione({ id: "a", stato: "approvata", dopo: "dopo1/a.jpg" }, m([]))).toEqual({ stato: "approvata", copia: "dopo1/a.jpg", ritagli: [] });
    expect(decisione({ id: "a", stato: "approvata", dopo: null }, m([]))).toEqual({ stato: "approvata", copia: "originale", ritagli: [] });
  });
  it("da guardare ed esclusa non hanno copia: non vanno online", () => {
    expect(decisione({ id: "a", stato: "da_guardare", dopo: "dopo2/a.jpg" }, m([])).copia).toBeNull();
    expect(decisione({ id: "a", stato: "esclusa" }, m([]))).toEqual({ stato: "esclusa", copia: null, ritagli: [] });
  });
  it("pagina: entrano i soli ritagli approvati; nessuno approvato → da guardare", () => {
    const p: Esito = { id: "1/2", stato: "da_guardare", figli: [
      { id: "1/2#1", stato: "approvata", dopo: "dopo1/1_2_r1.jpg" }, { id: "1/2#2", stato: "da_guardare" }, { id: "1/2#3", stato: "approvata", dopo: null }] };
    expect(decisione(p, m([]))).toEqual({ stato: "approvata", copia: null, ritagli: ["dopo1/1_2_r1.jpg", "ritagli/1_2_r3.jpg"] });
    expect(decisione({ id: "x", stato: "approvata", figli: [{ id: "x#1", stato: "da_guardare" }] }, m([])).stato).toBe("da_guardare");
  });
  it("foto uguale: stessa decisione della prima", () => {
    const prima: Esito = { id: "a", stato: "approvata", dopo: "dopo1/a.jpg" };
    expect(decisione({ id: "b", stato: "uguale", uguale_a: "a" }, m([prima])).copia).toBe("dopo1/a.jpg");
    expect(decisione({ id: "b", stato: "uguale", uguale_a: "z" }, m([prima])).stato).toBe("da_controllare");
  });
  it("pagina uguale a un'altra: prende i ritagli della prima, mai la pagina intera", () => {
    const p: Esito = { id: "1/2", stato: "approvata", figli: [{ id: "1/2#1", stato: "approvata", dopo: null }] };
    expect(decisione({ id: "3/2", stato: "uguale", uguale_a: "1/2" }, m([p]))).toEqual({ stato: "approvata", copia: null, ritagli: ["ritagli/1_2_r1.jpg"] });
  });
  it("errore dell'API o credito finito: «da_controllare», né da guardare né online (punto C5)", () => {
    expect(decisione({ id: "a", stato: "da_guardare", errore_api: true, dopo: "dopo1/a.jpg" }, m([]))).toEqual({ stato: "da_controllare", copia: null, ritagli: [] });
    expect(motivoFermo({ motivo: "errore del conto 400" })).toBe("credito");
    expect(motivoFermo({ motivo: "vicino al tetto di 6 $" })).toBe("tetto");
    expect(motivoFermo(null)).toBeNull();
    const giro = readFileSync("src/foto/correzione-giro.ts", "utf8");
    expect(giro).toContain('motivoFermo(fermo) === "credito"');
    expect(giro).toContain('d.stato === "da_controllare") continue');
  });
});

describe("tetti e orari", () => {
  it("il tetto rimasto è il più stretto tra giorno e mese (50 $ al mese)", () => {
    expect(tettoRimasto({ spesaOggi: 1, spesaMese: 10, tettoGiorno: 6, tettoMese: 50 })).toBe(5);
    expect(tettoRimasto({ spesaOggi: 1, spesaMese: 48, tettoGiorno: 6, tettoMese: 50 })).toBe(2);
    expect(tettoRimasto({ spesaOggi: 7, spesaMese: 48, tettoGiorno: 6, tettoMese: 50 })).toBe(0);
  });
  it("dopo l'ora limite e prima delle 05:00 non si aprono lotti nuovi", () => {
    const roma = (hm: string) => new Date(`2027-01-10T${hm}:00+01:00`);
    expect(oltre("23:30", roma("05:15"))).toBe(false);
    expect(oltre("23:30", roma("23:40"))).toBe(true);
    expect(oltre("23:30", roma("02:30"))).toBe(true);
  });
});

describe("migrazione 0035, coda e ritorno indietro", () => {
  let db: PGlite;
  const q = async <T = any>(sql: string, params?: unknown[]) => (await db.query<T>(sql, params as any[])).rows as T[];

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(SUPABASE_FINTO);
    for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
      await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
    }
    const asta = async (id: number, cat: string, giorni: number) => {
      await q(`insert into aste (id_annuncio, categoria, stato, stato_annuncio_pvp, dettaglio_completo, data_ora_vendita)
               values ($1, $2, 'in_corso', 'P', true, (now() at time zone 'Europe/Rome') + ($3 || ' days')::interval)`, [id, cat, String(giorni)]);
    };
    // vendite oltre i 3 giorni: le aste con il termine entro 3 giorni non entrano in coda (Daniele, 29/12 sera)
    await asta(1, "terreni", 10);
    await asta(2, "commerciale", 12);
    await asta(3, "residenziale", 30);
    await asta(4, "residenziale", 15);
    for (const id of [1, 2, 3]) await q(`insert into immagini (id_annuncio, ordine, url_pvp, drive_file_id, fonte) values ($1, 1, 'u', 'f${id}', 'pvp')`, [id]);
    for (let o = 1; o <= 14; o++) await q(`insert into immagini (id_annuncio, ordine, url_pvp, drive_file_id, fonte) values (4, $1, 'u', $2, 'pvp')`, [o, `g${o}`]);
  }, 60000);

  it("le foto nascono «da_controllare» e l'interruttore nasce spento", async () => {
    const [s] = await q<{ n: number }>("select count(*)::int n from immagini where stato = 'da_controllare'");
    expect(s.n).toBe(17);
    expect(leggiInterruttori(await q(INTERRUTTORI_SQL))).toEqual({ nuove: false, ripasso: false });
    expect((await q(INTERRUTTORI_SQL)).length).toBe(2);
    await expect(q("update immagini set stato = 'pubblicata' where id_annuncio = 1")).rejects.toThrow();
  });

  it("coda: appartamenti con la vendita più vicina, poi il resto, terreni per ultimi; prima le 8 foto della galleria", async () => {
    const r = await q<{ id_annuncio: string; ordine: number }>(CODA_SQL, [100, [], [], true, false]);
    const aste = [...new Set(r.map((x) => Number(x.id_annuncio)))];
    expect(aste).toEqual([4, 3, 2, 1]);
    expect(r.filter((x) => Number(x.id_annuncio) === 4).map((x) => x.ordine)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("riserva: una foto in più per ogni foto da guardare o esclusa tra le prime, al massimo 4 (Daniele, 29/12 sera)", async () => {
    const ordini = async () => (await q<{ id_annuncio: string; ordine: number }>(CODA_SQL, [100, [], [], true, false]))
      .filter((x) => Number(x.id_annuncio) === 4).map((x) => x.ordine);
    await q("update immagini set stato = 'approvata', drive_file_id_corretta = 'c' where id_annuncio = 4 and ordine <= 8");
    expect(await ordini()).toEqual([]); // 8 approvate: le 4 di riserva non si controllano
    await q("update immagini set stato = 'esclusa' where id_annuncio = 4 and ordine in (2, 5)");
    expect(await ordini()).toEqual([9, 10]);
    await q("update immagini set stato = 'da_guardare' where id_annuncio = 4 and ordine in (1, 3, 4)");
    expect(await ordini()).toEqual([9, 10, 11, 12]); // mai oltre la dodicesima
    await q("update immagini set stato = 'da_controllare', drive_file_id_corretta = null where id_annuncio = 4");
  });

  it("terreni e box: 3 foto con 1 di riserva; niente coda con il termine entro 3 giorni", async () => {
    await q(`insert into aste (id_annuncio, categoria, stato, stato_annuncio_pvp, dettaglio_completo, data_ora_vendita, termine_offerte)
             values (5, 'box', 'in_corso', 'P', true, (now() at time zone 'Europe/Rome') + interval '20 days', null),
                    (6, 'residenziale', 'in_corso', 'P', true, (now() at time zone 'Europe/Rome') + interval '20 days',
                     (now() at time zone 'Europe/Rome') + interval '2 days'),
                    (7, 'residenziale', 'in_corso', 'P', true, (now() at time zone 'Europe/Rome') + interval '2 days', null)`);
    for (const id of [5, 6, 7]) for (let o = 1; o <= 6; o++)
      await q(`insert into immagini (id_annuncio, ordine, url_pvp, drive_file_id, fonte) values ($1, $2, 'u', $3, 'pvp')`, [id, o, `h${id}-${o}`]);
    const per = async (id: number) => (await q<{ id_annuncio: string; ordine: number }>(CODA_SQL, [100, [], [], true, false]))
      .filter((x) => Number(x.id_annuncio) === id).map((x) => x.ordine);
    expect(await per(5)).toEqual([1, 2, 3]);
    await q("update immagini set stato = 'esclusa' where id_annuncio = 5 and ordine = 1");
    expect(await per(5)).toEqual([2, 3, 4]);
    expect(await per(6)).toEqual([]); // termine delle offerte tra 2 giorni
    expect(await per(7)).toEqual([]); // senza termine vale la vendita, tra 2 giorni
    await q("delete from immagini where id_annuncio in (5, 6, 7)");
    await q("delete from aste where id_annuncio in (5, 6, 7)");
  });

  it("solo A: le aste con foto online restano fuori dalla coda, anche se sono negli elenchi del ripasso", async () => {
    const aste = async (p: unknown[]) => [...new Set((await q<{ id_annuncio: string }>(CODA_SQL, p)).map((x) => Number(x.id_annuncio)))];
    // 1 e 4 hanno foto online: con solo A restano fuori, gli appartamenti senza foto online passano per primi
    expect(await aste([100, [1], [1, 4], true, false])).toEqual([3, 2]);
    // tutto spento: coda vuota
    expect(await aste([100, [1], [1, 4], false, false])).toEqual([]);
    // solo B: soltanto le aste con foto online, prima quelle degli elenchi
    expect(await aste([100, [1], [1, 4], false, true])).toEqual([1, 4]);
  });

  it("con B acceso le aste con immagini Google già online passano per prime (punto C3)", async () => {
    const r = await q<{ id_annuncio: string }>(CODA_SQL, [100, [1], [1], true, true]);
    expect([...new Set(r.map((x) => Number(x.id_annuncio)))]).toEqual([1, 4, 3, 2]);
    expect(astePrima()).toHaveLength(145);
    expect(astePrima()).toContain(4673275);
    expect(astePrima()).toContain(4680793);
    const [c] = await q<{ aste: number }>(CONTA_SQL, [[1, 4]]);
    expect(c.aste).toBe(2);
  });

  it("gallerie da rifare: solo le aste con tutte le prime 12 foto controllate, non ancora rifatte", async () => {
    expect(await q(PRONTE_SQL, [10, []])).toEqual([]);
    await q("update immagini set stato = 'approvata', drive_file_id_corretta = 'c' where id_annuncio = 4 and ordine <= 12");
    await q("update immagini set stato = 'esclusa' where id_annuncio = 1");
    expect((await q<{ id_annuncio: string }>(PRONTE_SQL, [10, []])).map((r) => Number(r.id_annuncio))).toEqual([4, 1]);
    expect((await q<{ id_annuncio: string }>(PRONTE_SQL, [10, [1]])).map((r) => Number(r.id_annuncio))).toEqual([1, 4]);
    await q("insert into gallerie_corrette (id_annuncio) values (4)");
    expect((await q<{ id_annuncio: string }>(PRONTE_SQL, [10, []])).map((r) => Number(r.id_annuncio))).toEqual([1]);
  });

  it("ritorno indietro: via colonne, tabella e interruttore; le foto restano", async () => {
    await db.exec(readFileSync("supabase/indietro/0035_stato_foto_indietro.sql", "utf8"));
    const col = await q<{ column_name: string }>(
      "select column_name from information_schema.columns where table_name = 'immagini' and column_name in ('stato', 'drive_file_id_corretta', 'ritagli_corretti', 'controllo', 'controllata_il')");
    expect(col).toEqual([]);
    expect(await q("select 1 from information_schema.tables where table_name = 'gallerie_corrette'")).toEqual([]);
    expect(await q(INTERRUTTORI_SQL)).toEqual([]);
    const [n] = await q<{ n: number }>("select count(*)::int n from immagini");
    expect(n.n).toBe(17);
    // e si può riapplicare
    await db.exec(readFileSync("supabase/migrations/0035_stato_foto.sql", "utf8"));
    const [s] = await q<{ n: number }>("select count(*)::int n from immagini where stato = 'da_controllare'");
    expect(s.n).toBe(17);
  });
});
