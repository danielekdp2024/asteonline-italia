/**
 * Collauda la migration 0006 (regole di accesso per lo staff) su un Postgres reale (PGlite):
 * lo staff vede e scrive tutto, chi non è staff non vede nulla, trova_abbinamenti rifiuta chi
 * non è staff e continua a funzionare per il motore notturno.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { comeUtente, SUPABASE_FINTO } from "./supabase-finto.js";

const STAFF = "00000000-0000-0000-0000-00000000000a";
const CLIENTE = "00000000-0000-0000-0000-00000000000c"; // ha fatto l'accesso, ruolo 'cliente'
const SENZA_PROFILO = "00000000-0000-0000-0000-00000000000e"; // ha fatto l'accesso, nessun profilo

type Chi = "staff" | "cliente" | "senza_profilo" | "anon" | "motore";
let db: PGlite;

/** Esegue come farebbe quella persona dal sito (o il motore, collegato direttamente). Niente resta scritto. */
async function come<T = any>(chi: Chi, sql: string, params: unknown[] = []): Promise<T[]> {
  let rows: T[] = [];
  await db.transaction(async (tx) => {
    if (chi === "anon") await tx.exec(comeUtente("anon"));
    else if (chi !== "motore")
      await tx.exec(comeUtente("authenticated", { staff: STAFF, cliente: CLIENTE, senza_profilo: SENZA_PROFILO }[chi]));
    rows = (await tx.query<T>(sql, params as any[])).rows;
    await tx.rollback();
  });
  return rows;
}
const conta = async (chi: Chi, tabella: string) => Number((await come(chi, `select count(*)::int n from ${tabella}`))[0].n);

const NON_STAFF: Chi[] = ["cliente", "senza_profilo", "anon"];
const TABELLE_CLIENTI = ["clienti", "ricerche", "abbinamenti", "email_clienti"];
const VISTE = ["gestione_abbinamenti", "gestione_clienti", "gestione_ricerche"];
const SOLA_LETTURA = ["aste", "caratteristiche", "province", "comuni", "esecuzioni"];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_FINTO);
  for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
  }
  await db.exec(`
    insert into regioni values (8, 'Lazio', 'lazio');
    insert into province values ('VT', 'Viterbo', 'viterbo', 8);
    insert into comuni values (56059, 'Viterbo', 'viterbo', 'VT');
    insert into auth.users (id) values ('${STAFF}'), ('${CLIENTE}'), ('${SENZA_PROFILO}');
    insert into profili values ('${STAFF}', 'staff', 'Daniele'), ('${CLIENTE}', 'cliente', 'Mario');
    insert into clienti (nome, utente_id, email) values ('Mario', '${CLIENTE}', 'mario@example.com'), ('Lucia', null, null);
    insert into aste (id_annuncio, categoria, sigla_provincia, cod_comune, comune, prezzo_base, offerta_minima, stato, data_ora_vendita, raw_dettaglio)
      values (1, 'residenziale', 'VT', 56059, 'Viterbo', 100000, 75000, 'in_corso', (now() at time zone 'Europe/Rome')::date + 30 + time '10:00', '{"x":1}'),
             (2, 'residenziale', 'VT', 56059, 'Viterbo', 200000, 150000, 'in_corso', (now() at time zone 'Europe/Rome')::date + 40 + time '10:00', null);
    insert into caratteristiche (id_annuncio, esito, dati, mq, camere) values (1, 'ok', '{}', 80, 2);
    insert into ricerche (cliente_id, nome, province) values (1, 'Viterbo', '{VT}'), (2, 'Ovunque', null);
    insert into abbinamenti (ricerca_id, id_annuncio, completo, stato) values (1, 1, true, 'proposta');
    insert into email_clienti (cliente_id, oggetto) values (1, 'Aste per te');
    insert into esecuzioni (stato) values ('ok');
  `);
}, 60000);

describe("staff", () => {
  it("legge clienti, ricerche, abbinamenti, email e le viste", async () => {
    expect(await conta("staff", "clienti")).toBe(2);
    expect(await conta("staff", "ricerche")).toBe(2);
    expect(await conta("staff", "abbinamenti")).toBe(1);
    expect(await conta("staff", "email_clienti")).toBe(1);
    expect(await conta("staff", "profili")).toBe(2);
    const v = await come("staff", "select cliente_nome, comune, prezzo_base, offerta_minima, mq, perizia_letta, link_pvp from gestione_abbinamenti");
    expect(v).toEqual([{ cliente_nome: "Mario", comune: "Viterbo", prezzo_base: "100000.00", offerta_minima: "75000.00", mq: 80,
      perizia_letta: true, link_pvp: "https://pvp.giustizia.it/pvp/it/detail_annuncio.page?idAnnuncio=1" }]);
    const c = await come("staff", "select nome, ricerche_attive, aste_nuove, aste_proposte from gestione_clienti order by id");
    expect(c).toEqual([
      { nome: "Mario", ricerche_attive: 1, aste_nuove: 0, aste_proposte: 1 },
      { nome: "Lucia", ricerche_attive: 1, aste_nuove: 0, aste_proposte: 0 },
    ]);
  });

  it("conteggi per ricerca", async () => {
    const r = await come("staff", "select nome, nuove_complete, nuove_da_verificare, proposte, scartate from gestione_ricerche order by id");
    expect(r).toEqual([
      { nome: "Viterbo", nuove_complete: 0, nuove_da_verificare: 0, proposte: 1, scartate: 0 },
      { nome: "Ovunque", nuove_complete: 0, nuove_da_verificare: 0, proposte: 0, scartate: 0 },
    ]);
  });

  it("legge aste, caratteristiche, zona e ultima raccolta", async () => {
    expect(await conta("staff", "aste")).toBe(2);
    expect(await conta("staff", "caratteristiche")).toBe(1);
    expect(await conta("staff", "province")).toBe(1);
    expect(await conta("staff", "comuni")).toBe(1);
    expect(await conta("staff", "esecuzioni")).toBe(1);
  });

  it("scrive: nuovo cliente, nuova ricerca, proponi e scarta, bozza email", async () => {
    const r = await come("staff", `
      with c as (insert into clienti (nome, consenso_privacy, note) values ('Anna', now(), 'prova') returning id),
           r as (insert into ricerche (cliente_id, nome, prezzo_max) select id, 'Roma', 120000 from c returning id),
           b as (insert into abbinamenti (ricerca_id, id_annuncio, completo) select id, 2, true from r returning ricerca_id),
           e as (insert into email_clienti (cliente_id, oggetto) select id, 'Bozza' from c returning id)
      select (select count(*) from c)::int c, (select count(*) from r)::int r, (select count(*) from b)::int b, (select count(*) from e)::int e`);
    expect(r[0]).toEqual({ c: 1, r: 1, b: 1, e: 1 });
    const u = await come("staff", "update abbinamenti set stato = 'scartata', motivo_scarto = 'troppo lontano' returning stato");
    expect(u).toEqual([{ stato: "scartata" }]);
    expect(await come("staff", "update ricerche set attiva = false where id = 1 returning id")).toHaveLength(1);
    expect(await come("staff", "delete from ricerche where id = 2 returning id")).toHaveLength(1);
  });

  it("non modifica le aste né i profili (sola lettura)", async () => {
    await expect(come("staff", "update aste set prezzo_base = 1")).rejects.toThrow(/permission denied/);
    await expect(come("staff", "delete from caratteristiche")).rejects.toThrow(/permission denied/);
    await expect(come("staff", `insert into profili values ('${SENZA_PROFILO}', 'staff', 'x')`)).rejects.toThrow(/permission denied/);
    await expect(come("staff", "update profili set ruolo = 'cliente'")).rejects.toThrow(/permission denied/);
  });
});

describe.each(NON_STAFF)("chi non è staff: %s", (chi) => {
  it("non legge nulla dei clienti", async () => {
    for (const t of [...TABELLE_CLIENTI, ...VISTE]) {
      if (chi === "anon") await expect(come(chi, `select * from ${t}`), t).rejects.toThrow(/permission denied/);
      else expect(await conta(chi, t), t).toBe(0);
    }
  });

  it("non legge aste, caratteristiche, zona, raccolte", async () => {
    for (const t of SOLA_LETTURA) {
      // anon: su Supabase ha il permesso di tabella ma nessuna regola → zero righe; qui non ha nemmeno il permesso
      if (chi === "anon") await expect(come(chi, `select * from ${t}`), t).rejects.toThrow(/permission denied/);
      else expect(await conta(chi, t), t).toBe(0);
    }
  });

  it("non scrive nulla", async () => {
    const scritture = [
      "insert into clienti (nome) values ('Intruso')",
      "insert into ricerche (cliente_id, nome) values (1, 'Intrusa')",
      "insert into abbinamenti (ricerca_id, id_annuncio, completo) values (2, 2, true)",
      "insert into email_clienti (cliente_id, oggetto) values (1, 'x')",
      `insert into profili values ('${SENZA_PROFILO}', 'staff', 'Intruso')`,
    ];
    for (const sql of scritture) await expect(come(chi, sql), sql).rejects.toThrow(/row-level security|permission denied/);
    if (chi !== "anon") {
      // con l'accesso ma senza ruolo: le righe esistenti non si vedono, quindi non si toccano
      expect(await come(chi, "update clienti set note = 'x' returning id")).toEqual([]);
      expect(await come(chi, "update abbinamenti set stato = 'scartata' returning id_annuncio")).toEqual([]);
      expect(await come(chi, "delete from ricerche returning id")).toEqual([]);
      await expect(come(chi, "update profili set ruolo = 'staff'")).rejects.toThrow(/permission denied/);
    }
  });

  it("e_staff() è falso o non eseguibile", async () => {
    if (chi === "anon") await expect(come(chi, "select e_staff()")).rejects.toThrow(/permission denied/);
    else expect((await come(chi, "select e_staff() s"))[0].s).toBe(false);
  });
});

describe("profili", () => {
  it("ognuno legge solo il proprio", async () => {
    expect(await come("cliente", "select ruolo, nome from profili")).toEqual([{ ruolo: "cliente", nome: "Mario" }]);
    expect(await come("senza_profilo", "select * from profili")).toEqual([]);
  });
  it("un cliente NON vede ancora il proprio record né le proposte (passo 5)", async () => {
    expect(await conta("cliente", "clienti")).toBe(0);
    expect(await conta("cliente", "abbinamenti")).toBe(0);
  });
});

describe("trova_abbinamenti: controllo sul ruolo", () => {
  it("staff: passa e trova", async () => {
    // ricerca 2 (Ovunque): le due aste, nessuna già abbinata
    expect((await come("staff", "select trova_abbinamenti(2) n"))[0].n).toBe(2);
    expect((await come("staff", "select trova_abbinamenti(2, array[1]::bigint[]) n"))[0].n).toBe(1);
  });

  it("utente con accesso ma non staff: rifiutata", async () => {
    await expect(come("cliente", "select trova_abbinamenti(2)")).rejects.toThrow(/riservata allo staff/);
    await expect(come("senza_profilo", "select trova_abbinamenti(2)")).rejects.toThrow(/riservata allo staff/);
    // nemmeno sulla ricerca del cliente stesso
    await expect(come("cliente", "select trova_abbinamenti(1)")).rejects.toThrow(/riservata allo staff/);
  });

  it("anon: rifiutata (non ha il permesso; e se lo avesse, il controllo la ferma)", async () => {
    await expect(come("anon", "select trova_abbinamenti(2)")).rejects.toThrow(/permission denied/);
    await db.exec("grant execute on function trova_abbinamenti(bigint, bigint[]) to anon");
    try {
      await expect(come("anon", "select trova_abbinamenti(2)")).rejects.toThrow(/riservata allo staff/);
    } finally {
      await db.exec("revoke execute on function trova_abbinamenti(bigint, bigint[]) from anon");
    }
  });

  it("la funzione interna e quella per tutte le ricerche non sono eseguibili dal sito", async () => {
    for (const chi of ["staff", "cliente", "senza_profilo", "anon"] as Chi[]) {
      await expect(come(chi, "select trova_abbinamenti_interna(2)"), chi).rejects.toThrow(/permission denied/);
      await expect(come(chi, "select trova_abbinamenti_tutte()"), chi).rejects.toThrow(/permission denied/);
    }
  });

  it("motore notturno (collegamento diretto, nessun utente): passa", async () => {
    // la stessa query di Repo.trovaAbbinamenti (src/db/repo.ts)
    const r = await come("motore",
      "select count(*)::int ricerche, coalesce(sum(trova_abbinamenti(id)), 0)::int nuovi from ricerche where attiva");
    expect(r[0]).toEqual({ ricerche: 2, nuovi: 3 }); // ricerca 1: asta 2 (la 1 c'è già); ricerca 2: aste 1 e 2
    expect((await come("motore", "select trova_abbinamenti_tutte() n"))[0].n).toBe(3);
    expect((await come("motore", "select trova_abbinamenti_tutte(array[2]::bigint[]) n"))[0].n).toBe(2);
  });

  it("motore: passa anche se nel collegamento è rimasta un'impostazione vuota", async () => {
    // dopo una transazione che ha usato set_config locale, il valore torna '' e non null
    let n = -1;
    await db.transaction(async (tx) => {
      await tx.exec("select set_config('request.jwt.claims', '', true)");
      n = (await tx.query<{ n: number }>("select trova_abbinamenti(2) n")).rows[0].n;
      await tx.rollback();
    });
    expect(n).toBe(2);
  });

  it("chiave di servizio: passa", async () => {
    let n = -1;
    await db.transaction(async (tx) => {
      await tx.exec(`grant execute on function trova_abbinamenti(bigint, bigint[]) to service_role;
        set local role service_role; select set_config('request.jwt.claims', '{"role":"service_role"}', true);`);
      n = (await tx.query<{ n: number }>("select trova_abbinamenti(2) n")).rows[0].n;
      await tx.rollback();
    });
    expect(n).toBe(2);
  });
});
