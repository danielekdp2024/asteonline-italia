-- Asta Online Italia — schema della fase 1 (raccolta PVP)
-- Eseguire una volta nel SQL Editor di Supabase (o con `supabase db push`).

-- ───────────────────────── Configurazione ─────────────────────────
create table if not exists pvp_config (
  chiave        text primary key,
  valore        jsonb not null,
  aggiornato_il timestamptz not null default now()
);

-- ───────────────────────── Geografia (per pagine SEO) ─────────────────────────
-- cod_regione usa la numerazione del PVP (es. Lazio = 8), non quella ISTAT.
create table if not exists regioni (
  cod_regione int primary key,
  nome        text not null,
  slug        text not null unique
);
create table if not exists province (
  sigla       text primary key,
  nome        text not null,
  slug        text not null unique,
  cod_regione int not null references regioni
);
create table if not exists comuni (
  cod_istat       int primary key,
  nome            text not null,
  slug            text not null,
  sigla_provincia text not null references province,
  unique (sigla_provincia, slug)
);

-- ───────────────────────── Aste ─────────────────────────
create table if not exists lotti (
  id_lotto       bigint primary key,
  tribunale      text,
  procedura      text,
  anno_procedura int,
  numero_lotto   text,
  creato_il      timestamptz not null default now()
);

create table if not exists aste (
  id_annuncio        bigint primary key,
  id_lotto           bigint references lotti,
  tribunale          text,
  cod_tribunale      text,
  procedura          text,
  anno_procedura     int,
  rito               text,
  registro           text,
  numero_lotto       text,
  tipo_lotto         text,
  categoria_pvp      text,
  tipologie_pvp      text[] not null default '{}',
  categoria          text not null check (categoria in
                       ('residenziale','commerciale','terreni','box','industriale','altro','beni_mobili','crediti_societa')),
  descrizione        text,
  indirizzo          text,
  cap                text,
  cod_comune         int references comuni,
  comune             text,
  sigla_provincia    text references province,
  provincia          text,
  cod_regione        int references regioni,
  regione            text,
  lat                double precision,
  lon                double precision,
  prezzo_base        numeric(14,2),
  offerta_minima     numeric(14,2),
  rialzo_minimo      numeric(14,2),
  tipo_vendita       text,
  modalita_vendita   text,
  data_ora_vendita   timestamp,           -- ora italiana
  termine_offerte    timestamp,
  data_pubblicazione date,
  stato_occupazione  text,
  stato              text not null default 'in_corso' check (stato in
                       ('in_corso','rinviata','sospesa','revocata','deserta','aggiudicata','in_attesa_esito','sconosciuto','rimossa')),
  esito_pvp          text,
  desc_esito         text,
  data_conclusione   date,
  stato_annuncio_pvp text,
  dettaglio_completo boolean not null default false,
  link_pvp           text generated always as
                       ('https://pvp.giustizia.it/pvp/it/detail_annuncio.page?idAnnuncio=' || id_annuncio) stored,
  raw_elenco         jsonb,
  raw_dettaglio      jsonb,
  hash_dettaglio     text,
  creato_il          timestamptz not null default now(),
  aggiornato_il      timestamptz not null default now(),
  ultimo_controllo   timestamptz
);
create index if not exists aste_prov_data   on aste (sigla_provincia, data_ora_vendita);
create index if not exists aste_cat_prov    on aste (categoria, sigla_provincia);
create index if not exists aste_stato_data  on aste (stato, data_ora_vendita);
create index if not exists aste_pubbl       on aste (data_pubblicazione desc);
create index if not exists aste_incompleti  on aste (id_annuncio) where not dettaglio_completo;
create index if not exists aste_lotto       on aste (id_lotto);

create table if not exists beni (
  id_bene         bigint primary key,
  id_annuncio     bigint not null references aste on delete cascade,
  tipologia       text,
  descrizione     text,
  disponibilita   text,
  dati_catastali  jsonb not null default '[]'
);

create table if not exists allegati (
  id_allegato   bigint primary key,
  id_annuncio   bigint not null references aste on delete cascade,
  tipo          text,                     -- AVEND avviso, ORDIN ordinanza, PERIZ perizia, ALTRO…
  nome_file     text not null,
  dimensione    bigint,
  link_pvp      text not null,
  drive_file_id text,                     -- null finché non è su Google Drive
  drive_link    text,
  sha256        text,
  scaricato_il  timestamptz
);
create index if not exists allegati_da_scaricare on allegati (id_annuncio) where drive_file_id is null;

create table if not exists immagini (
  id            bigserial primary key,
  id_annuncio   bigint not null references aste on delete cascade,
  ordine        int not null,
  url_pvp       text not null,
  drive_file_id text,
  drive_link    text,
  unique (id_annuncio, ordine)
);

create table if not exists eventi (
  id_evento   bigint primary key,
  id_annuncio bigint not null references aste on delete cascade,
  data        date,
  cod_tipo    text,
  tipo        text,
  note        text
);

create table if not exists variazioni (
  id           bigserial primary key,
  id_annuncio  bigint not null references aste on delete cascade,
  campo        text not null,
  valore_prima text,
  valore_dopo  text,
  rilevato_il  timestamptz not null default now()
);
create index if not exists variazioni_annuncio on variazioni (id_annuncio, rilevato_il desc);

create table if not exists storico_vendite (
  id_lotto       bigint not null references lotti,
  id_annuncio    bigint not null,
  data_vendita   timestamp,
  prezzo_base    numeric(14,2),
  offerta_minima numeric(14,2),
  esito          text,
  desc_esito     text,
  primary key (id_lotto, id_annuncio)
);

create table if not exists esecuzioni (
  id               bigserial primary key,
  inizio           timestamptz not null default now(),
  fine             timestamptz,
  stato            text not null default 'in_corso' check (stato in ('in_corso','ok','errore','interrotta')),
  zone             text[],
  richieste        int not null default 0,
  nuove            int not null default 0,
  aggiornate       int not null default 0,
  variazioni       int not null default 0,
  file_caricati    int not null default 0,
  errori           int not null default 0,
  messaggio_errore text
);

-- ───────────────────────── Salvataggio atomico ─────────────────────────
-- Salva un'asta con lotto, beni, allegati, eventi e storico in UNA transazione.
-- Registra le variazioni sui campi principali. Se qualcosa fallisce, non resta nulla a metà.
-- Gli allegati già caricati su Drive mantengono drive_file_id.
create or replace function salva_asta(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a        jsonb := p->'asta';
  vecchia  aste%rowtype;
  esisteva boolean;
  campo    text;
  n_var    int := 0;
  campi    text[] := array['prezzo_base','offerta_minima','rialzo_minimo','data_ora_vendita',
                           'termine_offerte','stato','esito_pvp','stato_occupazione','stato_annuncio_pvp'];
begin
  select * into vecchia from aste where id_annuncio = (a->>'id_annuncio')::bigint for update;
  esisteva := found;

  insert into lotti (id_lotto, tribunale, procedura, anno_procedura, numero_lotto)
  select * from jsonb_to_record(p->'lotto')
    as x(id_lotto bigint, tribunale text, procedura text, anno_procedura int, numero_lotto text)
  on conflict (id_lotto) do update set
    tribunale = excluded.tribunale, procedura = excluded.procedura,
    anno_procedura = excluded.anno_procedura, numero_lotto = excluded.numero_lotto;

  insert into aste as t (
    id_annuncio, id_lotto, tribunale, cod_tribunale, procedura, anno_procedura, rito, registro,
    numero_lotto, tipo_lotto, categoria_pvp, tipologie_pvp, categoria, descrizione, indirizzo, cap,
    cod_comune, comune, sigla_provincia, provincia, cod_regione, regione, lat, lon,
    prezzo_base, offerta_minima, rialzo_minimo, tipo_vendita, modalita_vendita,
    data_ora_vendita, termine_offerte, data_pubblicazione, stato_occupazione, stato,
    esito_pvp, desc_esito, data_conclusione, stato_annuncio_pvp,
    raw_elenco, raw_dettaglio, hash_dettaglio, dettaglio_completo, ultimo_controllo, aggiornato_il)
  select
    x.id_annuncio, x.id_lotto, x.tribunale, x.cod_tribunale, x.procedura, x.anno_procedura, x.rito, x.registro,
    x.numero_lotto, x.tipo_lotto, x.categoria_pvp, coalesce(x.tipologie_pvp, '{}'), x.categoria, x.descrizione,
    x.indirizzo, x.cap,
    (select c.cod_istat from comuni c where c.cod_istat = x.cod_comune), x.comune,
    (select pr.sigla from province pr where pr.sigla = x.sigla_provincia), x.provincia,
    (select r.cod_regione from regioni r where r.cod_regione = x.cod_regione), x.regione, x.lat, x.lon,
    x.prezzo_base, x.offerta_minima, x.rialzo_minimo, x.tipo_vendita, x.modalita_vendita,
    x.data_ora_vendita, x.termine_offerte, x.data_pubblicazione, x.stato_occupazione, x.stato,
    x.esito_pvp, x.desc_esito, x.data_conclusione, x.stato_annuncio_pvp,
    p->'raw_elenco', a->'raw_dettaglio', x.hash_dettaglio, false, now(), now()
  from jsonb_to_record(a) as x(
    id_annuncio bigint, id_lotto bigint, tribunale text, cod_tribunale text, procedura text, anno_procedura int,
    rito text, registro text, numero_lotto text, tipo_lotto text, categoria_pvp text, tipologie_pvp text[],
    categoria text, descrizione text, indirizzo text, cap text, cod_comune int, comune text,
    sigla_provincia text, provincia text, cod_regione int, regione text, lat double precision, lon double precision,
    prezzo_base numeric, offerta_minima numeric, rialzo_minimo numeric, tipo_vendita text, modalita_vendita text,
    data_ora_vendita timestamp, termine_offerte timestamp, data_pubblicazione date, stato_occupazione text,
    stato text, esito_pvp text, desc_esito text, data_conclusione date, stato_annuncio_pvp text, hash_dettaglio text)
  on conflict (id_annuncio) do update set
    id_lotto = excluded.id_lotto, tribunale = excluded.tribunale, cod_tribunale = excluded.cod_tribunale,
    procedura = excluded.procedura, anno_procedura = excluded.anno_procedura, rito = excluded.rito,
    registro = excluded.registro, numero_lotto = excluded.numero_lotto, tipo_lotto = excluded.tipo_lotto,
    categoria_pvp = excluded.categoria_pvp, tipologie_pvp = excluded.tipologie_pvp, categoria = excluded.categoria,
    descrizione = excluded.descrizione, indirizzo = excluded.indirizzo, cap = excluded.cap,
    cod_comune = excluded.cod_comune, comune = excluded.comune, sigla_provincia = excluded.sigla_provincia,
    provincia = excluded.provincia, cod_regione = excluded.cod_regione, regione = excluded.regione,
    lat = excluded.lat, lon = excluded.lon, prezzo_base = excluded.prezzo_base,
    offerta_minima = excluded.offerta_minima, rialzo_minimo = excluded.rialzo_minimo,
    tipo_vendita = excluded.tipo_vendita, modalita_vendita = excluded.modalita_vendita,
    data_ora_vendita = excluded.data_ora_vendita, termine_offerte = excluded.termine_offerte,
    data_pubblicazione = excluded.data_pubblicazione, stato_occupazione = excluded.stato_occupazione,
    stato = excluded.stato, esito_pvp = excluded.esito_pvp, desc_esito = excluded.desc_esito,
    data_conclusione = excluded.data_conclusione, stato_annuncio_pvp = excluded.stato_annuncio_pvp,
    raw_elenco = coalesce(excluded.raw_elenco, t.raw_elenco), raw_dettaglio = excluded.raw_dettaglio,
    hash_dettaglio = excluded.hash_dettaglio, ultimo_controllo = now(),
    aggiornato_il = case when t.hash_dettaglio is distinct from excluded.hash_dettaglio then now() else t.aggiornato_il end;

  -- variazioni (solo se l'asta esisteva già)
  if esisteva then
    foreach campo in array campi loop
      if (to_jsonb(vecchia)->>campo) is distinct from (select to_jsonb(t)->>campo from aste t where t.id_annuncio = vecchia.id_annuncio) then
        insert into variazioni (id_annuncio, campo, valore_prima, valore_dopo)
        values (vecchia.id_annuncio, campo, to_jsonb(vecchia)->>campo,
                (select to_jsonb(t)->>campo from aste t where t.id_annuncio = vecchia.id_annuncio));
        n_var := n_var + 1;
      end if;
    end loop;
  end if;

  insert into beni (id_bene, id_annuncio, tipologia, descrizione, disponibilita, dati_catastali)
  select x.id_bene, x.id_annuncio, x.tipologia, x.descrizione, x.disponibilita, coalesce(x.dati_catastali, '[]')
  from jsonb_to_recordset(coalesce(p->'beni', '[]')) as x(id_bene bigint, id_annuncio bigint, tipologia text,
       descrizione text, disponibilita text, dati_catastali jsonb)
  on conflict (id_bene) do update set tipologia = excluded.tipologia, descrizione = excluded.descrizione,
    disponibilita = excluded.disponibilita, dati_catastali = excluded.dati_catastali;

  insert into allegati (id_allegato, id_annuncio, tipo, nome_file, dimensione, link_pvp)
  select x.id_allegato, x.id_annuncio, x.tipo, x.nome_file, x.dimensione, x.link_pvp
  from jsonb_to_recordset(coalesce(p->'allegati', '[]')) as x(id_allegato bigint, id_annuncio bigint, tipo text,
       nome_file text, dimensione bigint, link_pvp text)
  on conflict (id_allegato) do update set tipo = excluded.tipo, nome_file = excluded.nome_file,
    dimensione = excluded.dimensione, link_pvp = excluded.link_pvp;

  insert into eventi (id_evento, id_annuncio, data, cod_tipo, tipo, note)
  select x.id_evento, x.id_annuncio, x.data, x.cod_tipo, x.tipo, x.note
  from jsonb_to_recordset(coalesce(p->'eventi', '[]')) as x(id_evento bigint, id_annuncio bigint, data date,
       cod_tipo text, tipo text, note text)
  on conflict (id_evento) do update set data = excluded.data, cod_tipo = excluded.cod_tipo,
    tipo = excluded.tipo, note = excluded.note;

  insert into storico_vendite (id_lotto, id_annuncio, data_vendita, prezzo_base, offerta_minima, esito, desc_esito)
  select x.id_lotto, x.id_annuncio, x.data_vendita, x.prezzo_base, x.offerta_minima, x.esito, x.desc_esito
  from jsonb_to_recordset(coalesce(p->'storico', '[]')) as x(id_lotto bigint, id_annuncio bigint,
       data_vendita timestamp, prezzo_base numeric, offerta_minima numeric, esito text, desc_esito text)
  on conflict (id_lotto, id_annuncio) do update set data_vendita = excluded.data_vendita,
    prezzo_base = excluded.prezzo_base, offerta_minima = excluded.offerta_minima,
    esito = excluded.esito, desc_esito = excluded.desc_esito;

  -- se sono comparsi allegati nuovi non ancora archiviati, l'asta torna "da completare"
  update aste set dettaglio_completo = false
  where id_annuncio = (a->>'id_annuncio')::bigint and dettaglio_completo
    and exists (select 1 from allegati where id_annuncio = (a->>'id_annuncio')::bigint and drive_file_id is null);

  return jsonb_build_object('nuova', not esisteva, 'variazioni', n_var);
end $$;

-- Segna l'asta completa quando tutti i suoi allegati sono su Drive.
create or replace function chiudi_asta_se_completa(p_id bigint)
returns boolean language sql security definer set search_path = public as $$
  update aste set dettaglio_completo = true
  where id_annuncio = p_id
    and not exists (select 1 from allegati where id_annuncio = p_id and drive_file_id is null)
  returning true;
$$;

-- ───────────────────────── Sicurezza ─────────────────────────
-- In questa fase scrive solo la service_role (che ignora RLS). Nessun accesso pubblico.
alter table pvp_config      enable row level security;
alter table regioni         enable row level security;
alter table province        enable row level security;
alter table comuni          enable row level security;
alter table lotti           enable row level security;
alter table aste            enable row level security;
alter table beni            enable row level security;
alter table allegati        enable row level security;
alter table immagini        enable row level security;
alter table eventi          enable row level security;
alter table variazioni      enable row level security;
alter table storico_vendite enable row level security;
alter table esecuzioni      enable row level security;
revoke execute on function salva_asta(jsonb) from public, anon, authenticated;
revoke execute on function chiudi_asta_se_completa(bigint) from public, anon, authenticated;
