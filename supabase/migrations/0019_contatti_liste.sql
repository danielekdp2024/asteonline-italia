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
--
-- Consensi (Daniele, 11/12, base giuridica: consenso): casella obbligatoria «lista» (avviso del libro / invio dell'ebook)
-- e casella FACOLTATIVA, distinta, «consulenza» (comunicazioni sulla consulenza). Per ciascuna: data e ora, e ogni
-- consenso dato o revocato finisce anche nel registro contatti_consensi (prova del consenso).
-- Telefono: facoltativo (formato italiano), salvato solo se il contatto lo scrive; serve alla consulenza.
-- Disiscrizione: ogni mail ha un link con il codice del contatto (disiscrizione.php → contatto_disiscrivi):
-- si tolgono TUTTE le liste di quell'email e il consenso alla consulenza; nessuna mail parte più. Subito si cancellano
-- nome, telefono, parametri della campagna, pagina e impronta IP: restano solo l'email e il registro dei consensi.
-- Conservazione (approvata dal legale l'11/12): 24 mesi dall'ultima interazione (iscrizione, invio, disiscrizione),
-- anche per la lista del libro; poi la riga e il suo registro si cancellano (contatti_pulizia, ogni giorno).

create table if not exists contatti_liste (
  id              bigserial primary key,
  email           text not null,
  nome            text,                                -- null dopo la cancellazione dalla lista
  telefono        text,                                -- facoltativo, formato +39…; null dopo la cancellazione
  origine         text not null check (origine in ('lista_libro', 'ebook_prezzo_basso')),
  consenso_il     timestamptz not null,               -- casella obbligatoria «lista»: data e ora dell'ultimo consenso
  consenso_consulenza    boolean not null default false,  -- casella facoltativa «consulenza»
  consenso_consulenza_il timestamptz,                      -- data e ora del consenso alla consulenza (null = mai dato)
  token           uuid not null default gen_random_uuid() unique,  -- codice del link per cancellarsi (nelle mail)
  disiscritto_il  timestamptz,                         -- si è cancellato: niente più mail (si azzera se si riiscrive)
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

-- Registro dei consensi: ogni casella spuntata e ogni revoca, con data e ora (si cancella con il contatto).
create table if not exists contatti_consensi (
  id          bigserial primary key,
  contatto_id bigint not null references contatti_liste (id) on delete cascade,
  il          timestamptz not null default now(),
  casella     text not null check (casella in ('lista', 'consulenza')),
  azione      text not null check (azione in ('dato', 'revocato')),
  pagina      text
);
create index if not exists contatti_consensi_contatto on contatti_consensi (contatto_id, il);
alter table contatti_consensi enable row level security;
revoke all on contatti_consensi from anon, authenticated;

-- Solo i parametri di campagna ammessi, come testo breve.
create or replace function utm_pulito(p jsonb) returns jsonb language sql immutable as $$
  select coalesce(jsonb_object_agg(k, left(v, 150)), '{}'::jsonb)
    from jsonb_each_text(case when jsonb_typeof(p) = 'object' then p else '{}'::jsonb end) as t(k, v)
   where k in ('utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content') and btrim(v) <> ''
$$;

create or replace function contatto_iscrivi(p_nome text, p_email text, p_origine text, p_consenso boolean,
                                            p_utm jsonb default '{}'::jsonb, p_pagina text default null,
                                            p_ip_hash text default null, p_consulenza boolean default false,
                                            p_telefono text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_nome text := btrim(regexp_replace(coalesce(p_nome, ''), '[[:cntrl:]]', '', 'g'));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_utm jsonb := utm_pulito(p_utm);
  v_riga contatti_liste;
  v_consulenza boolean := coalesce(p_consulenza, false);
  v_pagina text := left(p_pagina, 200);
  v_tel text := regexp_replace(coalesce(p_telefono, ''), '[\s.()/-]', '', 'g');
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
  -- telefono italiano: +39 / 0039 facoltativo, poi cellulare (3…, 9-10 cifre) o fisso (0…, 6-11 cifre)
  if v_tel = '' then
    v_tel := null;
  elsif v_tel !~ '^(\+39|0039)?(3[0-9]{8,9}|0[0-9]{5,10})$' then
    return jsonb_build_object('ok', false, 'errore', 'telefono_non_valido');
  else
    v_tel := '+39' || regexp_replace(v_tel, '^(\+39|0039)', '');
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
    insert into contatti_liste (email, nome, telefono, origine, consenso_il, consenso_consulenza, consenso_consulenza_il,
                                utm_primo, utm_ultimo, pagina, ip_hash)
    values (v_email, v_nome, v_tel, p_origine, now(), v_consulenza, case when v_consulenza then now() end,
            v_utm, v_utm, v_pagina, p_ip_hash)
    returning * into v_riga;
    insert into contatti_consensi (contatto_id, casella, azione, pagina) values (v_riga.id, 'lista', 'dato', v_pagina);
    if v_consulenza then
      insert into contatti_consensi (contatto_id, casella, azione, pagina) values (v_riga.id, 'consulenza', 'dato', v_pagina);
    end if;
    return jsonb_build_object('ok', true, 'nuovo', true);
  end if;
  -- già iscritto: si aggiorna la riga. La mail si rimanda (es. ebook perso), ma al massimo una ogni 10 minuti.
  -- La casella «consulenza» lasciata vuota NON revoca un consenso dato prima: si revoca con il link o scrivendo.
  update contatti_liste
     set nome = v_nome, telefono = coalesce(v_tel, telefono), consenso_il = now(), aggiornato_il = now(), iscrizioni = iscrizioni + 1, disiscritto_il = null,
         consenso_consulenza = consenso_consulenza or v_consulenza,
         consenso_consulenza_il = case when v_consulenza then now() else consenso_consulenza_il end,
         utm_ultimo = case when v_utm = '{}'::jsonb then utm_ultimo else v_utm end,
         pagina = coalesce(v_pagina, pagina), ip_hash = coalesce(p_ip_hash, ip_hash),
         mail_da_inviare = mail_da_inviare or mail_inviata_il is null or mail_inviata_il < now() - interval '10 minutes'
                           or v_riga.disiscritto_il is not null
   where id = v_riga.id;
  insert into contatti_consensi (contatto_id, casella, azione, pagina) values (v_riga.id, 'lista', 'dato', v_pagina);
  if v_consulenza then
    insert into contatti_consensi (contatto_id, casella, azione, pagina) values (v_riga.id, 'consulenza', 'dato', v_pagina);
  end if;
  return jsonb_build_object('ok', true, 'nuovo', false);
end $$;

revoke all on function contatto_iscrivi(text, text, text, boolean, jsonb, text, text, boolean, text) from public;
grant execute on function contatto_iscrivi(text, text, text, boolean, jsonb, text, text, boolean, text) to anon;

-- Link «cancellati» delle mail (disiscrizione.php). Toglie tutte le liste di quell'email e il consenso alla consulenza,
-- e cancella subito nome, telefono, campagna, pagina e impronta IP (restano email e registro dei consensi).
-- Risponde solo ok/no: non dice a chi appartiene il codice.
create or replace function contatto_disiscrivi(p_token text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_email text;
  r record;
begin
  if p_token is null or p_token !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return jsonb_build_object('ok', false);
  end if;
  select email into v_email from contatti_liste where token = p_token::uuid;
  if v_email is null then
    return jsonb_build_object('ok', false);
  end if;
  for r in select id, consenso_consulenza from contatti_liste where email = v_email and disiscritto_il is null order by id for update loop
    insert into contatti_consensi (contatto_id, casella, azione, pagina) values (r.id, 'lista', 'revocato', 'disiscrizione');
    if r.consenso_consulenza then
      insert into contatti_consensi (contatto_id, casella, azione, pagina) values (r.id, 'consulenza', 'revocato', 'disiscrizione');
    end if;
  end loop;
  update contatti_liste
     set disiscritto_il = now(), aggiornato_il = now(), consenso_consulenza = false, mail_da_inviare = false,
         nome = null, telefono = null, utm_primo = '{}'::jsonb, utm_ultimo = '{}'::jsonb, pagina = null, ip_hash = null
   where email = v_email and (disiscritto_il is null or nome is not null);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function contatto_disiscrivi(text) from public;
grant execute on function contatto_disiscrivi(text) to anon;

-- Servizio sul Mac mini (utente del database, non il sito): mail da spedire, dalla più vecchia.
create or replace function contatti_da_inviare(p_limite int default 20)
returns table (id bigint, email text, nome text, origine text, token uuid) language sql security invoker as $$
  select id, email, nome, origine, token from contatti_liste
   where mail_da_inviare and disiscritto_il is null order by aggiornato_il, id limit p_limite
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

-- Ogni giorno (con richieste_pulizia): impronta IP solo 30 giorni; contatto (e suo registro dei consensi) cancellato
-- 24 mesi dopo l'ultima interazione: iscrizione, invio della mail o disiscrizione.
create or replace function contatti_pulizia() returns jsonb language plpgsql security invoker as $$
declare v int; w int;
begin
  update contatti_liste set ip_hash = null where ip_hash is not null and aggiornato_il < now() - interval '30 days';
  get diagnostics v = row_count;
  delete from contatti_liste
   where greatest(aggiornato_il, coalesce(mail_inviata_il, aggiornato_il), coalesce(disiscritto_il, aggiornato_il))
         < now() - interval '24 months';
  get diagnostics w = row_count;
  return jsonb_build_object('ip_azzerati', v, 'contatti_cancellati', w);
end $$;
revoke all on function contatti_pulizia() from public, anon, authenticated;
