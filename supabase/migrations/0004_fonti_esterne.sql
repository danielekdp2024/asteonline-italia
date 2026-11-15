-- Perizie e foto prese dai siti di pubblicità indicati dal PVP (per ora Fallco Aste),
-- per le aste che sul PVP non le hanno (soprattutto Tribunali di Roma e Tivoli).
-- Gli allegati esterni hanno id_allegato NEGATIVO (non si scontrano con quelli del PVP).
alter table allegati add column if not exists fonte text not null default 'pvp';
alter table immagini add column if not exists fonte text not null default 'pvp';

-- Un controllo per asta e per sito: si ritenta dopo 7 giorni se non si è trovato nulla.
create table if not exists fonti_esterne (
  id_annuncio    bigint not null references aste on delete cascade,
  sito           text not null,
  url            text not null,
  esito          text not null,          -- trovata | niente | errore
  perizie        int not null default 0,
  foto           int not null default 0,
  controllato_il timestamptz not null default now(),
  primary key (id_annuncio, sito)
);
alter table fonti_esterne enable row level security;
