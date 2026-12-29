-- Indietro della 0036: toglie l'interruttore C (il giro dell'estrazione torna a non fare nulla) e l'indice.
-- Le foto già estratte restano in `immagini` con il loro stato: per toglierle serve un ok a parte di Daniele.
delete from pvp_config where chiave = 'estrazione_pdf_foto';
drop index if exists allegati_sha256;
