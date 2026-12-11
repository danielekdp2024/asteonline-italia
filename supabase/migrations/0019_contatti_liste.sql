-- Contatti delle liste del sito (Daniele, 11/12/2026): «Avvisami quando esce» (libro.html, origine lista_libro) e
-- ebook gratuito «Il prezzo basso non basta» (il-prezzo-basso-non-basta.html, origine ebook_prezzo_basso).
--
-- Stesso database dei clienti e delle richieste (Supabase), nessun servizio esterno. Una riga per email e lista:
-- una seconda iscrizione con la stessa email aggiorna la riga (nome, consenso, parametri della campagna) e non ne crea
-- un'altra. La mail di conferma (per l'ebook: la mail con il PDF) la spedisce il servizio sul Mac mini, come le schede:
-- l'ebook arriva solo per email, così l'indirizzo è vero.
--
-- Dal sito si entra solo con contatto_iscrivi() (chiave anon, da iscrizione.php); la tabella non è leggibile dal sito.
-- Il servizio usa contatti_da_inviare() e contatto_inviato().

create table if not exists contatti_liste (
  id              bigserial primary key,
  email           text not null,
  nome            text not null,
  origine         text not null check (origine in ('lista_libro', 'ebook_prezzo_basso')),
  consenso_il     timestamptz not null,               -- presa visione dell'informativa (casella obbligatoria), ultima iscrizione
  iscritto_il     timestamptz not null default now(),  -- prima iscrizione
  aggiornato_il   timestamptz not null default now(),  -- ultima iscrizione
  iscrizioni      int not null default 1,
  utm_primo       jsonb not null default '{}'::jsonb,  -- campagna della prima iscrizione (utm_source, utm_medium, …)
  utm_ultimo      jsonb not null default '{}'::jsonb,  -- campagna dell'ultima iscrizione
  pagina          text,                                -- pagina da cui è arrivato (senza parametri)
  ip_hash         text,                                -- solo per il limite anti-spam; azzerato dopo 30 giorni
  mail_da_inviare boolean not null default true,
  mail_inviata_il timestamptz,
  mail_errore     text,
  unique (email, origine)
);
create index if not exists contatti_liste_da_inviare on contatti_liste (aggiornato_il) where mail_da_inviare;
create index if not exists contatti_liste_ip on contatti_liste (ip_hash, aggiornato_il) where ip_hash is not null;

alter table contatti_liste enable row level security;   -- nessuna policy: dal sito solo attraverso le funzioni qui sotto
revoke all on contatti_liste from anon, authenticated;

-- Solo i parametri di campagna ammessi, come testo breve.
create or replace function utm_pulito(p jsonb) returns jsonb language sql immutable as $$
  select coalesce(jsonb_object_agg(k, left(v, 150)), '{}'::jsonb)
    from jsonb_each_text(case when jsonb_typeof(p) = 'object' then p else '{}'::jsonb end) as t(k, v)
   where k in ('utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content') and btrim(v) <> ''
$$;

create or replace function contatto_iscrivi(p_nome text, p_email text, p_origine text, p_consenso boolean,
                                            p_utm jsonb default '{}'::jsonb, p_pagina text default null,
                                            p_ip_hash text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_nome text := btrim(regexp_replace(coalesce(p_nome, ''), '[[:cntrl:]]', '', 'g'));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_utm jsonb := utm_pulito(p_utm);
  v_riga contatti_liste;
begin
  if p_origine is null or p_origine not in ('lista_libro', 'ebook_prezzo_basso') then
    return jsonb_build_object('ok', false, 'errore', 'origine_non_valida');
  end if;
  if length(v_nome) < 1 or length(v_nome) > 80 then
    return jsonb_build_object('ok', false, 'errore', 'nome_non_valido');
  end if;
  if length(v_email) > 200 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('ok', false, 'errore', 'email_non_valida');
  end if;
  if not coalesce(p_consenso, false) then
    return jsonb_build_object('ok', false, 'errore', 'consenso_mancante');
  end if;
  if p_ip_hash is not null and
     (select count(*) from contatti_liste where ip_hash = p_ip_hash and aggiornato_il > now() - interval '1 hour') >= 5 then
    return jsonb_build_object('ok', false, 'errore', 'troppe_richieste');
  end if;

  select * into v_riga from contatti_liste where email = v_email and origine = p_origine for update;
  if not found then
    insert into contatti_liste (email, nome, origine, consenso_il, utm_primo, utm_ultimo, pagina, ip_hash)
    values (v_email, v_nome, p_origine, now(), v_utm, v_utm, left(p_pagina, 200), p_ip_hash);
    return jsonb_build_object('ok', true, 'nuovo', true);
  end if;
  -- già iscritto: si aggiorna la riga. La mail si rimanda (es. ebook perso), ma al massimo una ogni 10 minuti.
  update contatti_liste
     set nome = v_nome, consenso_il = now(), aggiornato_il = now(), iscrizioni = iscrizioni + 1,
         utm_ultimo = case when v_utm = '{}'::jsonb then utm_ultimo else v_utm end,
         pagina = coalesce(left(p_pagina, 200), pagina), ip_hash = coalesce(p_ip_hash, ip_hash),
         mail_da_inviare = mail_da_inviare or mail_inviata_il is null or mail_inviata_il < now() - interval '10 minutes'
   where id = v_riga.id;
  return jsonb_build_object('ok', true, 'nuovo', false);
end $$;

revoke all on function contatto_iscrivi(text, text, text, boolean, jsonb, text, text) from public;
grant execute on function contatto_iscrivi(text, text, text, boolean, jsonb, text, text) to anon;

-- Servizio sul Mac mini (utente del database, non il sito): mail da spedire, dalla più vecchia.
create or replace function contatti_da_inviare(p_limite int default 20)
returns table (id bigint, email text, nome text, origine text) language sql security invoker as $$
  select id, email, nome, origine from contatti_liste where mail_da_inviare order by aggiornato_il, id limit p_limite
$$;

create or replace function contatto_inviato(p_id bigint, p_errore text default null)
returns void language sql security invoker as $$
  update contatti_liste
     set mail_da_inviare = (p_errore is not null and p_errore like 'attesa:%'),   -- «attesa:…» = si riprova (es. PDF mancante)
         mail_inviata_il = case when p_errore is null then now() else mail_inviata_il end,
         mail_errore = p_errore
   where id = p_id
$$;

revoke all on function contatti_da_inviare(int) from public, anon, authenticated;
revoke all on function contatto_inviato(bigint, text) from public, anon, authenticated;

-- Impronta IP: solo 30 giorni, come per le richieste (si chiama ogni giorno con richieste_pulizia).
create or replace function contatti_pulizia() returns int language plpgsql security invoker as $$
declare v int;
begin
  update contatti_liste set ip_hash = null where ip_hash is not null and aggiornato_il < now() - interval '30 days';
  get diagnostics v = row_count;
  return v;
end $$;
revoke all on function contatti_pulizia() from public, anon, authenticated;
