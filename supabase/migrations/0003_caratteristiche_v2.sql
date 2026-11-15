-- Scheda della perizia, versione 2 (15/11/2026): valore di stima del perito, riscaldamento,
-- piani dell'edificio e una descrizione chiara per il sito. `versione` dice con quale scheda
-- è stata letta l'asta: le righe più vecchie si rileggono da sole, una volta.
alter table caratteristiche add column if not exists versione int not null default 1;
alter table caratteristiche add column if not exists valore_stima numeric(14,2);
alter table caratteristiche add column if not exists riscaldamento text;
alter table caratteristiche add column if not exists piani_edificio int;
alter table caratteristiche add column if not exists descrizione text;
