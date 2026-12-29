-- Aste con una planimetria pulita pronta per la Scheda Analisi (Daniele, 21/12/2026).
--
-- Serve solo ad accendere la voce «Planimetria» (col lucchetto) nella pagina dell'asta (#122): una riga = «sì»,
-- nessuna riga = «no». Niente nomi di file, percorsi o provenienza: le planimetrie restano sul Mac mini e vanno solo
-- nella Scheda Analisi.
-- La riscrive per intero il Mac mini (src/sito/planimetrie-pronte.ts --scrivi): aggiunge le aste nuove e toglie quelle
-- la cui planimetria non c'è più, così al giro dopo tornano «no».
-- Il sito pubblico non la legge: la legge l'esportazione (GitHub, ruolo del database), che se la tabella manca o la
-- query fallisce lascia la voce spenta senza fermare il giro.
--
-- Per tornare indietro: drop table planimetrie_pronte;

create table if not exists planimetrie_pronte (
  id_annuncio bigint primary key,
  aggiornato  timestamptz not null default now()
);

alter table planimetrie_pronte enable row level security;
revoke all on planimetrie_pronte from anon, authenticated;
