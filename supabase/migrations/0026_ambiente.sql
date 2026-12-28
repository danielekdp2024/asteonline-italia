-- Ogni database dichiara di quale ambiente è: «produzione» o «prova» (Daniele, 17/12/2026: sito di prova aoi-prova.it).
--
-- Perché: il sito di prova e il suo servizio hanno le loro impostazioni (database, FTP, Stripe, posta). Se per errore
-- una di queste è quella di produzione, non deve succedere nulla in silenzio. Il database è il punto in cui tutti
-- arrivano, quindi è lui a dire chi è:
--   · il sito (PHP) manda nell'intestazione «x-aoi-ambiente» l'ambiente scritto nelle sue impostazioni: se non è
--     quello del database, le funzioni di scrittura rispondono «ambiente_sbagliato» e non scrivono nulla;
--   · il servizio sul Mac mini legge la riga all'avvio e si ferma se non è il suo ambiente;
--   · il workflow «Sito di prova» si ferma se il database non dichiara «prova».
--
-- Questa migrazione dichiara «produzione»: è il valore che non fa danni. Un database di prova dichiarato per errore
-- «produzione» viene solo rifiutato da sito, servizio e workflow di prova, con un errore chiaro.
-- Il database di prova lo dichiara il workflow «Sito di prova» quando lo trova vuoto (scripts/ambiente-database.ts crea
-- la tabella con «prova» prima delle migrazioni, e questa migrazione non la tocca). A mano, SOLO nel progetto di prova:
--   update ambiente set nome = 'prova';
--
-- Il sito di produzione continua a funzionare anche prima di caricare i PHP nuovi: senza intestazione la chiamata è
-- accettata solo dal database di produzione. Il database di prova pretende sempre l'intestazione.
--
-- Per tornare indietro: rilanciare sito_controllo dalla migrazione 0022; tabella e funzioni nuove possono restare.

-- Una riga sola. Stessa definizione in src/ambiente-db.ts (CREA_AMBIENTE): se cambia qui, cambia anche lì.
create table if not exists ambiente (
  uno  boolean primary key default true check (uno),
  nome text not null check (nome in ('produzione', 'prova'))
);
alter table ambiente enable row level security;   -- nessuna policy: non si legge dal sito
revoke all on ambiente from anon, authenticated;
insert into ambiente (nome) values ('produzione') on conflict (uno) do nothing;

-- L'ambiente del database. Senza riga (cancellata a mano) risponde null: nessuno lo prende per buono.
create or replace function ambiente_nome() returns text language sql stable security definer
set search_path = public, pg_temp as $$
  select nome from ambiente
$$;
revoke all on function ambiente_nome() from public, anon, authenticated;

-- Vero se la chiamata del sito è per questo database. Con l'intestazione: deve essere uguale all'ambiente del database.
-- Senza: va bene solo in produzione (i PHP di prima del 17/12 non la mandano).
create or replace function sito_ambiente_valido() returns boolean language sql stable security invoker
set search_path = public, pg_temp as $$
  select coalesce(
    case when i.valore is null then ambiente_nome() = 'produzione' else i.valore = ambiente_nome() end, false)
    from (select nullif(nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-aoi-ambiente', '') as valore) i
$$;
revoke all on function sito_ambiente_valido() from public, anon, authenticated;

-- Come nella migrazione 0022, più il controllo dell'ambiente (per primo: una chiamata arrivata al database sbagliato
-- non deve nemmeno far capire se la firma è giusta).
create or replace function sito_controllo(p_ip_hash text) returns text
language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin
  if not chiamata_dal_sito() then
    return null;
  end if;
  if not sito_ambiente_valido() then
    return 'ambiente_sbagliato';
  end if;
  if not sito_firma_valida() then
    return 'non_autorizzato';
  end if;
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then
    return 'richiesta_non_valida';
  end if;
  return null;
end $$;
revoke all on function sito_controllo(text) from public, anon, authenticated;
