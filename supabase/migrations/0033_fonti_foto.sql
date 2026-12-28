-- Allegati PVP da cui si possono estrarre foto vere: PDF di foto, altri PDF generici, perizie, PNG animati (più pagine in un file).
-- Prima finivano in galleria solo i JPG/PNG semplici: i PDF fotografici restavano archiviati e mai letti, e dei PNG
-- animati si vedeva solo il primo fotogramma (la copertina). Qui la raccolta li segna; l'estrazione li lavora dopo.
-- Nessuna foto estratta va in galleria da sola: serve il controllo e l'ok (catena spenta finché Daniele non dice sì).
create table if not exists fonti_foto (
  id_allegato   bigint primary key references allegati on delete cascade,
  id_annuncio   bigint not null references aste on delete cascade,
  genere        text not null check (genere in ('pdf-foto', 'pdf-altro', 'perizia', 'apng')),
  stato         text not null default 'da estrarre' check (stato in ('da estrarre', 'estratta', 'senza foto', 'errore')),
  foto          int,
  tentativi     int not null default 0,
  errore        text,
  creato_il     timestamptz not null default now(),
  aggiornato_il timestamptz not null default now()
);
create index if not exists fonti_foto_da_estrarre on fonti_foto (id_annuncio) where stato = 'da estrarre';
alter table fonti_foto enable row level security;
