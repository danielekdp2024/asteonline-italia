-- Torna indietro dalla migrazione 0035 (stato delle foto). Da lanciare solo con l'ok di Daniele.
-- Effetto: si perdono gli stati e i riferimenti alle copie corrette (le copie restano su Drive, cartella «foto
-- corrette», e gli originali non sono mai stati toccati). Con la #141 unita l'esportazione vede che le colonne
-- mancano e non prepara foto nuove: nessuna foto non controllata va online neanche dopo il ritorno indietro.
-- Prima spegnere la correzione (il giro delle 05:15 si ferma da solo se la riga dell'interruttore non c'è).
begin;
delete from pvp_config where chiave in ('correzione_foto_nuove', 'ripasso_gallerie');
drop table if exists gallerie_corrette;
drop index if exists immagini_da_controllare;
alter table immagini
  drop column if exists controllata_il,
  drop column if exists controllo,
  drop column if exists ritagli_corretti,
  drop column if exists drive_file_id_corretta,
  drop column if exists stato;
commit;
