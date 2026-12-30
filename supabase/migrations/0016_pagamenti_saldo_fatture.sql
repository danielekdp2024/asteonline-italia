-- Pagamenti (Stripe), saldo schede per cliente e coda «da fatturare». Decisioni di Daniele del 6-7/12/2026.
--
-- Prezzi (IVA 22% inclusa) e regole stanno nella configurazione del servizio sul Mac mini (prezzi.json): il servizio
-- li copia nella tabella `listino`, da cui li leggono il sito e richiesta_crea. Nel database non c'è nessuna chiave Stripe.
--
-- Saldo: ogni riga di `crediti` è un gruppo di schede (le 2 gratuite, un pacchetto, un mese di abbonamento) con una
-- scadenza. Una richiesta nuova PRENOTA una scheda (usate + 1) dal credito che scade prima, le gratuite per prime;
-- se la scheda non si può fare (non_trovata, errore) il servizio la restituisce con credito_rilascia.
-- Senza saldo la richiesta resta in `attesa_pagamento`: parte da sola quando il pagamento è registrato.
--
-- Regole confermate da Daniele (7/12):
-- - 2 schede gratuite una sola volta per email (non ogni mese);
-- - pacchetti 1/3/10 validi 12 mesi dall'acquisto;
-- - abbonamento: fino a 20 schede per mese pagato (erano 50 fino alla decisione del 30/12/2026; il numero sta nel listino,
--   che il servizio scrive da prezzi.json), le non usate non passano al mese dopo; disdetta quando si vuole,
--   attivo fino a fine periodo (gestita da Stripe);
-- - una fattura per ogni pagamento, compreso ogni rinnovo: coda `fatture_da_emettere`, scadenza = data del pagamento
--   + 12 giorni (confermato dal commercialista), avviso a Daniele a 3 giorni dalla scadenza.
--
-- Dati di fatturazione (codice fiscale, residenza / P.IVA, sede, SDI o PEC): solo per chi paga, in `pagamenti.fatturazione`.
-- Conservazione 10 anni (obbligo fiscale): NON vanno toccati da richieste_pulizia.

-- ───────────── listino (scritto dal servizio dalla configurazione) ─────────────
create table if not exists listino (
  prodotto      text primary key,              -- '1', '3', '10', 'abbonamento', '_gratuite'
  nome          text not null,
  prezzo_cent   int not null default 0,         -- IVA inclusa
  schede        int not null,
  mesi_validita int,                            -- pacchetti: 12; abbonamento: null (vale il periodo pagato)
  ricorrente    boolean not null default false,
  attivo        boolean not null default true,
  aggiornato_il timestamptz not null default now()
);
alter table listino enable row level security;

-- ───────────── pagamenti ─────────────
create table if not exists pagamenti (
  id                  bigint generated always as identity primary key,
  codice              text not null unique default replace(gen_random_uuid()::text, '-', ''),
  email               text not null,
  prodotto            text not null references listino (prodotto),
  importo_cent        int not null,
  stato               text not null default 'nuovo'
                      check (stato in ('nuovo', 'in_checkout', 'pagato', 'annullato', 'scaduto', 'errore')),
  richiesta_codice    text,                     -- la richiesta che aspettava il pagamento, se c'è
  fatturazione        jsonb not null,           -- {tipo: privato|azienda, ...}
  consenso_recesso_il timestamptz not null,     -- casella NON preselezionata: rinuncia al recesso, esecuzione immediata
  ip_hash             text,
  stripe_sessione     text unique,
  url_checkout        text,
  stripe_pagamento    text,                     -- payment_intent (pacchetti) o fattura Stripe (abbonamento)
  stripe_abbonamento  text,
  stripe_cliente      text,
  errore              text,
  creato_il           timestamptz not null default now(),
  aggiornato_il       timestamptz not null default now(),
  pagato_il           timestamptz
);
create index if not exists pagamenti_nuovi_idx on pagamenti (creato_il) where stato = 'nuovo';
create index if not exists pagamenti_email_idx on pagamenti (email);
alter table pagamenti enable row level security;

-- ───────────── saldo schede ─────────────
create table if not exists crediti (
  id           bigint generated always as identity primary key,
  email        text not null,
  origine      text not null check (origine in ('gratuite', 'pacchetto', 'abbonamento')),
  pagamento_id bigint references pagamenti (id),
  schede       int not null check (schede >= 0),
  usate        int not null default 0 check (usate >= 0),
  valido_dal   timestamptz not null default now(),
  scade_il     timestamptz,                     -- null = non scade (gratuite)
  rif_stripe   text unique,                     -- fattura Stripe del mese di abbonamento: un credito per rinnovo
  creato_il    timestamptz not null default now(),
  check (usate <= schede)
);
create index if not exists crediti_email_idx on crediti (email);
create unique index if not exists crediti_gratuite_una_volta on crediti (email) where origine = 'gratuite';
alter table crediti enable row level security;

alter table richieste_annuncio add column if not exists credito_id bigint references crediti (id);
alter table richieste_annuncio drop constraint if exists richieste_annuncio_stato_check;
alter table richieste_annuncio add constraint richieste_annuncio_stato_check
  check (stato in ('attesa_pagamento', 'in_coda', 'in_lettura', 'in_ricerca_perizia', 'pronta', 'non_trovata', 'errore'));

-- ───────────── coda «da fatturare» ─────────────
create table if not exists fatture_da_emettere (
  id              bigint generated always as identity primary key,
  pagamento_id    bigint not null references pagamenti (id),
  rif_stripe      text not null unique,         -- payment_intent o fattura Stripe: una fattura per incasso
  email           text not null,
  descrizione     text not null,
  importo_cent    int not null,                 -- IVA inclusa
  iva_percento    numeric(4, 1) not null,
  fatturazione    jsonb not null,               -- copia dei dati al momento del pagamento
  data_pagamento  timestamptz not null,
  scadenza        date not null,                -- data del pagamento + 12 giorni
  stato           text not null default 'da_fatturare' check (stato in ('da_fatturare', 'emessa')),
  numero          text,                         -- numero della fattura (da 1), quando emessa
  emessa_il       timestamptz,
  creato_il       timestamptz not null default now()
);
create index if not exists fatture_da_emettere_stato_idx on fatture_da_emettere (scadenza) where stato = 'da_fatturare';
alter table fatture_da_emettere enable row level security;

-- eventi Stripe già lavorati (il servizio li legge dall'API: niente webhook pubblico)
create table if not exists stripe_eventi (
  id         text primary key,
  tipo       text not null,
  lavorato_il timestamptz not null default now()
);
alter table stripe_eventi enable row level security;

-- ───────────── controlli dei dati di fatturazione ─────────────
-- Codice fiscale delle persone fisiche: formato e carattere di controllo (omocodie comprese).
create or replace function codice_fiscale_valido(p text) returns boolean language plpgsql immutable as $$
declare
  cf text := upper(btrim(coalesce(p, '')));
  dispari int[] := array[1, 0, 5, 7, 9, 13, 15, 17, 19, 21, 2, 4, 18, 20, 11, 3, 6, 8, 12, 14, 16, 10, 22, 25, 24, 23];
  s int := 0;
  c text;
  v int;
begin
  if cf !~ '^[A-Z]{6}[0-9LMNPQRSTUV]{2}[A-EHLMPRST][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$' then
    return false;
  end if;
  for i in 1..15 loop
    c := substr(cf, i, 1);
    v := case when c ~ '[0-9]' then ascii(c) - 48 else ascii(c) - 65 end;
    s := s + case when i % 2 = 1 then dispari[v + 1] else v end;
  end loop;
  return chr(65 + s % 26) = substr(cf, 16, 1);
end $$;

-- Partita IVA italiana: 11 cifre e cifra di controllo.
create or replace function partita_iva_valida(p text) returns boolean language plpgsql immutable as $$
declare
  pi text := regexp_replace(upper(btrim(coalesce(p, ''))), '^IT', '');
  s int := 0;
  d int;
begin
  if pi !~ '^[0-9]{11}$' then
    return false;
  end if;
  for i in 1..10 loop
    d := substr(pi, i, 1)::int;
    if i % 2 = 0 then
      d := d * 2;
      if d > 9 then d := d - 9; end if;
    end if;
    s := s + d;
  end loop;
  return (10 - s % 10) % 10 = substr(pi, 11, 1)::int;
end $$;

-- Ritorna null se i dati sono completi e validi, altrimenti il codice dell'errore.
create or replace function fatturazione_errore(f jsonb) returns text language plpgsql immutable as $$
declare
  t text := f ->> 'tipo';
  vuoto boolean;
begin
  if t = 'privato' then
    if coalesce(btrim(f ->> 'nome'), '') = '' or coalesce(btrim(f ->> 'cognome'), '') = '' then return 'nome_mancante'; end if;
    if not codice_fiscale_valido(f ->> 'codice_fiscale') then return 'codice_fiscale_non_valido'; end if;
  elsif t = 'azienda' then
    if coalesce(btrim(f ->> 'ragione_sociale'), '') = '' then return 'ragione_sociale_mancante'; end if;
    if not partita_iva_valida(f ->> 'partita_iva') then return 'partita_iva_non_valida'; end if;
    if coalesce(btrim(f ->> 'sdi'), '') !~* '^[A-Z0-9]{7}$' and coalesce(btrim(f ->> 'pec'), '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      return 'sdi_o_pec_mancante';
    end if;
  else
    return 'tipo_mancante';
  end if;
  vuoto := coalesce(btrim(f ->> 'indirizzo'), '') = '' or coalesce(btrim(f ->> 'cap'), '') !~ '^[0-9]{5}$'
           or coalesce(btrim(f ->> 'comune'), '') = '' or coalesce(btrim(f ->> 'provincia'), '') !~* '^[A-Z]{2}$';
  if vuoto then return 'indirizzo_incompleto'; end if;
  if exists (select 1 from jsonb_each_text(f) where length(value) > 200) then return 'campo_troppo_lungo'; end if;
  return null;
end $$;

-- ───────────── saldo ─────────────
create or replace function saldo_schede(p_email text) returns int language sql stable security invoker as $$
  select coalesce(sum(schede - usate), 0)::int from crediti
   where email = lower(btrim(p_email)) and valido_dal <= now() and (scade_il is null or scade_il > now())
$$;

-- Prenota una scheda per la richiesta (le gratuite per prime, poi il credito che scade prima). true se riuscita.
create or replace function credito_prenota(p_richiesta bigint) returns boolean language plpgsql security invoker as $$
declare
  r richieste_annuncio;
  v_credito bigint;
  v_gratuite int := coalesce((select schede from listino where prodotto = '_gratuite' and attivo), 2);
begin
  select * into r from richieste_annuncio where id = p_richiesta for update;
  if r.credito_id is not null then
    return true;
  end if;
  -- le gratuite si creano al primo uso, una volta sola per email (indice unico)
  insert into crediti (email, origine, schede) values (r.email, 'gratuite', v_gratuite) on conflict do nothing;
  select id into v_credito from crediti
   where email = r.email and usate < schede and valido_dal <= now() and (scade_il is null or scade_il > now())
   order by (origine = 'gratuite') desc, scade_il nulls last, id
   limit 1
   for update;
  if v_credito is null then
    return false;
  end if;
  update crediti set usate = usate + 1 where id = v_credito;
  update richieste_annuncio set credito_id = v_credito where id = p_richiesta;
  return true;
end $$;

-- Restituisce la scheda prenotata (richiesta non_trovata o errore: la scheda non si scala).
create or replace function credito_rilascia(p_richiesta bigint) returns void language plpgsql security invoker as $$
declare
  v_credito bigint;
begin
  select credito_id into v_credito from richieste_annuncio where id = p_richiesta for update;
  if v_credito is not null then
    update richieste_annuncio set credito_id = null where id = p_richiesta;
    update crediti set usate = greatest(usate - 1, 0) where id = v_credito;
  end if;
end $$;

-- Dopo un pagamento: le richieste di quell'email in attesa partono, finché c'è saldo (dalla più vecchia).
create or replace function richieste_sblocca(p_email text) returns int language plpgsql security invoker as $$
declare
  r record;
  n int := 0;
begin
  for r in select id from richieste_annuncio where email = lower(btrim(p_email)) and stato = 'attesa_pagamento'
            order by creata_il loop
    exit when not credito_prenota(r.id);
    update richieste_annuncio set stato = 'in_coda', aggiornata_il = now() where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ───────────── richiesta_crea: ora con il saldo ─────────────
create or replace function richiesta_crea(p_link text, p_email text, p_consenso_contatto boolean default false,
                                          p_ip_hash text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_link text := btrim(coalesce(p_link, ''));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_id bigint;
  v_codice text;
  v_pos int;
begin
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
  insert into richieste_annuncio (link, email, consenso_il, contatto_consenso_il, ip_hash, stato)
  values (v_link, v_email, now(), case when coalesce(p_consenso_contatto, false) then now() end, p_ip_hash, 'attesa_pagamento')
  returning id, codice into v_id, v_codice;
  if not credito_prenota(v_id) then
    return jsonb_build_object('ok', true, 'codice', v_codice, 'serve_pagamento', true);
  end if;
  update richieste_annuncio set stato = 'in_coda' where id = v_id;
  select count(*)::int into v_pos from richieste_annuncio
   where stato in ('in_coda', 'in_lettura', 'in_ricerca_perizia')
     and creata_il <= (select creata_il from richieste_annuncio where id = v_id);
  return jsonb_build_object('ok', true, 'codice', v_codice, 'posizione', v_pos, 'saldo', saldo_schede(v_email));
end $$;

revoke all on function richiesta_crea(text, text, boolean, text) from public;
grant execute on function richiesta_crea(text, text, boolean, text) to anon;

-- ───────────── funzioni per il sito (anon) ─────────────
create or replace function listino_pubblico() returns jsonb language sql stable security definer
set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('prodotto', prodotto, 'nome', nome, 'prezzo_cent', prezzo_cent,
                  'schede', schede, 'mesi_validita', mesi_validita, 'ricorrente', ricorrente) order by ricorrente, prezzo_cent), '[]')
    from listino where attivo and prodotto <> '_gratuite'
$$;

-- Nuovo pagamento dal sito. Il servizio sul Mac mini crea la pagina di Stripe Checkout (url_checkout) entro pochi secondi.
create or replace function pagamento_crea(p_email text, p_prodotto text, p_fatturazione jsonb, p_consenso_recesso boolean,
                                          p_richiesta_codice text default null, p_ip_hash text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  l listino;
  v_err text;
  v_codice text;
begin
  if length(v_email) > 200 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('ok', false, 'errore', 'email_non_valida');
  end if;
  select * into l from listino where prodotto = p_prodotto and attivo and prodotto <> '_gratuite';
  if not found then
    return jsonb_build_object('ok', false, 'errore', 'prodotto_non_valido');
  end if;
  if not coalesce(p_consenso_recesso, false) then
    return jsonb_build_object('ok', false, 'errore', 'consenso_recesso_mancante');
  end if;
  v_err := fatturazione_errore(p_fatturazione);
  if v_err is not null then
    return jsonb_build_object('ok', false, 'errore', v_err);
  end if;
  if p_richiesta_codice is not null and not exists (select 1 from richieste_annuncio
       where codice = p_richiesta_codice and email = v_email) then
    return jsonb_build_object('ok', false, 'errore', 'richiesta_non_trovata');
  end if;
  if p_ip_hash is not null and
     (select count(*) from pagamenti where ip_hash = p_ip_hash and creato_il > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('ok', false, 'errore', 'troppe_richieste');
  end if;
  insert into pagamenti (email, prodotto, importo_cent, richiesta_codice, fatturazione, consenso_recesso_il, ip_hash)
  values (v_email, l.prodotto, l.prezzo_cent, p_richiesta_codice, p_fatturazione, now(), p_ip_hash)
  returning codice into v_codice;
  return jsonb_build_object('ok', true, 'codice', v_codice);
end $$;

-- Stato del pagamento per la pagina del sito: url della pagina di Stripe quando pronta, poi l'esito.
create or replace function pagamento_stato(p_codice text) returns jsonb language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  p pagamenti;
  v_battito timestamptz;
begin
  select * into p from pagamenti where codice = p_codice;
  if not found then
    return jsonb_build_object('ok', false, 'errore', 'non_trovato');
  end if;
  select max(battito) into v_battito from servizio_stato;
  return jsonb_build_object('ok', true, 'stato', p.stato,
    'url_checkout', case when p.stato = 'in_checkout' then p.url_checkout end,
    'saldo', case when p.stato = 'pagato' then saldo_schede(p.email) end,
    'servizio_attivo', coalesce(v_battito > now() - interval '5 minutes', false));
end $$;

revoke all on function listino_pubblico() from public;
revoke all on function pagamento_crea(text, text, jsonb, boolean, text, text) from public;
revoke all on function pagamento_stato(text) from public;
grant execute on function listino_pubblico() to anon;
grant execute on function pagamento_crea(text, text, jsonb, boolean, text, text) to anon;
grant execute on function pagamento_stato(text) to anon;

-- funzioni del servizio: mai per anon
revoke all on function saldo_schede(text) from public, anon, authenticated;
revoke all on function credito_prenota(bigint) from public, anon, authenticated;
revoke all on function credito_rilascia(bigint) from public, anon, authenticated;
revoke all on function richieste_sblocca(text) from public, anon, authenticated;

-- Richiesta finita senza scheda (non_trovata o errore, anche per «troppi tentativi» in coda_prendi): la scheda torna nel saldo.
create or replace function richieste_rilascia_credito() returns trigger language plpgsql security invoker as $$
begin
  if new.stato in ('non_trovata', 'errore') and new.credito_id is not null then
    update crediti set usate = greatest(usate - 1, 0) where id = new.credito_id;
    new.credito_id := null;
  end if;
  return new;
end $$;

drop trigger if exists richieste_rilascia_credito on richieste_annuncio;
create trigger richieste_rilascia_credito before update of stato on richieste_annuncio
  for each row when (new.stato is distinct from old.stato) execute function richieste_rilascia_credito();
