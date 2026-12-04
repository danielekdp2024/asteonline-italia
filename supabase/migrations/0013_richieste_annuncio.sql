-- Coda delle richieste dal sito (link di un annuncio → scheda dell'asta con perizia).
-- Tabella richieste_annuncio: il nome 'richieste' è già dell'area clienti.
-- Il sito (PHP su Aruba) usa SOLO le due funzioni richiesta_crea / richiesta_stato, con la chiave anon:
-- le tabelle non sono leggibili né scrivibili da anon e authenticated.
-- Il servizio sul Mac mini usa la connessione diretta al database (stessa di raccolta e sito)
-- e le funzioni coda_*, riservate a chi non è anon/authenticated.
-- Una richiesta alla volta: coda_prendi usa "for update skip locked" e un blocco che scade.

create table if not exists richieste_annuncio (
  id            bigint generated always as identity primary key,
  codice        text not null unique default replace(gen_random_uuid()::text, '-', ''),
  link          text not null,
  email         text not null,
  consenso_il   timestamptz not null,
  ip_hash       text,
  stato         text not null default 'in_coda'
                check (stato in ('in_coda', 'in_lettura', 'in_ricerca_perizia', 'pronta', 'non_trovata', 'errore')),
  creata_il     timestamptz not null default now(),
  iniziata_il   timestamptz,
  finita_il     timestamptz,
  aggiornata_il timestamptz not null default now(),
  tentativi     int not null default 0,
  worker        text,
  blocco_fino   timestamptz,
  esito         jsonb,
  errore        text
);
create index if not exists richieste_coda_idx on richieste_annuncio (creata_il) where stato in ('in_coda', 'in_lettura', 'in_ricerca_perizia');
create index if not exists richieste_ip_idx on richieste_annuncio (ip_hash, creata_il);
alter table richieste_annuncio enable row level security;

-- Battito del servizio sul Mac mini (una riga per servizio).
create table if not exists servizio_stato (
  nome                text primary key,
  battito             timestamptz not null default now(),
  chrome_ok           boolean,
  sessione_astalegale text,       -- 'ok' | 'scaduta' | null (non controllata)
  dettagli            jsonb
);
alter table servizio_stato enable row level security;

revoke all on richieste_annuncio, servizio_stato from public, anon, authenticated;

-- Limiti del sito (oltre a quelli di PHP): per IP e in coda in totale.
create or replace function richiesta_crea(p_link text, p_email text, p_consenso boolean, p_ip_hash text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_link text := btrim(coalesce(p_link, ''));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_codice text;
  v_pos int;
begin
  if not coalesce(p_consenso, false) then
    return jsonb_build_object('ok', false, 'errore', 'consenso_mancante');
  end if;
  if length(v_link) > 500 or v_link !~* '^https://(www\.)?(idealista\.it|immobiliare\.it)/[^\s]+$' then
    return jsonb_build_object('ok', false, 'errore', 'link_non_valido');
  end if;
  if length(v_email) > 200 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('ok', false, 'errore', 'email_non_valida');
  end if;
  if p_ip_hash is not null and
     (select count(*) from richieste_annuncio where ip_hash = p_ip_hash and creata_il > now() - interval '1 hour') >= 5 then
    return jsonb_build_object('ok', false, 'errore', 'troppe_richieste');
  end if;
  if (select count(*) from richieste_annuncio where stato in ('in_coda', 'in_lettura', 'in_ricerca_perizia')) >= 200 then
    return jsonb_build_object('ok', false, 'errore', 'coda_piena');
  end if;
  insert into richieste_annuncio (link, email, consenso_il, ip_hash)
  values (v_link, v_email, now(), p_ip_hash)
  returning codice into v_codice;
  select count(*)::int into v_pos from richieste_annuncio
   where stato in ('in_coda', 'in_lettura', 'in_ricerca_perizia')
     and creata_il <= (select creata_il from richieste_annuncio where codice = v_codice);
  return jsonb_build_object('ok', true, 'codice', v_codice, 'posizione', v_pos);
end $$;

-- Stato di una richiesta: solo con il codice lungo. L'esito si vede solo a richiesta finita.
create or replace function richiesta_stato(p_codice text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r richieste_annuncio;
  v_pos int;
  v_battito timestamptz;
begin
  select * into r from richieste_annuncio where codice = p_codice;
  if not found then
    return jsonb_build_object('ok', false, 'errore', 'non_trovata');
  end if;
  select count(*)::int into v_pos from richieste_annuncio
   where stato in ('in_coda', 'in_lettura', 'in_ricerca_perizia') and creata_il <= r.creata_il;
  select max(battito) into v_battito from servizio_stato;
  return jsonb_build_object(
    'ok', true,
    'stato', r.stato,
    'posizione', case when r.stato in ('in_coda', 'in_lettura', 'in_ricerca_perizia') then v_pos end,
    'esito', case when r.stato in ('pronta', 'non_trovata') then r.esito end,
    'servizio_attivo', coalesce(v_battito > now() - interval '5 minutes', false),
    'aggiornata_il', r.aggiornata_il
  );
end $$;

revoke all on function richiesta_crea(text, text, boolean, text) from public;
revoke all on function richiesta_stato(text) from public;
grant execute on function richiesta_crea(text, text, boolean, text) to anon;
grant execute on function richiesta_stato(text) to anon;

-- ───────────── Funzioni del servizio sul Mac mini (non per anon) ─────────────

-- Prende la richiesta più vecchia in coda, oppure una il cui blocco è scaduto (servizio morto a metà).
-- Al terzo tentativo la richiesta va in errore invece di ripartire.
create or replace function coda_prendi(p_worker text, p_blocco_min int default 10)
returns setof richieste_annuncio language plpgsql security invoker as $$
declare
  r richieste_annuncio;
begin
  -- richieste bloccate da troppo tempo e già tentate 3 volte: errore
  update richieste_annuncio set stato = 'errore', errore = 'troppi tentativi', finita_il = now(), aggiornata_il = now(), blocco_fino = null
   where stato in ('in_lettura', 'in_ricerca_perizia') and blocco_fino < now() and tentativi >= 3;

  select * into r from richieste_annuncio
   where stato = 'in_coda'
      or (stato in ('in_lettura', 'in_ricerca_perizia') and blocco_fino < now() and tentativi < 3)
   order by creata_il
   limit 1
   for update skip locked;
  if not found then
    return;
  end if;
  update richieste_annuncio
     set stato = 'in_lettura', worker = p_worker, tentativi = tentativi + 1,
         iniziata_il = coalesce(iniziata_il, now()), aggiornata_il = now(),
         blocco_fino = now() + make_interval(mins => p_blocco_min)
   where id = r.id
   returning * into r;
  return next r;
  return;
end $$;

-- Avanzamento o fine. Gli stati finali azzerano il blocco; quelli intermedi lo rinnovano.
create or replace function coda_aggiorna(p_id bigint, p_stato text, p_esito jsonb default null, p_errore text default null,
                                         p_blocco_min int default 10)
returns void language plpgsql security invoker as $$
begin
  if p_stato not in ('in_lettura', 'in_ricerca_perizia', 'pronta', 'non_trovata', 'errore') then
    raise exception 'stato non valido: %', p_stato;
  end if;
  update richieste_annuncio
     set stato = p_stato,
         esito = coalesce(p_esito, esito),
         errore = coalesce(p_errore, errore),
         aggiornata_il = now(),
         finita_il = case when p_stato in ('pronta', 'non_trovata', 'errore') then now() else finita_il end,
         blocco_fino = case when p_stato in ('pronta', 'non_trovata', 'errore') then null
                            else now() + make_interval(mins => p_blocco_min) end
   where id = p_id;
end $$;

create or replace function servizio_battito(p_nome text, p_chrome_ok boolean default null,
                                            p_sessione_astalegale text default null, p_dettagli jsonb default null)
returns void language sql security invoker as $$
  insert into servizio_stato (nome, battito, chrome_ok, sessione_astalegale, dettagli)
  values (p_nome, now(), p_chrome_ok, p_sessione_astalegale, p_dettagli)
  on conflict (nome) do update
    set battito = now(), chrome_ok = excluded.chrome_ok,
        sessione_astalegale = excluded.sessione_astalegale, dettagli = excluded.dettagli
$$;

revoke all on function coda_prendi(text, int) from public, anon, authenticated;
revoke all on function coda_aggiorna(bigint, text, jsonb, text, int) from public, anon, authenticated;
revoke all on function servizio_battito(text, boolean, text, jsonb) from public, anon, authenticated;
