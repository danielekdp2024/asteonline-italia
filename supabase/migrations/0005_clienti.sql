-- Fase 2 — ricerche dei clienti (PIANO-RICERCHE-CLIENTI.md, sezioni 2 e 3).
-- Schede clienti, ricerche salvate, abbinamenti aste ↔ ricerche, bozze email.
-- Stesso database del motore di raccolta: nessun dato delle aste viene duplicato.

-- ───────────────────────── Piano in numero ─────────────────────────
-- caratteristiche.piano è testo libero ("terra", "2°", "S1-T-1", "primo (catastalmente secondo)").
-- piano_numero lo traduce: terra e rialzato = 0, seminterrato/S1 = -1, S2 = -2, primo = 1…
-- Con più livelli vale il più basso fuori terra (villetta "S1-T-1" → 0, "3 e seminterrato" → 3);
-- se sono tutti interrati, quello più vicino al suolo. Testo non interpretabile → null.

-- I livelli citati in un testo già in minuscolo.
create or replace function piano_livelli(p text)
returns int[] language sql immutable as $$
  select coalesce(array_agg(v) filter (where v is not null), '{}')
  from (
    select case
      when t in ('seminterrato', 'interrato', 'sottostrada') then -1
      when t ~ '^p?s-?\d?$' then -coalesce(nullif(regexp_replace(t, '\D', '', 'g'), '')::int, 1)
      when t in ('terra', 'terreno', 'rialzato', 'pt', 't') then 0
      when t in ('primo', 'secondo', 'terzo', 'quarto', 'quinto', 'sesto', 'settimo', 'ottavo', 'nono', 'decimo')
        then array_position(array['primo', 'secondo', 'terzo', 'quarto', 'quinto', 'sesto', 'settimo', 'ottavo', 'nono', 'decimo'], t)
      when t in ('ii', 'iii', 'iv') then array_position(array['i', 'ii', 'iii', 'iv'], t)
      when t ~ '^p?\d{1,2}p?$' then regexp_replace(t, '\D', '', 'g')::int
    end as v
    from (
      select (regexp_matches(
        -- "primo seminterrato", "secondo sottostrada" → s1, s2
        regexp_replace(regexp_replace(regexp_replace(p,
          '\mprimo\s+(seminterrato|interrato|sottostrada)\M', ' s1 ', 'g'),
          '\msecondo\s+(seminterrato|interrato|sottostrada)\M', ' s2 ', 'g'),
          '\mterzo\s+(seminterrato|interrato|sottostrada)\M', ' s3 ', 'g'),
        '\m(p?s-?\d?|seminterrato|interrato|sottostrada|terra|terreno|rialzato|pt|t|primo|secondo|terzo|quarto|quinto|sesto|settimo|ottavo|nono|decimo|ii|iii|iv|p?\d+p?)\M',
        'g'))[1] as t
    ) x
  ) y
$$;

create or replace function piano_numero(p text)
returns int language sql immutable as $$
  with testo as (select regexp_replace(lower(p), '\minterno\s*\d+', ' ', 'g') as t),
  livelli as (
    select case
      -- prima senza parentesi e senza le precisazioni ("accesso dal piano terra", "con seminterrato")
      when cardinality(piano_livelli(regexp_replace(regexp_replace(t, '\([^)]*\)?', ' ', 'g'), '\m(con|accesso)\M.*$', ''))) > 0
        then piano_livelli(regexp_replace(regexp_replace(t, '\([^)]*\)?', ' ', 'g'), '\m(con|accesso)\M.*$', ''))
      else piano_livelli(t)   -- "ultimo (secondo, …)": il dato è tra parentesi
    end as l
    from testo
  )
  select coalesce((select min(v) from unnest(l) v where v >= 0), (select max(v) from unnest(l) v))
  from livelli
$$;

-- Colonna calcolata: si aggiorna da sola quando cambia `piano`.
-- (Se un giorno si corregge piano_numero, per ricalcolare: togliere e riaggiungere la colonna.)
alter table caratteristiche add column if not exists piano_num int generated always as (piano_numero(piano)) stored;

-- Distanza in km tra due punti (formula dell'emisenoverso), per la zona a raggio.
create or replace function distanza_km(lat1 double precision, lon1 double precision, lat2 double precision, lon2 double precision)
returns double precision language sql immutable as $$
  select 6371 * 2 * asin(least(1, sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lon2 - lon1) / 2), 2))))
$$;

-- ───────────────────────── Tabelle ─────────────────────────
create table if not exists profili (            -- chi accede: staff o cliente (collegato a Supabase Auth)
  id    uuid primary key references auth.users on delete cascade,
  ruolo text not null check (ruolo in ('staff', 'cliente')),
  nome  text
);

create table if not exists clienti (
  id               bigserial primary key,
  utente_id        uuid references auth.users,   -- null finché non ha accesso all'area clienti
  nome             text not null,
  cognome          text,
  email            text,
  telefono         text,
  tipo             text check (tipo in ('privato', 'investitore')),
  seguito_da       uuid references profili,
  consenso_privacy timestamptz,
  note             text,
  creato_il        timestamptz not null default now()
);
create index if not exists clienti_utente on clienti (utente_id);

create table if not exists ricerche (
  id                     bigserial primary key,
  cliente_id             bigint not null references clienti on delete cascade,
  nome                   text not null,
  attiva                 boolean not null default true,
  -- zona: basta rientrare in UNA tra province, comuni e raggio; tutto vuoto = ovunque
  province               text[],
  comuni                 int[],                  -- comuni.cod_istat
  centro_lat             double precision,
  centro_lon             double precision,
  raggio_km              int,
  categorie              text[],                 -- vuoto = tutte
  campo_prezzo           text not null default 'offerta_minima' check (campo_prezzo in ('offerta_minima', 'prezzo_base')),
  prezzo_min             numeric(14,2),
  prezzo_max             numeric(14,2),
  -- criteri che dipendono dalla perizia: se il dato manca l'asta esce "da verificare"
  mq_min                 int,
  mq_max                 int,
  camere_min             int,
  bagni_min              int,
  piano_min              int,                    -- 0 = terra, -1 = seminterrato
  piano_max              int,
  ascensore              boolean,                -- true = obbligatorio
  escludi_abusi          boolean not null default false,
  escludi_locati         boolean not null default false,
  -- data dell'asta
  giorni_minimi_all_asta int default 10,         -- tempo per visita e offerta
  data_asta_entro        date,
  creato_il              timestamptz not null default now(),
  aggiornato_il          timestamptz not null default now(),
  check (raggio_km is null or (centro_lat is not null and centro_lon is not null))
);
create index if not exists ricerche_cliente on ricerche (cliente_id);

create table if not exists abbinamenti (
  ricerca_id    bigint not null references ricerche on delete cascade,
  id_annuncio   bigint not null references aste on delete cascade,
  completo      boolean not null,                -- false = "da verificare"
  da_verificare text[] not null default '{}',    -- perché: prezzo, mq, camere, bagni, piano, ascensore, abusi, locato
  stato         text not null default 'nuova' check (stato in ('nuova', 'proposta', 'scartata')),
  motivo_scarto text,
  proposta_il   timestamptz,
  trovato_il    timestamptz not null default now(),
  primary key (ricerca_id, id_annuncio)
);
create index if not exists abbinamenti_annuncio on abbinamenti (id_annuncio);

create table if not exists email_clienti (
  id         bigserial primary key,
  cliente_id bigint not null references clienti on delete cascade,
  oggetto    text,
  testo      text,
  aste       bigint[],
  stato      text not null default 'bozza' check (stato in ('bozza', 'inviata')),
  inviata_il timestamptz,
  creato_il  timestamptz not null default now()
);

-- ───────────────────────── Abbinamento ─────────────────────────
-- Confronta UNA ricerca con le aste in corso (tutte, o solo quelle indicate: di notte bastano
-- le aste nuove o cambiate). Restituisce quanti abbinamenti NUOVI ha trovato.
--  • zona, categoria, data e prezzo scartano;
--  • i criteri da perizia scartano solo se il dato c'è ed è fuori criterio: se manca
--    (perizia non letta, campo vuoto) l'asta resta come "da verificare", con il motivo;
--  • "locato" con escludi_locati: resta "da verificare" (il database non sa ancora se il
--    contratto è opponibile alla procedura);
--  • gli abbinamenti già valutati (proposta, scartata) non si toccano; quelli ancora "nuova"
--    che non corrispondono più vengono tolti.
create or replace function trova_abbinamenti(p_ricerca bigint, p_aste bigint[] default null)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  r    ricerche%rowtype;
  oggi date := (now() at time zone 'Europe/Rome')::date;   -- data_ora_vendita è in ora italiana
  n    int;
begin
  select * into r from ricerche where id = p_ricerca;
  if not found then
    raise exception 'ricerca % inesistente', p_ricerca;
  end if;
  if not r.attiva then
    return 0;
  end if;

  with trovate as (
    select a.id_annuncio,
      array_remove(array[
        case when (r.prezzo_min is not null or r.prezzo_max is not null) and p.prezzo is null then 'prezzo' end,
        case when (r.mq_min is not null or r.mq_max is not null) and c.mq is null then 'mq' end,
        case when r.camere_min is not null and c.camere is null then 'camere' end,
        case when r.bagni_min is not null and c.bagni is null then 'bagni' end,
        case when (r.piano_min is not null or r.piano_max is not null) and c.piano_num is null then 'piano' end,
        case when r.ascensore and c.ascensore is null then 'ascensore' end,
        case when r.escludi_abusi and c.abusi is null then 'abusi' end,
        case when r.escludi_locati and c.stato_occupazione like 'locato%' then 'locato' end
      ], null) as motivi
    from aste a
    left join caratteristiche c on c.id_annuncio = a.id_annuncio and c.esito = 'ok'
    cross join lateral (
      select case r.campo_prezzo when 'prezzo_base' then a.prezzo_base else a.offerta_minima end as prezzo
    ) p
    where a.stato = 'in_corso'
      and (p_aste is null or a.id_annuncio = any(p_aste))
      -- data
      and a.data_ora_vendita >= oggi + coalesce(r.giorni_minimi_all_asta, 0)
      and (r.data_asta_entro is null or a.data_ora_vendita < r.data_asta_entro + 1)
      -- categoria
      and (coalesce(cardinality(r.categorie), 0) = 0 or a.categoria = any(r.categorie))
      -- zona
      and ((coalesce(cardinality(r.province), 0) = 0 and coalesce(cardinality(r.comuni), 0) = 0 and r.raggio_km is null)
        or a.sigla_provincia = any(r.province)
        or a.cod_comune = any(r.comuni)
        or (r.raggio_km is not null and distanza_km(r.centro_lat, r.centro_lon, a.lat, a.lon) <= r.raggio_km))
      -- prezzo (offerta minima, salvo scelta diversa nella ricerca)
      and (r.prezzo_min is null or p.prezzo is null or p.prezzo >= r.prezzo_min)
      and (r.prezzo_max is null or p.prezzo is null or p.prezzo <= r.prezzo_max)
      -- perizia: scarta solo se il dato c'è
      and (r.mq_min is null or c.mq is null or c.mq >= r.mq_min)
      and (r.mq_max is null or c.mq is null or c.mq <= r.mq_max)
      and (r.camere_min is null or c.camere is null or c.camere >= r.camere_min)
      and (r.bagni_min is null or c.bagni is null or c.bagni >= r.bagni_min)
      and (r.piano_min is null or c.piano_num is null or c.piano_num >= r.piano_min)
      and (r.piano_max is null or c.piano_num is null or c.piano_num <= r.piano_max)
      and (r.ascensore is not true or c.ascensore is not false)
      and (not r.escludi_abusi or c.abusi is not true)
  ),
  scritte as (
    insert into abbinamenti (ricerca_id, id_annuncio, completo, da_verificare)
    select p_ricerca, t.id_annuncio, cardinality(t.motivi) = 0, t.motivi from trovate t
    on conflict (ricerca_id, id_annuncio) do update
      set completo = excluded.completo, da_verificare = excluded.da_verificare
  ),
  tolte as (
    delete from abbinamenti b
    where b.ricerca_id = p_ricerca and b.stato = 'nuova'
      and (p_aste is null or b.id_annuncio = any(p_aste))
      and not exists (select 1 from trovate t where t.id_annuncio = b.id_annuncio)
  )
  -- la query principale vede la tabella com'era prima: conta solo quelle che non c'erano
  select count(*) into n from trovate t
  where not exists (select 1 from abbinamenti b where b.ricerca_id = p_ricerca and b.id_annuncio = t.id_annuncio);
  return n;
end $$;

-- Tutte le ricerche attive (fase notturna): restituisce il totale dei nuovi abbinamenti.
create or replace function trova_abbinamenti_tutte(p_aste bigint[] default null)
returns int language sql security definer set search_path = public as $$
  select coalesce(sum(trova_abbinamenti(id, p_aste)), 0)::int from ricerche where attiva;
$$;

-- ───────────────────────── Sicurezza ─────────────────────────
-- Come per il resto dello schema: RLS accesa e nessuna regola = accede solo la service_role
-- (il motore). Sono dati personali: senza RLS sarebbero leggibili con la chiave pubblica.
alter table profili       enable row level security;
alter table clienti       enable row level security;
alter table ricerche      enable row level security;
alter table abbinamenti   enable row level security;
alter table email_clienti enable row level security;
revoke execute on function trova_abbinamenti(bigint, bigint[]) from public, anon, authenticated;
revoke execute on function trova_abbinamenti_tutte(bigint[]) from public, anon, authenticated;

-- DA ATTIVARE con l'area gestione e l'area clienti (passi 3 e 5 del piano), in una migrazione
-- successiva. Struttura prevista:
--
--   create function e_staff() returns boolean language sql stable security definer set search_path = public
--     as $f$ select exists (select 1 from profili where id = auth.uid() and ruolo = 'staff') $f$;
--
--   -- staff: legge e scrive tutto
--   create policy staff_tutto on clienti       for all to authenticated using (e_staff()) with check (e_staff());
--   create policy staff_tutto on ricerche      for all to authenticated using (e_staff()) with check (e_staff());
--   create policy staff_tutto on abbinamenti   for all to authenticated using (e_staff()) with check (e_staff());
--   create policy staff_tutto on email_clienti for all to authenticated using (e_staff()) with check (e_staff());
--   create policy staff_legge on profili       for select to authenticated using (e_staff() or id = auth.uid());
--   grant execute on function trova_abbinamenti(bigint, bigint[]) to authenticated;  -- con controllo e_staff() dentro
--
--   -- cliente: solo il proprio record, le proprie ricerche, gli abbinamenti proposti
--   create policy cliente_se_stesso on clienti for select to authenticated using (utente_id = auth.uid());
--   create policy cliente_sue_ricerche on ricerche for select to authenticated
--     using (cliente_id in (select id from clienti where utente_id = auth.uid()));
--   create policy cliente_proposte on abbinamenti for select to authenticated
--     using (stato = 'proposta' and ricerca_id in
--       (select r.id from ricerche r join clienti c on c.id = r.cliente_id where c.utente_id = auth.uid()));
--
--   -- delle aste il cliente vede solo le colonne pubbliche delle aste che gli sono state proposte:
--   -- vista aste_pubbliche (senza raw_*, senza custodi/delegati e codici fiscali).
