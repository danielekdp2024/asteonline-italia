/**
 * Coda delle richieste_annuncio dal sito (migration 0013) su un Postgres reale (PGlite).
 * Verifica: validazioni e limiti di richiesta_crea, posizione in coda, una richiesta alla volta,
 * blocco che scade, tre tentativi poi errore, esito nascosto fino alla fine, battito, permessi di anon.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

let db: PGlite;
const LINK = "https://www.idealista.it/immobile/34136029/";
const crea = async (link = LINK, email = "a@b.it", contatto = false, ip: string | null = "ip1") =>
  (await db.query<{ r: any }>("select richiesta_crea($1,$2,$3,$4) as r", [link, email, contatto, ip])).rows[0].r;
const prendi = async (w = "mini") => (await db.query<any>("select * from coda_prendi($1)", [w])).rows[0];
const stato = async (codice: string) => (await db.query<{ r: any }>("select richiesta_stato($1) as r", [codice])).rows[0].r;

beforeAll(async () => {
  db = new PGlite();
  await db.exec("create role anon; create role authenticated;");
  await db.exec(readFileSync("supabase/migrations/0013_richieste_annuncio.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/0014_richieste_consensi_pulizia_conteggio.sql", "utf8"));
}, 60000);

beforeEach(async () => {
  await db.exec("delete from richieste_annuncio; delete from servizio_stato;");
});

describe("richiesta_crea", () => {
  it("accetta link Idealista e Immobiliare.it, restituisce codice lungo e posizione", async () => {
    const a = await crea();
    expect(a.ok).toBe(true);
    expect(a.codice).toHaveLength(32);
    expect(a.posizione).toBe(1);
    const b = await crea("https://www.immobiliare.it/annunci/132802516/", "c@d.it", true, "ip2");
    expect(b.posizione).toBe(2);
  });

  it("rifiuta link di altri siti ed email non valida", async () => {
    expect((await crea("https://example.com/immobile/1/")).errore).toBe("link_non_valido");
    expect((await crea("http://www.idealista.it/immobile/1/")).errore).toBe("link_non_valido");
    expect((await crea("https://www.idealista.it.evil.com/immobile/1/")).errore).toBe("link_non_valido");
    expect((await crea(LINK, "non-una-email")).errore).toBe("email_non_valida");
  });

  it("massimo 5 richieste_annuncio all'ora per lo stesso IP", async () => {
    for (let i = 0; i < 5; i++) expect((await crea(LINK, "a@b.it", true, "stesso")).ok).toBe(true);
    expect((await crea(LINK, "a@b.it", true, "stesso")).errore).toBe("troppe_richieste");
    expect((await crea(LINK, "a@b.it", true, "altro")).ok).toBe(true);
  });
});

describe("coda_prendi", () => {
  it("una richiesta alla volta, nell'ordine di arrivo; una già presa non si riprende finché il blocco vale", async () => {
    const a = await crea(LINK, "a@b.it", true, "i1");
    const b = await crea(LINK, "b@b.it", true, "i2");
    const r1 = await prendi();
    expect(r1.codice).toBe(a.codice);
    expect(r1.stato).toBe("in_lettura");
    expect(r1.tentativi).toBe(1);
    const r2 = await prendi();
    expect(r2.codice).toBe(b.codice); // la prima è bloccata, passa la seconda
    expect(await prendi()).toBeUndefined(); // niente altro
  });

  it("un blocco scaduto (servizio morto a metà) fa riprendere la richiesta", async () => {
    const a = await crea();
    await prendi();
    await db.exec("update richieste_annuncio set blocco_fino = now() - interval '1 minute'");
    const r = await prendi();
    expect(r.codice).toBe(a.codice);
    expect(r.tentativi).toBe(2);
  });

  it("dopo tre tentativi falliti la richiesta va in errore", async () => {
    const a = await crea();
    for (let i = 0; i < 3; i++) {
      expect((await prendi()).codice).toBe(a.codice);
      await db.exec("update richieste_annuncio set blocco_fino = now() - interval '1 minute'");
    }
    expect(await prendi()).toBeUndefined();
    const s = await stato(a.codice);
    expect(s.stato).toBe("errore");
  });
});

describe("coda_aggiorna e richiesta_stato", () => {
  it("l'esito si vede solo a richiesta finita; il blocco si azzera", async () => {
    const a = await crea();
    const r = await prendi();
    await db.query("select coda_aggiorna($1,'in_ricerca_perizia',$2::jsonb)", [r.id, JSON.stringify({ segreto: 1 })]);
    let s = await stato(a.codice);
    expect(s.stato).toBe("in_ricerca_perizia");
    expect(s.esito).toBeNull();
    expect(s.posizione).toBe(1);
    await db.query("select coda_aggiorna($1,'pronta',$2::jsonb)", [r.id, JSON.stringify({ id_asta: 4657704 })]);
    s = await stato(a.codice);
    expect(s.stato).toBe("pronta");
    expect(s.esito).toEqual({ id_asta: 4657704 });
    expect(s.posizione).toBeNull();
    const riga = (await db.query<any>("select blocco_fino, finita_il from richieste_annuncio")).rows[0];
    expect(riga.blocco_fino).toBeNull();
    expect(riga.finita_il).not.toBeNull();
  });

  it("rifiuta uno stato non valido; codice sconosciuto = non trovata", async () => {
    await crea();
    const r = await prendi();
    await expect(db.query("select coda_aggiorna($1,'inventato')", [r.id])).rejects.toThrow(/stato non valido/);
    expect((await stato("0".repeat(32))).errore).toBe("non_trovata");
  });

  it("servizio_attivo segue il battito (5 minuti)", async () => {
    const a = await crea();
    expect((await stato(a.codice)).servizio_attivo).toBe(false);
    await db.query("select servizio_battito('mini', true, 'ok', null)");
    expect((await stato(a.codice)).servizio_attivo).toBe(true);
    await db.exec("update servizio_stato set battito = now() - interval '6 minutes'");
    expect((await stato(a.codice)).servizio_attivo).toBe(false);
  });
});

describe("permessi", () => {
  it("anon usa solo richiesta_crea e richiesta_stato", async () => {
    const a = await crea();
    await db.exec("set role anon");
    try {
      expect((await db.query<{ r: any }>("select richiesta_stato($1) as r", [a.codice])).rows[0].r.ok).toBe(true);
      await expect(db.query("select * from richieste_annuncio")).rejects.toThrow(/permission denied/);
      await expect(db.query("select * from servizio_stato")).rejects.toThrow(/permission denied/);
      await expect(db.query("select * from coda_prendi('x')")).rejects.toThrow(/permission denied/);
      await expect(db.query("select servizio_battito('x')")).rejects.toThrow(/permission denied/);
      await expect(db.query("select richieste_pulizia()")).rejects.toThrow(/permission denied/);
      await expect(db.query("select schede_usate_mese('a@b.it')")).rejects.toThrow(/permission denied/);
    } finally {
      await db.exec("reset role");
    }
  });
});

describe("consensi separati", () => {
  it("la scheda si chiede senza alcun consenso: contatto_consenso_il resta nullo", async () => {
    const a = await crea(LINK, "a@b.it", false);
    expect(a.ok).toBe(true);
    const r = (await db.query<any>("select consenso_il, contatto_consenso_il from richieste_annuncio")).rows[0];
    expect(r.consenso_il).not.toBeNull();
    expect(r.contatto_consenso_il).toBeNull();
  });

  it("la casella facoltativa registra data e ora del consenso al contatto", async () => {
    await crea(LINK, "a@b.it", true);
    expect((await db.query<any>("select contatto_consenso_il from richieste_annuncio")).rows[0].contatto_consenso_il).not.toBeNull();
  });

  it("il valore predefinito è «nessun consenso al contatto»", async () => {
    const r = (await db.query<{ r: any }>("select richiesta_crea($1, $2) as r", [LINK, "z@b.it"])).rows[0].r;
    expect(r.ok).toBe(true);
    expect((await db.query<any>("select contatto_consenso_il from richieste_annuncio where email = 'z@b.it'")).rows[0].contatto_consenso_il).toBeNull();
  });
});

describe("cancellazione automatica (richieste_pulizia)", () => {
  const vecchia = async (giorni: number, email: string, ip: string | null = "ipx") => {
    await db.query(
      "insert into richieste_annuncio (link, email, consenso_il, ip_hash, creata_il) values ($1, $2, now(), $3, now() - make_interval(days => $4))",
      [LINK, email, ip, giorni],
    );
  };

  it("azzera l'impronta dell'IP dopo 30 giorni e cancella le richieste dopo 12 mesi, non prima", async () => {
    await vecchia(10, "recente@b.it");
    await vecchia(31, "ip-scaduto@b.it");
    await vecchia(200, "sei-mesi@b.it");
    await vecchia(366, "scaduta@b.it");
    const r = (await db.query<{ r: any }>("select richieste_pulizia() as r")).rows[0].r;
    expect(r).toEqual({ ip_azzerati: 3, righe_cancellate: 1 });
    const righe = (await db.query<any>("select email, ip_hash from richieste_annuncio order by email")).rows;
    expect(righe.map((x) => x.email)).toEqual(["ip-scaduto@b.it", "recente@b.it", "sei-mesi@b.it"]);
    expect(righe.find((x) => x.email === "recente@b.it").ip_hash).toBe("ipx");
    expect(righe.find((x) => x.email === "ip-scaduto@b.it").ip_hash).toBeNull();
    expect(righe.find((x) => x.email === "sei-mesi@b.it").ip_hash).toBeNull();
  });

  it("al secondo giro non ha più nulla da fare", async () => {
    await vecchia(400, "a@b.it");
    await db.exec("select richieste_pulizia()");
    const r = (await db.query<{ r: any }>("select richieste_pulizia() as r")).rows[0].r;
    expect(r).toEqual({ ip_azzerati: 0, righe_cancellate: 0 });
  });

  it("il limite per IP (5 all'ora) funziona anche dopo la pulizia", async () => {
    for (let i = 0; i < 5; i++) expect((await crea(LINK, "a@b.it", false, "stesso")).ok).toBe(true);
    await db.exec("select richieste_pulizia()");
    expect((await crea(LINK, "a@b.it", false, "stesso")).errore).toBe("troppe_richieste");
  });
});

describe("conteggio delle schede per email (solo conteggio, nessun limite)", () => {
  const pronta = async (email: string, quando: string) => {
    await db.query(
      "insert into richieste_annuncio (link, email, consenso_il, stato, finita_il) values ($1, $2, now(), 'pronta', $3::timestamptz)",
      [LINK, email, quando],
    );
  };
  const conta = async (email: string, rif = "2026-12-15T12:00:00Z") =>
    (await db.query<{ n: number }>("select schede_usate_mese($1, $2::timestamptz) as n", [email, rif])).rows[0].n;

  it("conta solo le schede pronte del mese, per email (maiuscole e spazi non contano)", async () => {
    await pronta("a@b.it", "2026-12-02T10:00:00Z");
    await pronta("a@b.it", "2026-12-10T10:00:00Z");
    await pronta("a@b.it", "2026-11-28T10:00:00Z");
    await pronta("altro@b.it", "2026-12-03T10:00:00Z");
    await crea(LINK, "a@b.it"); // in coda: non conta
    expect(await conta("a@b.it")).toBe(2);
    expect(await conta("  A@B.IT ")).toBe(2);
    expect(await conta("altro@b.it")).toBe(1);
    expect(await conta("nessuno@b.it")).toBe(0);
  });

  it("il mese è quello di calendario in Italia", async () => {
    await pronta("a@b.it", "2026-11-30T23:30:00Z"); // 1 dicembre 00:30 a Roma
    expect(await conta("a@b.it")).toBe(1);
  });

  it("nessun limite applicato: oltre 10 schede le richieste si creano comunque", async () => {
    for (let i = 0; i < 12; i++) await pronta("a@b.it", "2026-12-05T10:00:00Z");
    expect(await conta("a@b.it")).toBe(12);
    expect((await crea(LINK, "a@b.it", false, "nuovo-ip")).ok).toBe(true);
  });
});
