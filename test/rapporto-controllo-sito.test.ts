/**
 * Rapporto giornaliero di controllo del sito (Daniele, 26/12/2026): AAAA-MM-GG_CONTROLLO_SITO.json.
 * Si prova: l'esito del giro (anche fallito o non partito), le aste online da togliere, i conteggi per categoria,
 * il motivo di ogni mancanza, il campione, che nel file non entrino dati di persone o segreti, le interrogazioni
 * sul database e lo script del Mac mini che scrive il file su Drive.
 */
import { PGlite } from "@electric-sql/pglite";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import {
  campione, catenaFoto, componi, daTogliere, giaDefinitivo, giriGithub, MANCANZE, motivo, MOTIVI, nomeFile, perCategoria, quandoRoma,
  LEGENDA, riassuntoGiro, SQL_RACCOLTE, SQL_RIGHE, SQL_USCITE, type Raccolta, type RigaAsta,
} from "../src/sito/rapporto.js";
import { SUPABASE_FINTO } from "./supabase-finto.js";

const riga = (x: Partial<RigaAsta> & { id: number }): RigaAsta => ({
  categoria: "residenziale", in_vendita: true, stato: "in_corso", vendita: "2027-02-10T10:00", termine: "2027-02-09T12:00",
  termine_passato: false, termine_non_credibile: false, vendita_passata: false, entro_30_giorni: false,
  foto_pvp: 5, foto_altri_portali: 0, pdf_di_foto: false, catena_foto_conclusa: false, siti_controllati: false, ha_perizia: true, perizia_elencata: true, perizia_da_scaricare: false,
  esito: "ok", mq: 80, stima: true, stato_occupazione: "libero", ...x,
});
const raccolta = (x: Partial<Raccolta>): Raccolta => ({
  id: 1, inizio: "2026-12-26T04:00:25.000Z", fine: "2026-12-26T05:43:30.000Z", stato: "ok", richieste: 2211, nuove: 4, aggiornate: 2004, variazioni: 0, errori: 0, ...x,
});

describe("nome del file e ora di Roma", () => {
  it("AAAA-MM-GG_CONTROLLO_SITO.json, con la data di Roma", () => {
    expect(nomeFile("2026-12-26")).toBe("2026-12-26_CONTROLLO_SITO.json");
    expect(quandoRoma(new Date("2026-12-26T08:41:00Z"))).toEqual({ data: "2026-12-26", ora: "09:41" });
    expect(quandoRoma(new Date("2026-12-26T23:30:00Z"))).toEqual({ data: "2026-12-27", ora: "00:30" }); // dopo mezzanotte a Roma
    expect(quandoRoma(new Date("2027-07-01T07:17:00Z"))).toEqual({ data: "2027-07-01", ora: "09:17" }); // ora legale
  });
});

describe("il giro del giorno", () => {
  it("riuscito: raccolta finita bene e indice online scritto dopo", () => {
    const g = riassuntoGiro([raccolta({})], "2026-12-26T05:43:30.405Z", 12);
    expect(g).toMatchObject({ esito: "riuscito", inizio: "2026-12-26T04:00:25.000Z", fine: "2026-12-26T05:43:30.000Z", errori: 0, aste_nuove: 4, aste_aggiornate: 2004, aste_uscite: 12 });
    expect(g.sito.aggiornato_dopo_la_raccolta).toBe(true);
  });
  it("raccolta riuscita ma sito fermo a ieri (caso del 25/12: caricamento su Aruba non riuscito)", () => {
    const g = riassuntoGiro([raccolta({})], "2026-12-25T06:10:00.000Z", 0);
    expect(g.esito).toBe("raccolta riuscita, sito non ancora aggiornato");
    expect(g.sito.aggiornato_dopo_la_raccolta).toBe(false);
  });
  it("fallito, in corso, non partito: il rapporto li dice, con i numeri che ci sono", () => {
    expect(riassuntoGiro([raccolta({ stato: "errore", nuove: 392, aggiornate: 579, errori: 12 })], "2026-12-21T06:00:00Z", null)).toMatchObject({
      esito: "fallito", errori: 12, aste_nuove: 392, aste_aggiornate: 579, aste_uscite: null,
    });
    expect(riassuntoGiro([raccolta({ stato: "interrotta" })], null, 0).esito).toBe("fallito");
    const inCorso = riassuntoGiro([raccolta({ stato: "in_corso", fine: null })], "2026-12-25T06:10:00Z", 0);
    expect(inCorso).toMatchObject({ esito: "in corso", fine: null });
    expect(riassuntoGiro([], "2026-12-25T06:10:00Z", 0)).toMatchObject({ esito: "non partito", inizio: null, fine: null, errori: 0, aste_nuove: 0 });
  });
  it("più raccolte nello stesso giorno: si sommano; conta l'esito dell'ultima", () => {
    const g = riassuntoGiro(
      [raccolta({ id: 1, stato: "errore", nuove: 10, aggiornate: 20, errori: 3, fine: "2026-12-26T04:30:00.000Z" }),
        raccolta({ id: 2, inizio: "2026-12-26T07:00:00.000Z", fine: "2026-12-26T08:00:00.000Z", nuove: 5, aggiornate: 7, errori: 1 })],
      "2026-12-26T08:00:00.200Z", 3,
    );
    expect(g).toMatchObject({ esito: "riuscito", inizio: "2026-12-26T04:00:25.000Z", fine: "2026-12-26T08:00:00.000Z", errori: 4, aste_nuove: 15, aste_aggiornate: 27 });
  });
  it("esecuzioni su GitHub: solo quelle di oggi, solo numeri, stati e orari", () => {
    const json = JSON.stringify([
      { number: 172, event: "workflow_dispatch", status: "completed", conclusion: "success", createdAt: "2026-12-26T04:00:03Z", updatedAt: "2026-12-26T06:04:00Z", altro: "x" },
      { number: 171, event: "schedule", status: "completed", conclusion: "failure", createdAt: "2026-12-25T09:19:04Z", updatedAt: "2026-12-25T09:21:00Z" },
    ]);
    expect(giriGithub(json, "2026-12-26")).toEqual([
      { numero: 172, avvio: "workflow_dispatch", stato: "completed", esito: "success", creato: "2026-12-26T04:00:03Z", aggiornato: "2026-12-26T06:04:00Z" },
    ]);
    expect(giriGithub(undefined, "2026-12-26")).toBe("non misurato");
    expect(giriGithub("non è json", "2026-12-26")).toBe("non misurato");
  });
});

describe("perché un dato manca", () => {
  const senzaFoto = { foto_pvp: 0, foto_altri_portali: 0, pdf_di_foto: false };
  it("foto: «nessuna foto del PVP nel database» NON vuol dire assente alla fonte (i PDF di foto non sono ancora letti)", () => {
    // caso tipico: appartamento senza immagini nel database, catena foto non conclusa
    expect(motivo("foto", riga({ id: 1, ...senzaFoto }), 0)).toBe("non ancora verificato");
    // anche con i siti collegati controllati: finché la catena non ha guardato PVP, perizia e siti, non si sa
    expect(motivo("foto", riga({ id: 1, ...senzaFoto, siti_controllati: true }), 0)).toBe("non ancora verificato");
  });
  it("foto «manca da noi»: PDF di foto tra gli allegati, oppure foto trovate e non ancora online", () => {
    expect(motivo("foto", riga({ id: 1, ...senzaFoto, pdf_di_foto: true }), 0)).toBe("manca da noi");
    expect(motivo("foto", riga({ id: 1, ...senzaFoto, foto_pvp: 6 }), 0)).toBe("manca da noi");
    expect(motivo("foto", riga({ id: 1, ...senzaFoto, foto_altri_portali: 4 }), 0)).toBe("manca da noi");
    // il PDF di foto vale anche a catena conclusa: la foto c'è, tocca a noi
    expect(motivo("foto", riga({ id: 1, ...senzaFoto, pdf_di_foto: true, catena_foto_conclusa: true }), 0)).toBe("manca da noi");
  });
  it("foto «assente alla fonte»: solo dopo che la catena ha guardato PVP, perizia e siti collegati senza trovarne", () => {
    expect(motivo("foto", riga({ id: 1, ...senzaFoto, catena_foto_conclusa: true }), 0)).toBe("assente alla fonte");
    expect(motivo("foto", riga({ id: 1, ...senzaFoto, catena_foto_conclusa: false }), 0)).not.toBe("assente alla fonte");
  });
  it("foto: con foto online non manca niente; asta online che non è nel database = non ancora verificato", () => {
    expect(motivo("foto", riga({ id: 1 }), 5)).toBeNull();
    expect(motivo("foto", riga({ id: 1, ...senzaFoto }), 2)).toBeNull();
    expect(motivo("foto", null, 0)).toBe("non ancora verificato");
  });
  it("oggi la catena foto è spenta: l'interrogazione non segna nessuna asta come guardata fino in fondo", () => {
    expect(SQL_RIGHE).toContain("false catena_foto_conclusa");
  });
  it("perizia: senza allegato è «assente alla fonte» solo con i siti collegati controllati", () => {
    const senza = { ha_perizia: false, perizia_elencata: false, perizia_da_scaricare: false };
    expect(motivo("perizia", riga({ id: 1 }), 0)).toBeNull();
    expect(motivo("perizia", riga({ id: 1, ...senza, siti_controllati: true }), 0)).toBe("assente alla fonte");
    expect(motivo("perizia", riga({ id: 1, ...senza, siti_controllati: false }), 0)).toBe("non ancora verificato");
    // elencata e da scaricare: tocca a noi, qualunque cosa dicano i siti
    expect(motivo("perizia", riga({ id: 1, ha_perizia: false, perizia_elencata: true, perizia_da_scaricare: true }), 0)).toBe("manca da noi");
    // elencata ma segnata non disponibile: non si sa, anche con i siti controllati
    expect(motivo("perizia", riga({ id: 1, ha_perizia: false, perizia_elencata: true, perizia_da_scaricare: false, siti_controllati: true }), 0)).toBe("non ancora verificato");
  });
  it("mq, stima, occupazione senza perizia: stessa regola della perizia", () => {
    const senza = { ha_perizia: false, perizia_elencata: false, perizia_da_scaricare: false, esito: "senza_perizia", mq: null, stima: false, stato_occupazione: null };
    for (const m of ["mq", "stima", "occupazione"] as const) {
      expect(motivo(m, riga({ id: 1, ...senza, siti_controllati: true }), 0)).toBe("assente alla fonte");
      expect(motivo(m, riga({ id: 1, ...senza, siti_controllati: false }), 0)).toBe("non ancora verificato");
      expect(motivo(m, riga({ id: 1, ...senza, perizia_elencata: true, perizia_da_scaricare: true }), 0)).toBe("manca da noi");
    }
  });
  it("mq, stima, occupazione con la perizia: dipendono dalla lettura", () => {
    // perizia presente ma non letta, illeggibile o in errore: tocca a noi
    for (const esito of [null, "perizia_illeggibile", "errore", "senza_perizia"]) {
      expect(motivo("mq", riga({ id: 1, esito, mq: null }), 0)).toBe("manca da noi");
    }
    // letta: il dato c'è, oppure non è stato trovato
    expect(motivo("mq", riga({ id: 1 }), 0)).toBeNull();
    expect(motivo("mq", riga({ id: 1, mq: null }), 0)).toBe("non ancora verificato");
    expect(motivo("stima", riga({ id: 1, stima: false }), 0)).toBe("non ancora verificato");
    expect(motivo("mq", riga({ id: 1, esito: "lotto_non_trovato", mq: null }), 0)).toBe("non ancora verificato");
    // occupazione «altro» o mancante non è un dato utile (come sul sito: «da verificare»)
    expect(motivo("occupazione", riga({ id: 1, stato_occupazione: "altro" }), 0)).toBe("non ancora verificato");
    expect(motivo("occupazione", riga({ id: 1, stato_occupazione: "occupato dal debitore" }), 0)).toBeNull();
    // un valore rimasto da una lettura non riuscita non conta come presente
    expect(motivo("mq", riga({ id: 1, esito: "errore", mq: 70 }), 0)).toBe("manca da noi");
  });
  it("la legenda dice le stesse regole", () => {
    expect(Object.keys(LEGENDA).slice(0, 3)).toEqual(["manca da noi", "assente alla fonte", "non ancora verificato"]);
    expect(LEGENDA["manca da noi"]).toContain("PDF di foto");
    expect(LEGENDA["manca da noi"]).toContain("foto trovate e non ancora online");
    expect(LEGENDA["assente alla fonte"]).toContain("solo dopo che la catena foto ha guardato PVP, perizia e siti collegati");
    expect(LEGENDA["assente alla fonte"]).toContain("siti collegati controllati");
    expect(LEGENDA["non ancora verificato"]).toContain("Tutti gli altri casi");
    // niente più la frase sbagliata della prima versione
    expect(JSON.stringify(LEGENDA)).not.toContain("nessuna foto del PVP (le sole");
  });
});

describe("conteggi per categoria e aste da togliere", () => {
  const righe = new Map<number, RigaAsta>([
    riga({ id: 1 }), // completa, con foto
    riga({ id: 2, foto_pvp: 0, foto_altri_portali: 4, entro_30_giorni: true }), // nessuna foto PVP, foto trovate su altri portali
    riga({ id: 3, foto_pvp: 0, pdf_di_foto: true, entro_30_giorni: true, siti_controllati: true, ha_perizia: false, perizia_elencata: false, esito: null, mq: null, stima: false, stato_occupazione: null }),
    riga({ id: 4, categoria: "box", esito: null, mq: null, stima: false, stato_occupazione: null }),
    riga({ id: 5, categoria: "box", termine_passato: true }), // termine passato davvero
    riga({ id: 6, termine_non_credibile: true }), // termine impossibile: non è scaduta
    riga({ id: 7, in_vendita: false, stato: "sospesa" }),
    riga({ id: 8, in_vendita: false, stato: "revocata", foto_pvp: 0 }), // nessuna foto trovata, catena non conclusa
  ].map((r) => [r.id, r]));
  const indice = [{ id: 1, foto: 5 }, { id: 2, foto: 0 }, { id: 3, foto: 0 }, { id: 4, foto: 2 }, { id: 5, foto: 1 }, { id: 6, foto: 1 }, { id: 7, foto: 1 }, { id: 8, foto: 0 }, { id: 99, foto: 0 }];

  it("per categoria: totale, foto, perizia, mq, stima, occupazione, vendita entro 30 giorni senza foto", () => {
    const c = perCategoria(indice, righe);
    expect(c.residenziale).toMatchObject({ totale: 6, con_foto: 3, senza_foto: 3, senza_perizia: 1, senza_mq: 1, senza_stima: 1, senza_occupazione: 1, vendita_entro_30_giorni_senza_foto: 2, senza_foto_con_pdf_di_foto: 1, senza_foto_ma_con_foto_di_altri_portali: 1 });
    expect(c.box).toMatchObject({ totale: 2, con_foto: 2, senza_foto: 0, senza_perizia: 0, senza_mq: 1, senza_stima: 1, senza_occupazione: 1 });
    expect(c["non nel database"]).toMatchObject({ totale: 1, senza_foto: 1 });
    expect(c.tutte.totale).toBe(9);
    // ogni mancanza ha i tre motivi, e la somma dei motivi è il numero di aste a cui manca il dato
    for (const cat of Object.values(c)) {
      for (const m of MANCANZE) expect(Object.keys(cat.mancanze[m])).toEqual([...MOTIVI]);
      const somma = (m: (typeof MANCANZE)[number]) => MOTIVI.reduce((s, x) => s + cat.mancanze[m][x], 0);
      expect(somma("foto")).toBe(cat.senza_foto);
      expect(somma("perizia")).toBe(cat.senza_perizia);
      expect(somma("mq")).toBe(cat.senza_mq);
      expect(somma("stima")).toBe(cat.senza_stima);
      expect(somma("occupazione")).toBe(cat.senza_occupazione);
    }
    // senza foto online: la 2 (foto di altri portali) e la 3 (PDF di foto) mancano da noi; la 8 non si sa ancora
    expect(c.residenziale.mancanze.foto).toEqual({ "assente alla fonte": 0, "manca da noi": 2, "non ancora verificato": 1 });
    // la 3 non ha perizia e i siti collegati sono stati controllati: assente alla fonte, e così mq, stima e occupazione
    expect(c.residenziale.mancanze.perizia).toEqual({ "assente alla fonte": 1, "manca da noi": 0, "non ancora verificato": 0 });
    expect(c.residenziale.mancanze.mq).toEqual({ "assente alla fonte": 1, "manca da noi": 0, "non ancora verificato": 0 });
    // l'asta online che non è nel database: tutto «non ancora verificato»
    for (const m of MANCANZE) expect(c["non nel database"].mancanze[m]).toEqual({ "assente alla fonte": 0, "manca da noi": 0, "non ancora verificato": 1 });
    expect(c.box.mancanze.mq).toEqual({ "assente alla fonte": 0, "manca da noi": 1, "non ancora verificato": 0 });
  });
  it("da togliere: termine passato, sospese o revocate, con numero e id; il termine impossibile sta a parte", () => {
    const t = daTogliere(indice, righe);
    expect(t.termine_passato).toEqual({ numero: 1, id: [5] });
    expect(t.termine_non_credibile).toEqual({ numero: 1, id: [6] });
    expect(t.sospese_o_revocate).toEqual({ numero: 2, id: [7, 8], per_stato: { sospesa: 1, revocata: 1 } });
    expect(t.vendita_passata).toEqual({ numero: 0, id: [] });
    expect(t.non_nel_database).toEqual({ numero: 1, id: [99] });
  });
});

describe("campione di cinque aste", () => {
  const righe = new Map<number, RigaAsta>();
  const indice: { id: number; foto: number }[] = [];
  for (let id = 100; id < 140; id++) { righe.set(id, riga({ id })); indice.push({ id, foto: id % 4 === 0 ? 3 : 0 }); }
  righe.set(200, riga({ id: 200, termine_passato: true })); indice.push({ id: 200, foto: 9 });
  righe.set(201, riga({ id: 201, termine_non_credibile: true })); indice.push({ id: 201, foto: 9 });
  righe.set(202, riga({ id: 202, in_vendita: false })); indice.push({ id: 202, foto: 9 });
  righe.set(203, riga({ id: 203, vendita: "2026-12-27T09:00" })); indice.push({ id: 203, foto: 9 }); // vendita domani: troppo vicina
  const sito = "https://www.asteonlineitalia.it";

  it("cinque aste, tre con foto, con foto, termine e data attesi; mai scadute, sospese o con il termine sbagliato", () => {
    const c = campione(indice, righe, "2026-12-26", sito, "2026-12-26T09:41");
    expect(c).toHaveLength(5);
    expect(c.filter((x) => x.foto > 0)).toHaveLength(3);
    for (const x of c) {
      expect(x.id).toBeLessThan(140);
      expect(x).toEqual({ id: x.id, foto: x.id % 4 === 0 ? 3 : 0, termine: "2027-02-09T12:00", data: "2027-02-10T10:00", pagina: `${sito}/#asta/${x.id}`, dati: `${sito}/dati/aste/${x.id}.json` });
    }
  });
  it("nello stesso giorno sempre le stesse, il giorno dopo altre", () => {
    const oggi = campione(indice, righe, "2026-12-26", sito, "2026-12-26T09:41").map((x) => x.id);
    expect(campione([...indice].reverse(), righe, "2026-12-26", sito, "2026-12-26T09:55").map((x) => x.id)).toEqual(oggi);
    expect(campione(indice, righe, "2026-12-27", sito, "2026-12-27T09:41").map((x) => x.id)).not.toEqual(oggi);
  });
  it("con meno di cinque aste buone restituisce quelle che ci sono", () => {
    expect(campione(indice.slice(0, 2), righe, "2026-12-26", sito, "2026-12-26T09:41")).toHaveLength(2);
    expect(campione([], righe, "2026-12-26", sito, "2026-12-26T09:41")).toEqual([]);
  });
});

describe("il file", () => {
  const ingressi = {
    quando: new Date("2026-12-26T08:41:00Z"), sito: "https://www.asteonlineitalia.it",
    indice: { aggiornato: "2026-12-26T05:43:30.405Z", aste: [{ id: 1, foto: 5 }, { id: 2, foto: 0 }] },
    righe: [riga({ id: 1 }), riga({ id: 2, foto_pvp: 0 })], raccolte: [raccolta({})], uscite: 7,
  };
  it("ha le parti richieste; è definitivo solo a giro riuscito", () => {
    const r = componi(ingressi);
    expect(Object.keys(r)).toEqual(["file", "versione", "data", "scritto_il", "ora_di_roma", "definitivo", "giro", "elenco_aste", "aste_online", "visibili_da_togliere", "categorie", "catena_foto", "campione", "legenda"]);
    expect(r).toMatchObject({ file: "2026-12-26_CONTROLLO_SITO.json", data: "2026-12-26", ora_di_roma: "09:41", definitivo: true, aste_online: 2, elenco_aste: "indice online" });
    expect(r.giro).toMatchObject({ esito: "riuscito", aste_uscite: 7, github: "non misurato" });
    expect(componi({ ...ingressi, raccolte: [raccolta({ stato: "errore" })] })).toMatchObject({ definitivo: false, giro: { esito: "fallito" } });
    expect(componi({ ...ingressi, raccolte: [] })).toMatchObject({ definitivo: false, giro: { esito: "non partito" } });
  });
  it("catena foto: i campi ci sono, tutti «non misurato»", () => {
    const c = catenaFoto();
    const { nota, ...campi } = c;
    expect(Object.keys(campi)).toEqual(["alla_fonte", "scaricate", "scartate", "convertite", "caricate", "dichiarate", "verificate_online"]);
    for (const v of Object.values(campi)) expect(v).toBe("non misurato");
    expect(nota).toContain("non misurato");
  });
  it("se l'indice online non si legge il rapporto esce lo stesso, e lo dice", () => {
    const r = componi({ ...ingressi, indice: null });
    expect(r.elenco_aste).toContain("database");
    expect(r.aste_online).toBe(2);
    expect(r.definitivo).toBe(false); // senza indice non si sa se il sito è aggiornato
  });
  it("nessun dato di clienti, nome di persona o segreto: solo chiavi previste, numeri, date e stati", () => {
    const r = componi({ ...ingressi, giriGithub: JSON.stringify([{ number: 172, event: "workflow_dispatch", status: "completed", conclusion: "success", createdAt: "2026-12-26T04:00:03Z" }]) });
    const testo = JSON.stringify(r);
    const chiavi = new Set<string>();
    const visita = (x: unknown) => { if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) { if (!/^\d+$/.test(k)) chiavi.add(k); visita(v); } };
    visita(r);
    for (const k of chiavi) expect(k).not.toMatch(/mail|nome|cognome|telefono|recapito|cliente|password|token|segret|secret|chiave|codice_fiscale|indirizzo|descr|messaggio/i);
    expect(testo).not.toMatch(/@|postgres(ql)?:\/\/|ftp:\/\//i);
    // il programma non legge mai tabelle di clienti, richieste o pagamenti
    const sorgente = readFileSync("src/sito/rapporto.ts", "utf8");
    for (const tabella of ["richieste", "clienti", "pagamenti", "fatture", "iscrizioni", "omaggi", "messaggio_errore"]) {
      expect(sorgente).not.toMatch(new RegExp(`(from|join)\\s+${tabella}\\b|\\b${tabella === "messaggio_errore" ? tabella : "__mai__"}\\b`));
    }
    expect(sorgente).toContain('set default_transaction_read_only = on');
  });
  it("il file definitivo non si riscrive; uno provvisorio o rovinato sì", () => {
    const dir = mkdtempSync(join(tmpdir(), "controllo-"));
    const f = join(dir, "x.json");
    expect(giaDefinitivo(f)).toBe(false);
    writeFileSync(f, JSON.stringify({ definitivo: false }));
    expect(giaDefinitivo(f)).toBe(false);
    writeFileSync(f, "{ rovinato");
    expect(giaDefinitivo(f)).toBe(false);
    writeFileSync(f, JSON.stringify({ definitivo: true }, null, 1));
    expect(giaDefinitivo(f)).toBe(true);
    // prima delle 09:30 si scrive solo a giro concluso; con --comunque sempre
    const sorgente = readFileSync("src/sito/rapporto.ts", "utf8");
    expect(sorgente).toContain("if (!rapporto.definitivo && !comunque) {");
  });
});

describe("interrogazioni sul database", () => {
  let db: PGlite;
  const q = async <T = any>(sql: string, params?: unknown[]) => (await db.query<T>(sql, params as any[])).rows as T[];
  const ADESSO = "(now() at time zone 'Europe/Rome')";

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(SUPABASE_FINTO);
    for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
      await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
    }
    const asta = (id: number, stato: string, flg: string, vendita: string, termine: string | null, pubbl: string) =>
      q(`insert into aste (id_annuncio, categoria, stato, stato_annuncio_pvp, dettaglio_completo, data_ora_vendita, termine_offerte, data_pubblicazione)
         values ($1, 'residenziale', $2, $3, true, ${ADESSO} ${vendita}, ${termine ? `${ADESSO} ${termine}` : "null"}, (${ADESSO} ${pubbl})::date)`, [id, stato, flg]);
    await asta(1, "in_corso", "P", "+ interval '10 days'", "+ interval '9 days'", "- interval '40 days'"); // regolare
    await asta(2, "in_corso", "P", "+ interval '3 days'", "- interval '2 days'", "- interval '40 days'"); // termine passato
    await asta(3, "in_corso", "P", "+ interval '20 days'", "- interval '350 days'", "- interval '30 days'"); // termine impossibile
    await asta(4, "sospesa", "C", "+ interval '50 days'", "+ interval '49 days'", "- interval '40 days'"); // sospesa oggi
    await asta(5, "in_corso", "P", "- interval '3 hours'", "- interval '1 day'", "- interval '40 days'"); // vendita passata da tre ore
    await asta(6, "in_corso", "P", "- interval '10 days'", "- interval '11 days'", "- interval '60 days'"); // uscita da tempo
    await q(`insert into immagini (id_annuncio, ordine, url_pvp, fonte) values (1, 1, 'u', 'pvp'), (1, 2, 'u', 'pvp'), (2, 1, 'u', 'astalegale')`);
    // PDF di foto (dal nome) e nomi che non lo sono: planimetria con «rilievo», avviso
    await q(`insert into allegati (id_allegato, id_annuncio, tipo, nome_file, link_pvp, drive_file_id) values
             (21, 3, 'ALTRO', 'Documentazione fotografica lotto 1.pdf', 'l', 'x'), (22, 4, null, 'rilievo planimetrico.pdf', 'l', 'x'),
             (23, 5, 'ALTRO', 'FOTO.PDF', 'l', null), (24, 1, 'ALTRO', 'foto esterno.jpg', 'l', 'x')`);
    // siti collegati: controllati senza errori per la 4; con un errore per la 5; mai per le altre
    await q(`insert into fonti_esterne (id_annuncio, sito, url, esito) values (4, 'fallco', 'u', 'niente'), (5, 'fallco', 'u', 'niente'), (5, 'astegiudiziarie', 'u', 'errore')`);
    await q(`insert into allegati (id_allegato, id_annuncio, tipo, nome_file, link_pvp, drive_file_id) values
             (11, 1, 'PERIZ', 'perizia.pdf', 'l', 'abc'), (12, 2, 'PERIZ', 'perizia.pdf', 'l', null),
             (13, 3, 'PERIZ', 'perizia.pdf', 'l', 'non-disponibile'), (14, 4, 'AVEND', 'avviso.pdf', 'l', 'def')`);
    await q(`insert into caratteristiche (id_annuncio, esito, mq, valore_stima, stato_occupazione, dati) values
             (1, 'ok', 85, 120000, 'libero', '{}'), (3, 'perizia_illeggibile', null, null, null, '{}')`);
    await q(`insert into variazioni (id_annuncio, campo, valore_prima, valore_dopo) values (4, 'stato', 'in_corso', 'sospesa')`);
    await q(`insert into esecuzioni (inizio, fine, stato, richieste, nuove, aggiornate, variazioni, errori, messaggio_errore) values
             (now() - interval '1 minute', now(), 'ok', 2211, 4, 2004, 1, 0, null)`);
  }, 60000);

  it("una riga per asta con quello che serve per contare e classificare", async () => {
    const r = Object.fromEntries((await q<any>(SQL_RIGHE, [[1, 2, 3, 4, 5, 999]])).map((x) => [Number(x.id), x]));
    expect(Object.keys(r).map(Number).sort()).toEqual([1, 2, 3, 4, 5]); // la 999 non esiste
    expect(r[1]).toMatchObject({ categoria: "residenziale", in_vendita: true, termine_passato: false, termine_non_credibile: false, vendita_passata: false, entro_30_giorni: true, foto_pvp: 2, foto_altri_portali: 0, pdf_di_foto: false, catena_foto_conclusa: false, siti_controllati: false, ha_perizia: true, perizia_elencata: true, perizia_da_scaricare: false, esito: "ok", mq: 85, stima: true, stato_occupazione: "libero" });
    expect(r[2]).toMatchObject({ termine_passato: true, termine_non_credibile: false, foto_pvp: 0, foto_altri_portali: 1, pdf_di_foto: false, ha_perizia: false, perizia_elencata: true, perizia_da_scaricare: true, esito: null, stima: false });
    // termine impossibile: non conta come passato; ha un PDF di foto
    expect(r[3]).toMatchObject({ termine_passato: false, termine_non_credibile: true, pdf_di_foto: true, ha_perizia: false, perizia_elencata: true, perizia_da_scaricare: false, esito: "perizia_illeggibile" });
    // «rilievo planimetrico» non è un PDF di foto; siti collegati controllati senza errori
    expect(r[4]).toMatchObject({ in_vendita: false, stato: "sospesa", entro_30_giorni: false, ha_perizia: false, perizia_elencata: false, pdf_di_foto: false, siti_controllati: true });
    // vendita passata: non è più «termine passato con vendita futura»; un controllo in errore non vale come controllato
    expect(r[5]).toMatchObject({ vendita_passata: true, termine_passato: false, pdf_di_foto: true, siti_controllati: false });
    // dalle righe del database al motivo
    const m = (id: number, campo: "foto" | "perizia") => motivo(campo, { ...r[id], id }, 0);
    expect(m(3, "foto")).toBe("manca da noi"); // PDF di foto
    expect(m(2, "foto")).toBe("manca da noi"); // foto trovate su un altro portale
    expect(m(4, "foto")).toBe("non ancora verificato"); // niente trovato, catena non conclusa
    expect(m(4, "perizia")).toBe("assente alla fonte"); // nessun allegato, siti controllati
    expect(m(5, "perizia")).toBe("non ancora verificato"); // nessun allegato, un sito in errore
    expect(r[1].vendita).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  });
  it("aste uscite dall'ultima raccolta: per data (5) e per stato (4); non quelle uscite prima (6)", async () => {
    const ieri = new Date(Date.now() - 86_400_000).toISOString();
    expect((await q<{ n: number }>(SQL_USCITE, [ieri]))[0].n).toBe(2);
    // finestra che parte adesso: niente
    expect((await q<{ n: number }>(SQL_USCITE, [new Date(Date.now() + 60_000).toISOString()]))[0].n).toBe(0);
  });
  it("raccolte di oggi: solo numeri, stato e orari", async () => {
    const r = await q<any>(SQL_RACCOLTE);
    expect(r).toHaveLength(1);
    expect(Object.keys(r[0]).sort()).toEqual(["aggiornate", "errori", "fine", "id", "inizio", "nuove", "richieste", "stato", "variazioni"]);
  });
});

describe("Mac mini: scrive il file su Drive a fine giro e comunque entro le 10:00", () => {
  const sh = readFileSync("scripts/mac/controllo-sito.sh", "utf8");
  const plist = readFileSync("scripts/mac/it.asteonline.controllo-sito.plist", "utf8");
  it("lo script è valido e scrive solo nella cartella con l'identificativo giusto", () => {
    execFileSync("zsh", ["-n", "scripts/mac/controllo-sito.sh"]);
    expect(sh).toContain("CARTELLA_ID=1aqNXCD18zd18YNkefVv__rQ8XB7lEtNj");
    expect(sh).toContain(`if id=$(xattr -p 'com.google.drivefs.item-id#S' "$d" 2>/dev/null); then`);
    expect(sh).toContain('if [[ "$id" == "$CARTELLA_ID" ]]; then');
    expect(sh).toContain('file="${oggi}_CONTROLLO_SITO.json"');
  });
  it("dalle 09:30 scrive comunque; il file definitivo non si rifà; se il programma fallisce resta un file che lo dice", () => {
    expect(sh).toMatch(/\(\( adesso >= 930 \)\) && comunque=true/);
    expect(sh).toContain("$comunque && opzioni+=(--comunque)");
    // il definitivo si ricorda in un file locale: da launchd lo script non può rileggere il file su Drive
    expect(sh).toContain('[[ "$(cat "$FATTO" 2>/dev/null)" == "$oggi" ]] && exit 0');
    expect(sh).toContain('[[ "$esito" == *"Rapporto definitivo scritto"* || "$esito" == *"già definitivo"* ]] && print -r -- "$oggi" > "$FATTO"');
    expect(sh).toContain('"rapporto": "non riuscito"');
    expect(sh).toMatch(/adesso < 500 \|\| adesso > 1345/);
  });
  it("un passaggio ogni 15 minuti, e lo script di prova non scrive", () => {
    expect(plist).toMatch(/<key>StartInterval<\/key>\s*<integer>900<\/integer>/);
    expect(plist).toContain("AsteServizio/controllo-sito.sh");
    expect(sh).toMatch(/if \$prova; then\n\s+echo "esecuzioni di GitHub lette:.*>&2\n\s+GIRI_GITHUB=.*\$programma\n\s+exit \$\?/);
  });
  it("da launchd macOS lascia a ogni programma solo i propri file nella cartella di Drive: lo script ne tiene conto", () => {
    // l'identificativo non si legge da launchd: vale solo il percorso verificato da un avvio dal terminale
    expect(sh).toContain('mkdir -p "$BASE" && print -r -- "$d" > "$VERIFICATA"');
    expect(sh).toContain('elif [[ -d "$d" && "$(cat "$VERIFICATA" 2>/dev/null)" == "$d" ]]; then');
    // nella cartella di Drive scrive solo node: lo script non ci scrive mai direttamente (nemmeno il file di ripiego)
    expect(sh).not.toMatch(/>\s*"\$dest/);
    expect(sh).toContain(`TESTO="$testo" node -e 'require("fs").writeFileSync(process.argv[1], process.env.TESTO + "\\n")' "$dest/$file"`);
    // e non ci legge: niente grep, cat o ls sulla cartella
    expect(sh).not.toMatch(/(grep|cat|ls|head)\b[^\n|]*"\$dest/);
    // un solo processo node con un tempo massimo: una lettura bloccata non ferma i passaggi successivi
    expect(sh).toContain("programma=(perl -e 'alarm shift; exec @ARGV' $TEMPO_MAX node --import tsx src/sito/rapporto.ts)");
    expect(sh).not.toContain("npx tsx");
    // la prova dice su stderr cosa trova (serve lanciata da launchd, prima di installare)
    expect(sh).toContain('echo "cartella di Drive: trovata ($come)" >&2');
    expect(sh).toContain('echo "cartella di Drive: NON trovata" >&2');
  });
  it("l'indirizzo del database non si copia e non si stampa; la copia del codice non è la cartella di lavoro", () => {
    expect(sh).not.toMatch(/cat\s+"?\$ENV_FILE|source\s+"?\$ENV_FILE|echo.*DATABASE_URL/);
    expect(sh).toContain('DOTENV_CONFIG_PATH="$ENV_FILE"');
    expect(sh).toContain('COPIA="$BASE/asteonline-italia"');
    expect(sh).not.toMatch(/cd "?\$HOME\/asteonline-italia/);
    expect(JSON.parse(readFileSync("package.json", "utf8")).scripts["sito:rapporto"]).toBe("tsx src/sito/rapporto.ts");
  });
});
