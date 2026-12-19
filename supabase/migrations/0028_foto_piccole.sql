-- 0028 — Foto piccole (Daniele, 19/12): una foto sotto gli 800 px di larghezza, se il portale non ne ha una versione
-- più grande, si salva comunque ma col segno «piccola» e non va nella galleria del sito.
-- Le aste che hanno solo foto piccole contano come «senza foto» (si ricontrollano dopo 14 giorni).
-- Idempotente.
alter table immagini add column if not exists piccola boolean not null default false;
comment on column immagini.piccola is 'foto sotto gli 800 px di larghezza senza versione più grande: salvata, mai nella galleria del sito (0028)';
