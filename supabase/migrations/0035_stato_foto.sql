-- Stato del controllo di ogni foto (regole foto di Daniele, 28/12/2026): online va solo la copia corretta,
-- ricontrollata e «approvata». L'originale (drive_file_id) resta nell'archivio interno e non cambia mai.
-- DA APPLICARE SOLO CON L'OK DI DANIELE. Per tornare indietro: supabase/indietro/0035_stato_foto_indietro.sql.
--
-- Cosa cambia per il sito appena applicata: niente finché la correzione è spenta. Con la #141 unita l'esportazione
-- prepara solo le foto «approvate»; prima della correzione nessuna lo è, quindi nessuna foto NUOVA va online
-- (quelle già online restano identiche: le tocca solo il ripasso, interruttore B, con un ok a parte).
alter table immagini
  add column if not exists stato text not null default 'da_controllare'
    check (stato in ('da_controllare', 'corretta', 'da_guardare', 'approvata', 'esclusa')),
  -- copia corretta su Drive (cartella «foto corrette»), o lo stesso originale se non c'era nulla da correggere
  add column if not exists drive_file_id_corretta text,
  -- pagina di perizia con più foto: le copie corrette dei ritagli, in ordine (al posto della pagina)
  add column if not exists ritagli_corretti text[],
  -- esito del controllo: cosa è stato fatto, problemi rimasti, tentativi, costo (per il resoconto e per verificare)
  add column if not exists controllo jsonb,
  add column if not exists controllata_il timestamptz;

create index if not exists immagini_da_controllare on immagini (id_annuncio, ordine) where stato = 'da_controllare';

-- Gallerie già online rifatte con le copie corrette (ripasso delle foto online, punto 8 del 28/12): l'asta entra qui
-- quando le sue foto vecchie vengono tolte dal server, e il giro dopo la ricarica con le sole approvate.
create table if not exists gallerie_corrette (
  id_annuncio bigint primary key references aste on delete cascade,
  rifatta_il  timestamptz not null default now()
);
alter table gallerie_corrette enable row level security;

-- Due interruttori, entrambi nati SPENTI (Daniele, 29/12/2026). Li accende solo Daniele, uno alla volta:
--   A, foto scaricate di aste SENZA foto online:  update pvp_config set valore = '"accesa"' where chiave = 'correzione_foto_nuove';
--   B, ripasso delle gallerie GIÀ online (ok a parte): update pvp_config set valore = '"accesa"' where chiave = 'ripasso_gallerie';
insert into pvp_config (chiave, valore) values ('correzione_foto_nuove', '"spenta"'), ('ripasso_gallerie', '"spenta"')
  on conflict (chiave) do nothing;
