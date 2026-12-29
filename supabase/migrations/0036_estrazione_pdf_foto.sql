-- Interruttore C: foto dai PDF di foto degli allegati PVP (Daniele, 29/12/2026). Nasce SPENTO.
-- DA APPLICARE SOLO CON L'OK DI DANIELE, dopo la 0035. Per tornare indietro: supabase/indietro/0036_estrazione_pdf_foto_indietro.sql.
--
-- Cosa cambia per il sito appena applicata: niente. Con C acceso, il giro del Mac (04:30) estrae le foto dei PDF di
-- aste SENZA foto online, solo quando la coda della fase A è vuota, e le registra in `immagini` come foto PVP
-- «da_controllare» (lotto certo) o «da_guardare» (lotto incerto). Online va solo la copia corretta e approvata.
--   accendere C:  update pvp_config set valore = '"accesa"' where chiave = 'estrazione_pdf_foto';
insert into pvp_config (chiave, valore) values ('estrazione_pdf_foto', '"spenta"') on conflict (chiave) do nothing;

-- Lo stesso PDF in più aste (stessa impronta): serve a capire se il lotto delle foto è certo. Senza indice il
-- conteggio per impronta scorre tutta la tabella degli allegati.
create index if not exists allegati_sha256 on allegati (sha256) where sha256 is not null;
