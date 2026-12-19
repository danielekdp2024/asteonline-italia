/**
 * Accesso al database. Usa SQL diretto su Postgres (Supabase in produzione,
 * PGlite in memoria/locale per test e prove), così lo stesso codice gira ovunque.
 */
import type { CacheConfig, EndpointPvp } from "../pvp/discovery.js";
import { EndpointPvp as EndpointSchema } from "../pvp/discovery.js";
import type { Anagrafica } from "../normalizza/geografia.js";
import { slug } from "../normalizza/geografia.js";

/** Sotto questa soglia di richieste al PVP un'esecuzione è un giro breve (prova o --limite), non la raccolta del giorno. */
export const RICHIESTE_RACCOLTA_VERA = 200;

export type Query = <T = any>(sql: string, params?: unknown[]) => Promise<T[]>;

/** Esegue `fn` in una transazione: commit se finisce, rollback se lancia un errore. */
export type Transazione = <T>(fn: (q: Query) => Promise<T>) => Promise<T>;

/** Connessione a Supabase/Postgres da DATABASE_URL. */
export async function connettiPostgres(url: string): Promise<{ q: Query; chiudi: () => Promise<void>; transazione: Transazione }> {
  const { default: postgres } = await import("postgres");
  const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {}, connect_timeout: 30 });
  return {
    q: async (text, params = []) => (await sql.unsafe(text, params as any[])) as any,
    chiudi: () => sql.end({ timeout: 5 }),
    transazione: (fn) =>
      sql.begin((tx) => fn(async (text, params = []) => (await tx.unsafe(text, params as any[])) as any)) as Promise<any>,
  };
}

/** Database PGlite (Postgres in WASM): in memoria se `dir` manca, altrimenti persistente su disco. */
export async function connettiPglite(dir?: string): Promise<{ q: Query; chiudi: () => Promise<void>; nuovo: boolean }> {
  const { PGlite } = await import("@electric-sql/pglite");
  const fs = await import("node:fs");
  const nuovo = !dir || !fs.existsSync(dir);
  const db = new PGlite(dir);
  if (nuovo) {
    await db.exec("create role anon; create role authenticated;");
    await db.exec(fs.readFileSync("supabase/migrations/0001_schema.sql", "utf8"));
  }
  return {
    q: async (text, params = []) => (await db.query(text, params as any[])).rows as any,
    chiudi: () => db.close(),
    nuovo,
  };
}

const CHIAVE_FUORI_ZONA = "fuori_zona";

/** File davvero scaricato su Drive: esclude NULL e il segnaposto "non-disponibile" (file rimosso o abbandonato). */
const E_SCARICATO = `(drive_file_id is not null and drive_file_id <> 'non-disponibile')`;

/**
 * Nomi di file che sono perizie anche se il PVP le classifica con un altro tipo (es. avviso di vendita: asta 4655417,
 * «11 RELAZIONE PERITALE in forma riservata.pdf» caricata come AVEND; Daniele 10/12). Valgono per qualsiasi tipo,
 * purché il nome non sia di un altro documento (avviso, ordinanza, foto, planimetrie…).
 */
export const NOME_PERIZIA =
  "(perizi|perital|stima|\\mctu\\M|c\\.t\\.u|consulenza[ _.-]*tecnica|relazione[ _.-]*tecnica|valutazion|elaborato[ _.-]*perital)";
export const NOME_NON_PERIZIA =
  "(avviso|ordinanz|foto|planimetri|decreto|bando|istanza|verbale|elaborato[ _.-]*grafic|catast|visura)";

/**
 * Condizione SQL (tabella `aste` con alias `a`): l'asta è ancora in vendita, cioè ci si può ancora partecipare.
 * Fuori le sospese, rinviate, revocate, concluse e ogni annuncio che il PVP ha chiuso (stato_annuncio_pvp «C»:
 * sospensione, eliminazione dell'inserzione, procedura estinta) anche se da noi lo stato è ancora `in_corso`
 * perché la scheda non è stata riletta dopo la correzione del 14/12/2026.
 * Il sito pubblica solo queste: una vendita che non si terrà non deve comparire tra le attive.
 */
export const ASTA_IN_VENDITA = `(a.stato = 'in_corso' and a.stato_annuncio_pvp is distinct from 'C')`;

/**
 * Quali allegati sono perizie: tipo PERIZ o STIMA; gli allegati generici (ALTRO o senza tipo) con "perizia", "stima"
 * o "CTU" nel nome (regola storica, invariata); e qualsiasi allegato con un nome da perizia (NOME_PERIZIA) che non sia
 * di un altro documento (NOME_NON_PERIZIA). Le colonne sono quelle di `allegati`, senza alias.
 */
export const E_PERIZIA =
  `(tipo in ('PERIZ', 'STIMA') or (coalesce(tipo, 'ALTRO') = 'ALTRO' and nome_file ~* '(perizi|stima|\\mctu\\M)')` +
  ` or (nome_file ~* '${NOME_PERIZIA}' and nome_file !~* '${NOME_NON_PERIZIA}'))`;

export class Repo {
  constructor(private q: Query) {}

  // ───── configurazione
  async leggiConfig<T = unknown>(chiave: string): Promise<T | null> {
    const r = await this.q<{ valore: T }>("select valore from pvp_config where chiave = $1", [chiave]);
    return r[0]?.valore ?? null;
  }
  async scriviConfig(chiave: string, valore: unknown) {
    await this.q(
      `insert into pvp_config (chiave, valore, aggiornato_il) values ($1, $2::text::jsonb, now())
       on conflict (chiave) do update set valore = excluded.valore, aggiornato_il = now()`,
      [chiave, JSON.stringify(valore)],
    );
  }
  /**
   * Annunci "fuori zona": nell'elenco del PVP non avevano la provincia, il dettaglio ha mostrato
   * che sono fuori dalle nostre province. Li ricordo (id → data) per non riscaricarli a ogni passata.
   */
  async fuoriZonaNoti(firma: string): Promise<Set<number>> {
    return new Set(Object.keys(await this.leggiFuoriZona(firma)).map(Number));
  }
  async ricordaFuoriZona(ids: number[], firma: string, giorniDaTenere = 180) {
    if (!ids.length) return;
    const v = await this.leggiFuoriZona(firma);
    const oggi = new Date().toISOString().slice(0, 10);
    for (const id of ids) v[String(id)] = oggi;
    // pulizia: oltre ~6 mesi quegli annunci sono comunque fuori dalla finestra di ricerca
    const limite = new Date(Date.now() - giorniDaTenere * 86400_000).toISOString().slice(0, 10);
    for (const [k, d] of Object.entries(v)) if (d < limite) delete v[k];
    await this.scriviConfig(CHIAVE_FUORI_ZONA, { zone: firma, ids: v });
  }
  /** La memoria vale solo per le zone con cui è stata scritta: se le zone cambiano, si riparte da zero. */
  private async leggiFuoriZona(firma: string): Promise<Record<string, string>> {
    const v = await this.leggiConfig<{ zone?: string; ids?: Record<string, string> }>(CHIAVE_FUORI_ZONA);
    return v?.zone === firma && v.ids ? { ...v.ids } : {};
  }

  cacheEndpoint(): CacheConfig {
    return {
      leggi: async () => {
        const v = await this.leggiConfig("endpoint");
        const r = EndpointSchema.safeParse(v);
        return r.success ? r.data : null;
      },
      scrivi: (e: EndpointPvp) => this.scriviConfig("endpoint", e),
    };
  }

  // ───── anagrafica geografica
  async anagraficaPresente(): Promise<boolean> {
    const r = await this.q<{ n: number }>("select count(*)::int as n from comuni");
    return Number(r[0].n) > 0;
  }
  async caricaAnagrafica(a: Anagrafica) {
    await this.q(
      `insert into regioni (cod_regione, nome, slug)
       select * from jsonb_to_recordset($1::text::jsonb) as x(cod_regione int, nome text, slug text)
       on conflict (cod_regione) do update set nome = excluded.nome, slug = excluded.slug`,
      [JSON.stringify(a.regioni.map((r) => ({ cod_regione: r.cod, nome: r.nome, slug: slug(r.nome) })))],
    );
    await this.q(
      `insert into province (sigla, nome, slug, cod_regione)
       select * from jsonb_to_recordset($1::text::jsonb) as x(sigla text, nome text, slug text, cod_regione int)
       on conflict (sigla) do update set nome = excluded.nome, slug = excluded.slug, cod_regione = excluded.cod_regione`,
      [JSON.stringify(a.province.map((p) => ({ sigla: p.sigla, nome: p.nome, slug: slug(p.nome), cod_regione: p.codRegione })))],
    );
    // slug comune univoco per provincia (rari omonimi: si aggiunge il codice)
    const visti = new Set<string>();
    const comuni = a.comuni.map((c) => {
      let s = slug(c.nome);
      if (visti.has(`${c.sigla}|${s}`)) s = `${s}-${c.cod}`;
      visti.add(`${c.sigla}|${s}`);
      return { cod_istat: c.cod, nome: c.nome, slug: s, sigla_provincia: c.sigla };
    });
    for (let i = 0; i < comuni.length; i += 2000) {
      await this.q(
        `insert into comuni (cod_istat, nome, slug, sigla_provincia)
         select * from jsonb_to_recordset($1::text::jsonb) as x(cod_istat int, nome text, slug text, sigla_provincia text)
         on conflict (cod_istat) do update set nome = excluded.nome, sigla_provincia = excluded.sigla_provincia`,
        [JSON.stringify(comuni.slice(i, i + 2000))],
      );
    }
  }

  // ───── aste
  async idEsistenti(ids: number[]): Promise<Set<number>> {
    if (!ids.length) return new Set();
    const r = await this.q<{ id_annuncio: string }>("select id_annuncio from aste where id_annuncio = any($1::bigint[])", [ids]);
    return new Set(r.map((x) => Number(x.id_annuncio)));
  }

  async salvaAsta(payload: unknown): Promise<{ nuova: boolean; variazioni: number }> {
    const r = await this.q<{ r: any }>("select salva_asta($1::text::jsonb) as r", [JSON.stringify(payload)]);
    const v = typeof r[0].r === "string" ? JSON.parse(r[0].r) : r[0].r;
    return { nuova: !!v.nuova, variazioni: Number(v.variazioni) };
  }

  async asteIncomplete(limite = 5000): Promise<number[]> {
    const r = await this.q<{ id_annuncio: string }>(
      `select id_annuncio from aste where not dettaglio_completo and stato <> 'rimossa'
         and (data_ora_vendita is null or data_ora_vendita >= (now() at time zone 'Europe/Rome'))
       order by data_ora_vendita nulls last limit $1`,
      [limite],
    );
    return r.map((x) => Number(x.id_annuncio));
  }

  async allegatiDaCaricare(idAnnuncio: number) {
    return this.q<{ id_allegato: string; tipo: string | null; nome_file: string; link_pvp: string; sigla_provincia: string | null }>(
      `select a.id_allegato, a.tipo, a.nome_file, a.link_pvp, s.sigla_provincia
       from allegati a join aste s using (id_annuncio)
       where a.id_annuncio = $1 and a.drive_file_id is null order by a.id_allegato`,
      [idAnnuncio],
    );
  }

  async segnaAllegato(idAllegato: number, driveId: string, link: string, sha256: string) {
    await this.q(
      "update allegati set drive_file_id = $2, drive_link = $3, sha256 = $4, scaricato_il = now() where id_allegato = $1",
      [idAllegato, driveId, link, sha256],
    );
  }

  /**
   * Un file ha dato errore dopo i ritenti: conto il tentativo (in sha256 come "errore:N", il file resta da caricare).
   * Al tentativo `max` lo segno "non-disponibile" come un file rimosso, così l'asta si può chiudere.
   * Per annullare: update allegati set drive_file_id = null, drive_link = null, sha256 = null, scaricato_il = null where id_allegato = ...
   */
  async registraErroreAllegato(idAllegato: number, max: number): Promise<{ tentativi: number; abbandonato: boolean }> {
    const [r] = await this.q<{ n: number }>(
      `update allegati set
         drive_file_id = case when t.n >= $2 then 'non-disponibile' else null end,
         drive_link    = case when t.n >= $2 then '' else null end,
         sha256        = case when t.n >= $2 then '' else 'errore:' || t.n end,
         scaricato_il  = case when t.n >= $2 then now() else null end
       from (select coalesce(substring(sha256 from '^errore:([0-9]+)$')::int, 0) + 1 as n
               from allegati where id_allegato = $1) t
       where id_allegato = $1
       returning t.n`,
      [idAllegato, max],
    );
    const tentativi = Number(r?.n ?? 0);
    return { tentativi, abbandonato: tentativi >= max };
  }

  /** Le foto arrivano come allegati JPG/PNG: le registro anche in `immagini` (ordine = id allegato). */
  async registraImmagine(idAnnuncio: number, idAllegato: number, urlPvp: string, driveId: string, link: string) {
    await this.q(
      `insert into immagini (id_annuncio, ordine, url_pvp, drive_file_id, drive_link) values ($1, $2, $3, $4, $5)
       on conflict (id_annuncio, ordine) do update set drive_file_id = excluded.drive_file_id, drive_link = excluded.drive_link`,
      [idAnnuncio, idAllegato, urlPvp, driveId, link],
    );
  }

  async chiudiSeCompleta(idAnnuncio: number) {
    await this.q("select chiudi_asta_se_completa($1)", [idAnnuncio]);
  }

  async segnaRimossa(idAnnuncio: number) {
    await this.q(
      `with v as (select stato from aste where id_annuncio = $1 and stato <> 'rimossa')
       insert into variazioni (id_annuncio, campo, valore_prima, valore_dopo)
       select $1, 'stato', v.stato, 'rimossa' from v`,
      [idAnnuncio],
    );
    await this.q("update aste set stato = 'rimossa', ultimo_controllo = now(), aggiornato_il = now() where id_annuncio = $1", [idAnnuncio]);
  }

  /** Prezzo, offerta minima, data di vendita e stato salvati, per confrontarli con l'elenco del PVP. */
  async datiElenco(ids: number[]): Promise<Map<number, { prezzo_base: unknown; offerta_minima: unknown; vendita: string | null; stato: string | null }>> {
    if (!ids.length) return new Map();
    const r = await this.q<{ id_annuncio: string; prezzo_base: unknown; offerta_minima: unknown; vendita: string | null; stato: string | null }>(
      `select id_annuncio, prezzo_base, offerta_minima, to_char(data_ora_vendita, 'YYYY-MM-DD"T"HH24:MI') vendita, stato
       from aste where id_annuncio = any($1::bigint[])`,
      [ids],
    );
    return new Map(r.map((x) => [Number(x.id_annuncio), x]));
  }

  /**
   * Aste FUTURE di cui riaprire la scheda (quelle passate sono fuori dal nostro orizzonte):
   *  - quelle che non compaiono più nell'elenco del PVP (solo se l'elenco è stato letto per intero);
   *  - quelle non ricontrollate da più di `giorni` giorni (rete di sicurezza: documenti
   *    aggiunti, sospensioni… che l'elenco non mostra).
   * Le aste cambiate secondo l'elenco si aggiungono a parte. Ordine: prima le più vicine alla vendita.
   */
  async daRicontrollare(opz: { visti?: Set<number>; giorni: number; limite: number; forza?: boolean; tipi?: string[] }): Promise<number[]> {
    // tipi: solo i tipi di lotto raccolti (gli altri non sono nell'elenco e sembrerebbero "spariti")
    const r = await this.q<{ id_annuncio: string }>(
      `select id_annuncio from aste
       where dettaglio_completo and stato <> 'rimossa'
         and data_ora_vendita >= (now() at time zone 'Europe/Rome')
         and ($5::text[] is null or tipo_lotto = any($5::text[]))
         and ($1 or ($2::bigint[] is not null and not (id_annuncio = any($2::bigint[])))
                 or coalesce(ultimo_controllo, 'epoch') < now() - make_interval(days => $3))
       order by data_ora_vendita
       limit $4`,
      [!!opz.forza, opz.visti ? [...opz.visti] : null, opz.giorni, opz.limite, opz.tipi?.length ? opz.tipi : null],
    );
    return r.map((x) => Number(x.id_annuncio));
  }

  // ───── fonti esterne (siti di pubblicità indicati dal PVP)
  /**
   * Aste future senza perizia o senza foto che il PVP dice pubblicate su un sito (es. "fallcoaste"):
   * mai controllate su quel sito, o controllate senza trovare nulla da più di 7 giorni.
   */
  async asteDaFonteEsterna(sito: string, dominio: string, limite: number) {
    const r = await this.q<{ id_annuncio: string; url: string; manca_perizia: boolean; mancano_foto: boolean; sigla_provincia: string | null }>(
      `select id_annuncio, url, sigla_provincia, manca_perizia, mancano_foto from (
         -- distinct on: se il PVP elenca lo stesso sito due volte, l'asta va visitata una volta sola (primo link)
         select distinct on (a.id_annuncio) a.id_annuncio, s->>'urlInserizione' url, a.sigla_provincia,
                not exists (select 1 from allegati where id_annuncio = a.id_annuncio and ${E_SCARICATO} and ${E_PERIZIA}) manca_perizia,
                not exists (select 1 from immagini i where i.id_annuncio = a.id_annuncio and i.drive_file_id is not null and i.tipo = 'foto' and not i.piccola) mancano_foto,
                a.data_ora_vendita
         from aste a
         cross join lateral jsonb_array_elements(case when jsonb_typeof(a.raw_dettaglio->'siti') = 'array' then a.raw_dettaglio->'siti' else '[]'::jsonb end) with ordinality as e(s, n)
         left join fonti_esterne f on f.id_annuncio = a.id_annuncio and f.sito = $1
         where a.dettaglio_completo and a.stato <> 'rimossa'
           and a.categoria not in ('beni_mobili', 'crediti_societa')
           and a.data_ora_vendita >= (now() at time zone 'Europe/Rome')
           and s->>'link' ilike '%' || $2 || '%' and coalesce(s->>'urlInserizione', '') <> ''
           -- si riprova dopo 7 giorni se non si è trovato nulla o se manca ancora la perizia (le sole foto mancanti dopo 'trovata' non bastano)
           and (f.id_annuncio is null or (f.controllato_il < now() - interval '7 days'
                and (f.esito <> 'trovata'
                     or not exists (select 1 from allegati where id_annuncio = a.id_annuncio and ${E_SCARICATO} and ${E_PERIZIA}))))
           and (not exists (select 1 from allegati where id_annuncio = a.id_annuncio and ${E_SCARICATO} and ${E_PERIZIA})
                or not exists (select 1 from immagini i where i.id_annuncio = a.id_annuncio and i.drive_file_id is not null and i.tipo = 'foto' and not i.piccola))
         order by a.id_annuncio, e.n
       ) x
       order by manca_perizia desc, data_ora_vendita  -- prima le aste senza perizia, poi quelle senza foto
       limit $3`,
      [sito, dominio, limite],
    );
    return r.map((x) => ({ ...x, id: Number(x.id_annuncio) }));
  }

  /**
   * Aste future senza foto che il PVP pubblicizza anche su una scheda di `host` (es. www.astegiudiziarie.it).
   * Una visita per asta; se non si è trovato nulla (o c'è stato un errore) si riprova dopo 7 giorni.
   * Prima le aste con la vendita più vicina.
   */
  async asteSenzaFotoDaSito(sito: string, host: string, limite: number) {
    const r = await this.q<{ id_annuncio: string; url: string; sigla_provincia: string | null; regione: string | null }>(
      `select id_annuncio, url, sigla_provincia, regione from (
         select distinct on (a.id_annuncio) a.id_annuncio, s->>'urlInserizione' url, a.sigla_provincia, a.regione, a.data_ora_vendita
         from aste a
         cross join lateral jsonb_array_elements(case when jsonb_typeof(a.raw_dettaglio->'siti') = 'array' then a.raw_dettaglio->'siti' else '[]'::jsonb end) with ordinality as e(s, n)
         left join fonti_esterne f on f.id_annuncio = a.id_annuncio and f.sito = $1
         where a.dettaglio_completo and a.stato <> 'rimossa'
           and a.categoria not in ('beni_mobili', 'crediti_societa')
           and a.data_ora_vendita >= (now() at time zone 'Europe/Rome')
           and s->>'urlInserizione' ilike 'https://' || $2 || '/%'
           and not exists (select 1 from immagini i where i.id_annuncio = a.id_annuncio and i.drive_file_id is not null and i.tipo = 'foto' and not i.piccola)
           and (f.id_annuncio is null or (f.esito in ('niente', 'errore') and f.controllato_il < now() - interval '7 days'))
         order by a.id_annuncio, e.n
       ) x
       order by data_ora_vendita
       limit $3`,
      [sito, host, limite],
    );
    return r.map((x) => ({ ...x, id: Number(x.id_annuncio) }));
  }

  /**
   * Aste per le foto da astalegale.net (contratto PRO): future, senza foto (PVP o astalegale), con la scheda
   * www.astalegale.net in siti[] del PVP, vendita oltre 48 ore.
   * Ordine (Daniele, 19/12): prima il Lazio, poi le altre regioni, sempre dalla vendita più vicina.
   * Si ricontrollano dopo 14 giorni se erano 'niente' (nessuna galleria) o 'errore' (Daniele, 19/12).
   * Con `ids` si limita a quelle aste (es. l'area di prova del 17/12).
   */
  async asteSenzaFotoAstalegale(limite: number, ids?: number[]) {
    const r = await this.q<{ id_annuncio: string; url: string; sigla_provincia: string | null; regione: string | null }>(
      `select id_annuncio, url, sigla_provincia, regione from (
         select distinct on (a.id_annuncio) a.id_annuncio, s->>'urlInserizione' url, a.sigla_provincia, a.regione, a.data_ora_vendita
         from aste a
         cross join lateral jsonb_array_elements(case when jsonb_typeof(a.raw_dettaglio->'siti') = 'array' then a.raw_dettaglio->'siti' else '[]'::jsonb end) with ordinality as e(s, n)
         left join fonti_esterne f on f.id_annuncio = a.id_annuncio and f.sito = 'astalegale'
         where a.stato = 'in_corso'
           -- solo vendite oltre 48 ore (Daniele, 18/12): le foto di un'asta che si vende fra poco non servono
           and a.data_ora_vendita >= (now() at time zone 'Europe/Rome') + interval '48 hours'
           and s->>'urlInserizione' ilike 'https://www.astalegale.net/%'
           and a.categoria not in ('beni_mobili', 'crediti_societa')
           and not exists (select 1 from immagini i where i.id_annuncio = a.id_annuncio and i.tipo = 'foto' and not i.piccola and i.fonte in ('pvp', 'astalegale'))
           and (f.id_annuncio is null or (f.esito in ('niente', 'errore') and f.controllato_il < now() - interval '14 days'))
           and ($2::bigint[] is null or a.id_annuncio = any($2::bigint[]))
         order by a.id_annuncio, e.n
       ) x
       order by (regione = 'Lazio') desc nulls last, data_ora_vendita
       limit $1`,
      [limite, ids ?? null],
    );
    return r.map((x) => ({ ...x, id: Number(x.id_annuncio) }));
  }

  /** Interruttore unico del portale (tabella portali_esterni). Senza riga = spento. */
  async portale(portale: string): Promise<{ acceso: boolean; motivo: string | null; cambiato_il: Date | null }> {
    const r = await this.q<{ acceso: boolean; motivo: string | null; cambiato_il: Date }>(
      `select acceso, motivo, cambiato_il from portali_esterni where portale = $1`,
      [portale],
    );
    return r[0] ?? { acceso: false, motivo: "portale non presente in portali_esterni", cambiato_il: null };
  }

  /** Spegne il portale dopo un blocco: resta spento finché Daniele non lo riaccende. */
  async spegniPortale(portale: string, motivo: string) {
    await this.q(`select portale_spegni($1, $2)`, [portale, motivo]);
  }

  /** Il sito ha risposto con un blocco (403/429/verifica): resta spento finché Daniele non toglie la riga 'blocco'. */
  async sitoBloccato(sito: string): Promise<{ id_annuncio: string; controllato_il: Date } | undefined> {
    const r = await this.q<{ id_annuncio: string; controllato_il: Date }>(
      `select id_annuncio, controllato_il from fonti_esterne where sito = $1 and esito = 'blocco' order by controllato_il desc limit 1`,
      [sito],
    );
    return r[0];
  }

  /** Allegato preso da un sito esterno (id negativo), già caricato su Drive. */
  async salvaAllegatoEsterno(a: { id_allegato: number; id_annuncio: number; tipo: string; nome_file: string; url: string; fonte: string; drive_file_id: string; drive_link: string; sha256: string; dimensione: number }) {
    await this.q(
      `insert into allegati (id_allegato, id_annuncio, tipo, nome_file, dimensione, link_pvp, drive_file_id, drive_link, sha256, scaricato_il, fonte)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, now(), $10)
       on conflict (id_allegato) do update set drive_file_id = excluded.drive_file_id, drive_link = excluded.drive_link,
         sha256 = excluded.sha256, scaricato_il = now()
       where allegati.id_annuncio = excluded.id_annuncio`,
      [a.id_allegato, a.id_annuncio, a.tipo, a.nome_file, a.dimensione, a.url, a.drive_file_id, a.drive_link, a.sha256, a.fonte],
    );
  }

  /**
   * Archivio interno dei portali (Daniele, 19/12 17:29): aste in corso, solo immobili, vendita oltre 48 ore, SENZA foto
   * PVP, con la scheda sul portale (`rxScheda` sull'indirizzo in siti[].urlInserizione). Prima il Lazio, poi le
   * altre, dalla vendita più vicina. Sola lettura: cosa è già fatto lo sa il database locale dell'archivio.
   */
  async astePerArchivio(rxScheda: string, ids?: number[]) {
    const r = await this.q<{ id_annuncio: string; url: string; sigla_provincia: string | null; regione: string | null }>(
      `select id_annuncio, url, sigla_provincia, regione from (
         select distinct on (a.id_annuncio) a.id_annuncio, s->>'urlInserizione' url, a.sigla_provincia, a.regione, a.data_ora_vendita
         from aste a
         cross join lateral jsonb_array_elements(case when jsonb_typeof(a.raw_dettaglio->'siti') = 'array' then a.raw_dettaglio->'siti' else '[]'::jsonb end) with ordinality as e(s, n)
         where a.stato = 'in_corso'
           and a.data_ora_vendita >= (now() at time zone 'Europe/Rome') + interval '48 hours'
           and a.categoria not in ('beni_mobili', 'crediti_societa')
           and coalesce(s->>'urlInserizione', '') ~* $1
           and not exists (select 1 from immagini i where i.id_annuncio = a.id_annuncio and i.fonte = 'pvp' and i.drive_file_id is not null)
           and ($2::bigint[] is null or a.id_annuncio = any($2::bigint[]))
         order by a.id_annuncio, e.n
       ) x
       order by (regione = 'Lazio') desc nulls last, data_ora_vendita`,
      [rxScheda, ids ?? null],
    );
    return r.map((x) => ({ ...x, id: Number(x.id_annuncio) }));
  }

  /** Foto (o planimetria-immagine, tipo 'planimetria': mai nella galleria) presa da un sito esterno, già su Drive. */
  async salvaImmagineEsterna(idAnnuncio: number, ordine: number, url: string, driveId: string, link: string, fonte: string,
                             tipo: "foto" | "planimetria" = "foto", piccola = false) {
    // piccola (0028): foto sotto gli 800 px senza versione più grande, salvata ma mai nella galleria del sito
    await this.q(
      `insert into immagini (id_annuncio, ordine, url_pvp, drive_file_id, drive_link, fonte, tipo, piccola) values ($1, $2, $3, $4, $5, $6, $7, $8)
       on conflict (id_annuncio, ordine) do update set drive_file_id = excluded.drive_file_id, drive_link = excluded.drive_link,
         tipo = excluded.tipo, piccola = excluded.piccola`,
      [idAnnuncio, ordine, url, driveId, link, fonte, tipo, piccola],
    );
  }

  /**
   * Il lavoro di fondo su un portale (foto astalegale) può andare? Interruttore, fascia oraria, tetto del giorno e
   * coda clienti (migrazione 0027). I clienti hanno sempre la precedenza.
   */
  async portaleLavoro(portale: string): Promise<{ puo: boolean; motivo: string; richieste_oggi: number; tetto: number | null }> {
    const [r] = await this.q<{ puo: boolean; motivo: string; richieste_oggi: number; tetto: number | null }>(
      `select puo, motivo, richieste_oggi, tetto from portale_lavoro($1)`,
      [portale],
    );
    return r ?? { puo: false, motivo: "portale_lavoro senza risposta", richieste_oggi: 0, tetto: null };
  }

  async segnaFonteEsterna(r: { id_annuncio: number; sito: string; url: string; esito: string; perizie: number; foto: number }) {
    await this.q(
      `insert into fonti_esterne (id_annuncio, sito, url, esito, perizie, foto, controllato_il) values ($1, $2, $3, $4, $5, $6, now())
       on conflict (id_annuncio, sito) do update set url = excluded.url, esito = excluded.esito,
         perizie = excluded.perizie, foto = excluded.foto, controllato_il = now()`,
      [r.id_annuncio, r.sito, r.url, r.esito, r.perizie, r.foto],
    );
  }

  // ───── caratteristiche dalle perizie
  /**
   * Aste future da leggere in automatico: abitazioni, negozi e uffici (vedi config/perizie.ts),
   * mai lette, con perizie cambiate da allora, o fallite per errore più di un giorno fa.
   * Prima quelle con la vendita più vicina.
   */
  async asteDaLeggere(
    limite: number,
    regole: { abitazioni: string[]; negoziUffici: string[]; sogliaCommerciali: number; parole: string; pertinenze: string[]; versione?: number },
  ): Promise<number[]> {
    const r = await this.q<{ id_annuncio: string }>(
      `with p as (
         select id_annuncio, array_agg(id_allegato order by id_allegato) ids
         from allegati where ${E_PERIZIA} and ${E_SCARICATO} group by id_annuncio),
       comm as (  -- lotti di soli negozi/uffici per procedura (aste future)
         select tribunale, procedura, anno_procedura, count(distinct coalesce(id_lotto, id_annuncio)) n
         from aste
         where stato <> 'rimossa' and data_ora_vendita >= (now() at time zone 'Europe/Rome')
           and tipologie_pvp && $3::text[] and not tipologie_pvp && $2::text[]
         group by 1, 2, 3)
       select a.id_annuncio from aste a
       left join p using (id_annuncio)
       left join caratteristiche c using (id_annuncio)
       left join comm on comm.tribunale = a.tribunale and comm.procedura = a.procedura
                     and comm.anno_procedura is not distinct from a.anno_procedura
       where a.dettaglio_completo and a.stato <> 'rimossa'
         and a.data_ora_vendita >= (now() at time zone 'Europe/Rome')
         and (a.tipologie_pvp && $2::text[]
              or (a.categoria = 'residenziale' and not (cardinality(a.tipologie_pvp) > 0 and a.tipologie_pvp <@ $6::text[]))
              or (a.tipologie_pvp && $3::text[] and coalesce(comm.n, 0) <= $4)
              or (a.categoria = 'altro' and a.descrizione ~* $5))
         and (c.id_annuncio is null
              or (c.esito in ('ok', 'lotto_non_trovato') and c.versione < $7)
              or (c.esito = 'errore' and c.creato_il < now() - interval '1 day')
              or (p.ids is not null and c.perizie is distinct from p.ids))
       order by a.data_ora_vendita
       limit $1`,
      [limite, regole.abitazioni, regole.negoziUffici, regole.sogliaCommerciali, regole.parole, regole.pertinenze, regole.versione ?? 1],
    );
    return r.map((x) => Number(x.id_annuncio));
  }

  async annuncioPerPerizia(id: number) {
    const r = await this.q<{
      numero_lotto: string | null;
      prezzo_base: string | null;
      comune: string | null;
      indirizzo: string | null;
      descrizione: string | null;
    }>("select numero_lotto, prezzo_base, comune, indirizzo, descrizione from aste where id_annuncio = $1", [id]);
    return r[0];
  }

  async perizieAsta(id: number) {
    return this.q<{ id_allegato: string; nome_file: string; drive_file_id: string }>(
      `select id_allegato, nome_file, drive_file_id from allegati
       where id_annuncio = $1 and ${E_PERIZIA} and ${E_SCARICATO} order by id_allegato`,
      [id],
    );
  }

  async salvaCaratteristiche(c: { id_annuncio: number; esito: string; dati: unknown; perizie: number[] } & Record<string, unknown>) {
    const colonne = Object.keys(c);
    const valori = colonne.map((k) => (k === "dati" ? JSON.stringify(c[k]) : c[k]));
    const segnaposto = colonne.map((k, i) => (k === "dati" ? `$${i + 1}::text::jsonb` : `$${i + 1}`));
    const aggiorna = colonne.filter((k) => k !== "id_annuncio").map((k) => `${k} = excluded.${k}`);
    await this.q(
      `insert into caratteristiche (${colonne.join(", ")}, creato_il) values (${segnaposto.join(", ")}, now())
       on conflict (id_annuncio) do update set ${aggiorna.join(", ")}, creato_il = now()`,
      valori,
    );
  }

  // ───── abbinamenti aste ↔ ricerche dei clienti (migration 0005)
  /**
   * Confronta tutte le ricerche attive con le aste in corso. Restituisce quante ricerche ha
   * guardato e quanti abbinamenti NUOVI ha trovato (quelli già presenti non si contano).
   */
  async trovaAbbinamenti(): Promise<{ ricerche: number; nuovi: number }> {
    const r = await this.q<{ ricerche: number; nuovi: number }>(
      "select count(*)::int ricerche, coalesce(sum(trova_abbinamenti(id)), 0)::int nuovi from ricerche where attiva",
    );
    return { ricerche: Number(r[0].ricerche), nuovi: Number(r[0].nuovi) };
  }

  // ───── esecuzioni
  /** Un'altra esecuzione è in corso? (avviata da meno di `ore` ore e non chiusa) */
  async esecuzioneInCorso(ore = 16): Promise<{ id: number; inizio: Date } | null> {
    const r = await this.q<{ id: string; inizio: string | Date }>(
      "select id, inizio from esecuzioni where stato = 'in_corso' and inizio > now() - make_interval(hours => $1) order by inizio desc limit 1",
      [ore],
    );
    return r[0] ? { id: Number(r[0].id), inizio: new Date(r[0].inizio) } : null;
  }

  /**
   * Per la raccolta notturna pianificata: c'è già un'esecuzione riuscita o in corso,
   * partita oggi (ora italiana) dopo le 03:00? Serve perché GitHub può ritardare
   * l'avvio anche di ore: la raccolta deve girare UNA volta al giorno, non a un'ora esatta.
   */
  /** La raccolta di oggi è già fatta? Conta solo una raccolta vera: un giro breve a mano («--limite 1», ~25 richieste al PVP)
   *  non basta (10/12: il giro breve delle 09:13 avrebbe fatto uscire subito la raccolta pianificata arrivata in ritardo). */
  async esecuzioneGiaFattaOggi(): Promise<boolean> {
    const r = await this.q<{ n: number }>(
      `select count(*)::int as n from esecuzioni
       where (stato = 'in_corso' or (stato = 'ok' and richieste >= ${RICHIESTE_RACCOLTA_VERA}))
         and (inizio at time zone 'Europe/Rome')::date = (now() at time zone 'Europe/Rome')::date
         and (inizio at time zone 'Europe/Rome')::time >= time '03:00'`,
    );
    return Number(r[0].n) > 0;
  }

  async iniziaEsecuzione(zone: string[]): Promise<number> {
    const r = await this.q<{ id: string }>("insert into esecuzioni (zone) values ($1) returning id", [zone]);
    return Number(r[0].id);
  }
  async chiudiEsecuzione(id: number, dati: Record<string, unknown>) {
    await this.q(
      `update esecuzioni set fine = now(), stato = $2, richieste = $3, nuove = $4, aggiornate = $5,
         variazioni = $6, file_caricati = $7, errori = $8, messaggio_errore = $9 where id = $1`,
      [id, dati.stato, dati.richieste, dati.nuove, dati.aggiornate, dati.variazioni, dati.file_caricati, dati.errori, dati.messaggio ?? null],
    );
  }
  async ultimaEsecuzioneOk(): Promise<Date | null> {
    const r = await this.q<{ inizio: string | Date }>("select inizio from esecuzioni where stato = 'ok' order by inizio desc limit 1");
    return r[0] ? new Date(r[0].inizio) : null;
  }

  async contaPerProvincia() {
    return this.q<{ provincia: string; attive: number; totali: number; complete: number }>(
      `select coalesce(provincia,'(n.d.)') provincia,
              count(*) filter (where data_ora_vendita >= (now() at time zone 'Europe/Rome') - interval '30 days')::int attive,
              count(*)::int totali,
              count(*) filter (where dettaglio_completo)::int complete
       from aste group by 1 order by 3 desc`,
    );
  }
}
