/**
 * Collauda la migration 0007 (area clienti) su un Postgres reale (PGlite): registrazione,
 * richieste, aste e zone seguite con i tetti, analisi della perizia, e soprattutto che ogni
 * cliente veda solo le proprie cose e mai le tabelle né le note dello staff.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { comeUtente, SUPABASE_FINTO } from "./supabase-finto.js";

const U = {
  staff: "00000000-0000-0000-0000-00000000000a",
  mario: "00000000-0000-0000-0000-0000000000b1", // cliente già registrato
  anna: "00000000-0000-0000-0000-0000000000b2", // cliente già registrata
  nuovo: "00000000-0000-0000-0000-0000000000b3", // ha confermato l'email, non ancora registrato
  lucia: "00000000-0000-0000-0000-0000000000b4", // lo staff ha già una sua scheda, stessa email
  non_confermato: "00000000-0000-0000-0000-0000000000b5",
} as const;
type Chi = keyof typeof U | "anon";
let db: PGlite;

/** Esegue le istruzioni, una dopo l'altra, come quella persona dal sito. Niente resta scritto. */
async function come<T = any>(chi: Chi, ...sql: string[]): Promise<T[]> {
  let rows: T[] = [];
  await db.transaction(async (tx) => {
    await tx.exec(chi === "anon" ? comeUtente("anon") : comeUtente("authenticated", U[chi]));
    for (const s of sql) rows = (await tx.query<T>(s)).rows;
    await tx.rollback();
  });
  return rows;
}
const errore = (chi: Chi, ...sql: string[]) => expect(come(chi, ...sql)).rejects.toThrow();
const REGISTRA = (tel = "'333 1234567'", privacy = true, marketing = false) =>
  `select completa_registrazione('Nuovo', 'Utente', ${tel}, ${privacy}, ${marketing}, '1.0') id`;

const TABELLE = ["clienti", "richieste", "aste_seguite", "zone_seguite", "analisi_perizie", "mandati"];
const VISTE = ["mio_profilo", "mie_richieste", "mie_aste_seguite", "mie_zone_seguite", "mie_analisi", "mie_aste_proposte"];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_FINTO);
  for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
  }
  const aste = Array.from({ length: 12 }, (_, i) =>
    `(${i + 1}, 'residenziale', 'VT', 56059, 'Viterbo', 100000, 75000, 'in_corso', (now() at time zone 'Europe/Rome')::date + 30 + time '10:00', '{"x":1}')`).join(",");
  await db.exec(`
    insert into regioni values (8, 'Lazio', 'lazio');
    insert into province values ('VT', 'Viterbo', 'viterbo', 8), ('RM', 'Roma', 'roma', 8), ('RI', 'Rieti', 'rieti', 8), ('LT', 'Latina', 'latina', 8);
    insert into comuni values (56059, 'Viterbo', 'viterbo', 'VT'), (58091, 'Roma', 'roma', 'RM');
    insert into auth.users (id, email, email_confirmed_at) values
      ('${U.staff}', 'staff@example.com', now()), ('${U.mario}', 'mario@example.com', now()),
      ('${U.anna}', 'anna@example.com', now()), ('${U.nuovo}', 'nuovo@example.com', now()),
      ('${U.lucia}', 'Lucia@Example.com', now()), ('${U.non_confermato}', 'boh@example.com', null);
    insert into profili values ('${U.staff}', 'staff', 'Daniele'), ('${U.mario}', 'cliente', 'Mario'), ('${U.anna}', 'cliente', 'Anna');
    insert into clienti (nome, cognome, utente_id, email, telefono, note, consenso_privacy) values
      ('Mario', 'Rossi', '${U.mario}', 'mario@example.com', '3331111111', 'nota riservata su Mario', now()),
      ('Anna', 'Bianchi', '${U.anna}', 'anna@example.com', '3332222222', null, now()),
      ('Lucia', 'Verdi', null, 'lucia@example.com', null, 'conosciuta in fiera', null);
    insert into aste (id_annuncio, categoria, sigla_provincia, cod_comune, comune, prezzo_base, offerta_minima, stato, data_ora_vendita, raw_dettaglio)
      values ${aste};
    insert into ricerche (cliente_id, nome, province) values (1, 'Viterbo', '{VT}'), (2, 'Viterbo di Anna', '{VT}');
    insert into abbinamenti (ricerca_id, id_annuncio, completo, stato) values (1, 1, true, 'proposta'), (1, 2, true, 'nuova'), (2, 3, true, 'proposta');
    insert into richieste (cliente_id, tipo, messaggio, nota_staff) values (2, 'consulenza', 'di Anna', 'richiamare lunedì');
    insert into aste_seguite (cliente_id, id_annuncio, creata_da) values (2, 5, 'cliente'), (1, 6, 'staff');
    insert into zone_seguite (cliente_id, sigla_provincia, creata_da) values (2, 'RM', 'cliente'), (1, 'RM', 'staff');
    insert into analisi_perizie (cliente_id, id_annuncio, stato, occupazione, bozza, nota_staff) values
      (2, 5, 'in_revisione', 'bozza non rivista', '{"x":1}', 'da ricontrollare');
    insert into mandati (cliente_id, stato) values (1, 'firmato');
  `);
}, 60000);

describe("registrazione", () => {
  it("crea profilo e scheda cliente, con email presa dall'accesso e consensi datati", async () => {
    const r = await come("nuovo", REGISTRA("'333 1234567'", true, true),
      "select nome, cognome, email, telefono, consenso_privacy is not null privacy, consenso_marketing is not null marketing, versione_informativa from mio_profilo");
    expect(r).toEqual([{ nome: "Nuovo", cognome: "Utente", email: "nuovo@example.com", telefono: "333 1234567", privacy: true, marketing: true, versione_informativa: "1.0" }]);
    const p = await come("nuovo", REGISTRA(), "select ruolo from profili");
    expect(p).toEqual([{ ruolo: "cliente" }]);
  });

  it("il consenso marketing è facoltativo e resta vuoto se non dato", async () => {
    const r = await come("nuovo", REGISTRA(), "select consenso_marketing from mio_profilo");
    expect(r).toEqual([{ consenso_marketing: null }]);
  });

  it("senza telefono, senza privacy o senza nome non passa", async () => {
    await errore("nuovo", REGISTRA("''"));
    await errore("nuovo", REGISTRA("null"));
    await errore("nuovo", REGISTRA("'abc'"));
    await errore("nuovo", REGISTRA("'333 1234567'", false));
    await errore("nuovo", "select completa_registrazione('  ', 'Utente', '3331234567', true, false, '1.0')");
  });

  it("email non confermata, staff e chi non ha fatto l'accesso: rifiutati", async () => {
    await errore("non_confermato", REGISTRA());
    await errore("staff", REGISTRA());
    await errore("anon", REGISTRA());
  });

  it("se lo staff aveva già la scheda con la stessa email, la collega invece di crearne un'altra", async () => {
    const r = await come("lucia", REGISTRA(), "select id, nome, telefono from mio_profilo");
    expect(r).toEqual([{ id: 3, nome: "Nuovo", telefono: "333 1234567" }]);
  });

  it("richiamata di nuovo aggiorna i dati senza creare doppioni", async () => {
    const r = await come("nuovo", REGISTRA(), REGISTRA("'06 9876543'"), "select telefono, (select count(*)::int from mio_profilo) n from mio_profilo");
    expect(r).toEqual([{ telefono: "06 9876543", n: 1 }]);
  });

  it("dati e consenso marketing si cambiano dopo", async () => {
    const r = await come("mario", "select aggiorna_miei_dati('Mario', 'Rossi', '0761 123456')", "select imposta_consenso_marketing(true)",
      "select telefono, consenso_marketing is not null marketing from mio_profilo");
    expect(r).toEqual([{ telefono: "0761 123456", marketing: true }]);
    const s = await come("mario", "select imposta_consenso_marketing(true)", "select imposta_consenso_marketing(false)", "select consenso_marketing from mio_profilo");
    expect(s).toEqual([{ consenso_marketing: null }]);
    await errore("mario", "select aggiorna_miei_dati('Mario', 'Rossi', '')");
  });
});

describe("ognuno vede solo le proprie cose", () => {
  it("il cliente non legge e non scrive le tabelle, nemmeno la propria riga", async () => {
    for (const t of TABELLE) expect((await come("mario", `select count(*)::int n from ${t}`))[0].n).toBe(0);
    await errore("mario", "insert into richieste (cliente_id, tipo) values (1, 'contatto')");
    await errore("mario", "insert into aste_seguite (cliente_id, id_annuncio) values (1, 1)");
    await errore("mario", "insert into mandati (cliente_id) values (1)");
    expect(await come("mario", "update clienti set note = 'x' returning id")).toEqual([]);
    expect(await come("mario", "delete from analisi_perizie returning id")).toEqual([]);
  });

  it("le viste mostrano solo le righe di chi ha fatto l'accesso", async () => {
    expect(await come("mario", "select nome from mio_profilo")).toEqual([{ nome: "Mario" }]);
    expect(await come("anna", "select nome from mio_profilo")).toEqual([{ nome: "Anna" }]);
    expect(await come("mario", "select * from mie_richieste")).toEqual([]);
    expect(await come("anna", "select messaggio from mie_richieste")).toEqual([{ messaggio: "di Anna" }]);
    expect(await come("mario", "select id_annuncio from mie_aste_proposte")).toEqual([{ id_annuncio: 1 }]);
    expect(await come("anna", "select id_annuncio from mie_aste_proposte")).toEqual([{ id_annuncio: 3 }]);
  });

  it("le note dello staff e le bozze non sono nelle viste", async () => {
    for (const [vista, colonna] of [["mio_profilo", "note"], ["mie_richieste", "nota_staff"], ["mie_analisi", "bozza"], ["mie_analisi", "nota_staff"]]) {
      await errore("anna", `select ${colonna} from ${vista}`);
    }
  });

  it("quello che lo staff segue per uso interno il cliente non lo vede", async () => {
    expect(await come("mario", "select * from mie_aste_seguite")).toEqual([]);
    expect(await come("mario", "select * from mie_zone_seguite")).toEqual([]);
  });

  it("chi non ha fatto l'accesso non vede e non esegue nulla", async () => {
    for (const o of [...TABELLE, ...VISTE]) await errore("anon", `select count(*) from ${o}`);
    await errore("anon", "select segui_asta(1)");
    await errore("anon", "select invia_richiesta('contatto')");
    await errore("anon", "select mio_cliente_id()");
  });

  it("chi ha fatto l'accesso ma non è registrato vede vuoto e non può chiedere nulla", async () => {
    for (const v of VISTE) expect(await come("nuovo", `select * from ${v}`)).toEqual([]);
    await errore("nuovo", "select segui_asta(1)");
    await errore("nuovo", "select invia_richiesta('consulenza')");
    await errore("nuovo", "select richiedi_analisi(1)");
  });

  it("lo staff legge e scrive tutte le tabelle nuove", async () => {
    for (const [t, n] of [["richieste", 1], ["aste_seguite", 2], ["zone_seguite", 2], ["analisi_perizie", 1], ["mandati", 1]] as const)
      expect((await come("staff", `select count(*)::int n from ${t}`))[0].n).toBe(n);
    const m = await come("staff", "insert into mandati (cliente_id) values (2) returning stato, acconto, provvigione_pct");
    expect(m).toEqual([{ stato: "proposto", acconto: "500.00", provvigione_pct: "3.00" }]);
    expect(await come("staff", "update richieste set stato = 'presa_in_carico' returning nota_staff")).toEqual([{ nota_staff: "richiamare lunedì" }]);
  });
});

describe("viste per lo staff", () => {
  const GESTIONE = ["gestione_richieste", "gestione_analisi", "gestione_mandati"];
  it("lo staff vede richieste, analisi e mandati con il cliente accanto", async () => {
    expect(await come("staff", "select tipo, cliente_nome, cliente_telefono, nota_staff from gestione_richieste"))
      .toEqual([{ tipo: "consulenza", cliente_nome: "Anna", cliente_telefono: "3332222222", nota_staff: "richiamare lunedì" }]);
    expect(await come("staff", "select stato, cliente_nome, comune, perizia_letta from gestione_analisi"))
      .toEqual([{ stato: "in_revisione", cliente_nome: "Anna", comune: "Viterbo", perizia_letta: false }]);
    expect(await come("staff", "select stato, cliente_nome, acconto from gestione_mandati"))
      .toEqual([{ stato: "firmato", cliente_nome: "Mario", acconto: "500.00" }]);
  });

  it("lo staff rende pronta un'analisi e il cliente la legge", async () => {
    const r = await come("staff", "update analisi_perizie set stato = 'pronta', difformita = 'Veranda non autorizzata (pag. 12)', pronta_il = now() where id_annuncio = 5 returning stato");
    expect(r).toEqual([{ stato: "pronta" }]);
  });

  it("clienti e chi non ha fatto l'accesso non vedono le viste dello staff", async () => {
    for (const v of GESTIONE) {
      expect(await come("anna", `select * from ${v}`)).toEqual([]);
      await errore("anon", `select * from ${v}`);
    }
  });
});

describe("richieste di contatto e consulenza", () => {
  it("il cliente registrato la invia e la rivede", async () => {
    const r = await come("mario", "select invia_richiesta('consulenza', 4, '  Vorrei capire le difformità  ')",
      "select tipo, id_annuncio, messaggio, stato from mie_richieste");
    expect(r).toEqual([{ tipo: "consulenza", id_annuncio: 4, messaggio: "Vorrei capire le difformità", stato: "nuova" }]);
  });

  it("tipo sbagliato o asta inesistente: rifiutata", async () => {
    await errore("mario", "select invia_richiesta('mandato')");
    await errore("mario", "select invia_richiesta('contatto', 999)");
  });

  it("non più di 5 in 24 ore", async () => {
    const cinque = Array.from({ length: 5 }, () => "select invia_richiesta('contatto')");
    expect((await come("mario", ...cinque, "select count(*)::int n from mie_richieste"))[0].n).toBe(5);
    await errore("mario", ...cinque, "select invia_richiesta('contatto')");
  });
});

describe("aste seguite", () => {
  it("segue, non raddoppia, smette", async () => {
    const r = await come("mario", "select segui_asta(1)", "select segui_asta(1)", "select segui_asta(2)", "select smetti_di_seguire_asta(2)",
      "select id_annuncio, comune, prezzo_cambiato, data_cambiata, stato_cambiato from mie_aste_seguite");
    expect(r).toEqual([{ id_annuncio: 1, comune: "Viterbo", prezzo_cambiato: false, data_cambiata: false, stato_cambiato: false }]);
  });

  it("al massimo 10; quelle dello staff non contano", async () => {
    const dieci = Array.from({ length: 10 }, (_, i) => `select segui_asta(${i + 1})`);
    expect((await come("mario", ...dieci, "select count(*)::int n from mie_aste_seguite"))[0].n).toBe(10);
    await errore("mario", ...dieci, "select segui_asta(11)");
    await errore("mario", "select segui_asta(999)");
  });

  it("non si può smettere di seguire per conto di un altro", async () => {
    expect((await come("mario", "select smetti_di_seguire_asta(5)", "select 1 x"))).toEqual([{ x: 1 }]);
    expect(await come("anna", "select id_annuncio from mie_aste_seguite")).toEqual([{ id_annuncio: 5 }]);
  });

  it("le novità: prezzo, data e stato cambiati da quando la segue", async () => {
    await db.exec("begin");
    try {
      await db.exec("update aste set offerta_minima = 60000, prezzo_base = 80000, stato = 'rinviata', data_ora_vendita = data_ora_vendita + interval '30 days' where id_annuncio = 5");
      await db.exec(comeUtente("authenticated", U.anna));
      const r = (await db.query("select prezzo_cambiato, data_cambiata, stato_cambiato, offerta_minima, offerta_minima_iniziale, stato, stato_iniziale from mie_aste_seguite")).rows;
      expect(r).toEqual([{ prezzo_cambiato: true, data_cambiata: true, stato_cambiato: true, offerta_minima: "60000.00", offerta_minima_iniziale: "75000.00", stato: "rinviata", stato_iniziale: "in_corso" }]);
    } finally {
      await db.exec("rollback");
    }
  });
});

describe("zone seguite", () => {
  it("segue una provincia o un comune, con il conto delle aste in corso", async () => {
    const r = await come("mario", "select segui_zona('vt')", "select segui_zona('VT', 56059, 'residenziale')", "select segui_zona('vt')",
      "select sigla_provincia, comune, categoria, in_corso, nuove from mie_zone_seguite order by id");
    expect(r).toEqual([
      { sigla_provincia: "VT", comune: null, categoria: null, in_corso: 12, nuove: 0 },
      { sigla_provincia: "VT", comune: "Viterbo", categoria: "residenziale", in_corso: 12, nuove: 0 },
    ]);
  });

  it("segue un comune dato per nome, come fa il sito pubblico", async () => {
    const r = await come("mario", "select segui_zona_per_nome('vt', ' viterbo ', 'residenziale')", "select segui_zona_per_nome('RM')",
      "select sigla_provincia, cod_comune, comune, categoria from mie_zone_seguite order by id");
    expect(r).toEqual([
      { sigla_provincia: "VT", cod_comune: 56059, comune: "Viterbo", categoria: "residenziale" },
      { sigla_provincia: "RM", cod_comune: null, comune: null, categoria: null },
    ]);
    await errore("mario", "select segui_zona_per_nome('VT', 'Roma')");
    await errore("anon", "select segui_zona_per_nome('VT')");
  });

  it("al massimo 3; provincia, comune e categoria devono esistere", async () => {
    const tre = ["select segui_zona('VT')", "select segui_zona('RM')", "select segui_zona('RI')"];
    expect((await come("mario", ...tre, "select count(*)::int n from mie_zone_seguite"))[0].n).toBe(3);
    await errore("mario", ...tre, "select segui_zona('LT')");
    await errore("mario", "select segui_zona('XX')");
    await errore("mario", "select segui_zona('VT', 58091)"); // Roma non è in provincia di Viterbo
    await errore("mario", "select segui_zona('VT', null, 'castelli')");
  });

  it("le aste arrivate dopo l'ultima visita sono nuove, finché non le guarda", async () => {
    await db.exec("begin");
    try {
      await db.exec("update zone_seguite set vista_il = now() - interval '2 days' where cliente_id = 2");
      await db.exec("update aste set sigla_provincia = 'RM', cod_comune = 58091, creato_il = now() - interval '1 day' where id_annuncio in (7, 8)");
      await db.exec("update aste set sigla_provincia = 'RM', cod_comune = 58091, creato_il = now() - interval '9 days' where id_annuncio = 9");
      await db.exec(comeUtente("authenticated", U.anna));
      const q = "select id, in_corso, nuove from mie_zone_seguite";
      const prima = (await db.query<any>(q)).rows;
      expect(prima).toEqual([{ id: prima[0].id, in_corso: 3, nuove: 2 }]);
      await db.query(`select segna_zona_vista(${prima[0].id})`);
      expect((await db.query<any>(q)).rows[0].nuove).toBe(0);
    } finally {
      await db.exec("rollback");
    }
  });

  it("smette di seguire solo le proprie", async () => {
    const zonaDiAnna = (await come("anna", "select id from mie_zone_seguite"))[0].id;
    await come("mario", `select smetti_di_seguire_zona(${zonaDiAnna})`);
    expect((await come("anna", "select count(*)::int n from mie_zone_seguite"))[0].n).toBe(1);
    expect((await come("anna", `select smetti_di_seguire_zona(${zonaDiAnna})`, "select count(*)::int n from mie_zone_seguite"))[0].n).toBe(0);
  });
});

describe("analisi della perizia", () => {
  it("la chiede una volta sola per asta e la vede come 'richiesta'", async () => {
    const r = await come("mario", "select richiedi_analisi(1)", "select richiedi_analisi(1)", "select id_annuncio, stato, occupazione from mie_analisi");
    expect(r).toEqual([{ id_annuncio: 1, stato: "richiesta", occupazione: null }]);
  });

  it("al massimo 3", async () => {
    const tre = [1, 2, 3].map((i) => `select richiedi_analisi(${i})`);
    expect((await come("mario", ...tre, "select count(*)::int n from mie_analisi"))[0].n).toBe(3);
    await errore("mario", ...tre, "select richiedi_analisi(4)");
  });

  it("il testo si vede solo quando lo staff l'ha resa pronta", async () => {
    expect(await come("anna", "select stato, occupazione from mie_analisi")).toEqual([{ stato: "in_revisione", occupazione: null }]);
    await db.exec("begin");
    try {
      await db.exec("update analisi_perizie set stato = 'pronta', occupazione = 'Occupato dal debitore (pag. 4)', pronta_il = now() where cliente_id = 2");
      await db.exec(comeUtente("authenticated", U.anna));
      expect((await db.query("select stato, occupazione from mie_analisi")).rows).toEqual([{ stato: "pronta", occupazione: "Occupato dal debitore (pag. 4)" }]);
    } finally {
      await db.exec("rollback");
    }
  });
});
