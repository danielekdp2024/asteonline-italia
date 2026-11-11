-- Caratteristiche degli immobili lette dalle perizie con l'AI (una riga per asta).
-- Le colonne principali servono alla ricerca ("3 camere a Roma sotto 200.000 €");
-- la scheda completa (tutte le unità del lotto, abusi, spese…) è in `dati`.
create table if not exists caratteristiche (
  id_annuncio        bigint primary key references aste on delete cascade,
  esito              text not null check (esito in ('ok', 'lotto_non_trovato', 'perizia_illeggibile', 'senza_perizia', 'errore')),
  -- unità principale del lotto (l'abitazione, se c'è)
  tipologia          text,
  camere             int,
  bagni              int,
  locali             int,
  vani_catastali     numeric(5,1),
  mq                 int,
  mq_tipo            text,
  piano              text,
  ascensore          boolean,
  -- lotto
  unita              int,
  stato_occupazione  text,       -- libero | occupato dal debitore | locato | occupato senza titolo | altro
  abusi              boolean,
  costo_regolarizzazione numeric(14,2),
  spese_condominiali_insolute numeric(14,2),
  anno_costruzione   int,
  classe_energetica  text,
  stato_manutenzione text,
  pertinenze         text[] not null default '{}',
  sintesi            text,
  dati               jsonb not null,
  -- provenienza
  perizie            bigint[] not null default '{}',   -- id_allegato delle perizie lette
  fonte              text,        -- testo | pdf
  modello            text,
  token_ingresso     int,
  token_uscita       int,
  creato_il          timestamptz not null default now()
);
create index if not exists caratteristiche_ricerca on caratteristiche (camere, mq);

alter table caratteristiche enable row level security;
