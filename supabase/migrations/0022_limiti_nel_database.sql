-- Limiti contro gli abusi dentro il database (audit del 14/12/2026, punto A5; Daniele, 14/12).
--
-- Prima i limiti stavano quasi tutti nel PHP del sito. Le funzioni richiesta_crea, contatto_iscrivi e pagamento_crea
-- sono però raggiungibili anche chiamandole direttamente con la chiave pubblica del progetto: lì il limite per IP si
-- saltava passando un'impronta vuota, e una mail delle liste si poteva far ripartire ogni 10 minuti.
--
-- Cosa cambia:
--  1. chi chiama dal sito (ruolo anon) deve passare un'impronta IP ben formata: senza, la richiesta è rifiutata;
--  2. limiti per INDIRIZZO, che valgono qualunque impronta IP si dichiari: 10 richieste di scheda e 10 pagamenti
--     all'ora per email; stessa email + stesso annuncio entro 30 minuti = la richiesta che c'è già, non una seconda;
--  3. liste: UNA sola mail per casella di posta e per lista, per sempre (alias compresi: «+qualcosa», punti di Gmail);
--  4. tetti di sicurezza su tutto il sito, modificabili nella tabella sito_limiti senza una nuova migrazione:
--     300 contatti nuovi e 500 richieste di scheda nelle 24 ore;
--  5. firma del sito (FACOLTATIVA, spenta finché non la si attiva): il PHP manda un segreto nell'intestazione
--     «x-aoi-firma»; il database ne conserva solo l'impronta e, quando c'è, rifiuta le chiamate che non la portano.
--     È l'unica difesa completa contro le chiamate dirette. Attivazione e ritorno indietro: vedi in fondo.
--  6. la risposta di contatto_iscrivi non dice più se l'indirizzo era già iscritto.
--
-- Il servizio sul Mac mini e l'editor SQL (che non passano dal ruolo anon) non sono toccati da 1 e 5.

-- ───────────── limiti modificabili ─────────────
create table if not exists sito_limiti (
  chiave text primary key,
  valore int not null check (valore >= 0),
  nota   text
);
alter table sito_limiti enable row level security;   -- nessuna policy: non si legge dal sito
revoke all on sito_limiti from anon, authenticated;
insert into sito_limiti (chiave, valore, nota) values
  ('liste_nuovi_giorno', 300, 'contatti nuovi delle liste (libro, ebook) nelle 24 ore, su tutto il sito: oltre, le iscrizioni nuove sono rifiutate'),
  ('richieste_giorno', 500, 'richieste di scheda nelle 24 ore, su tutto il sito'),
  ('richieste_email_ora', 10, 'richieste di scheda all''ora per indirizzo email'),
  ('richieste_doppione_minuti', 30, 'stessa email e stesso annuncio entro questi minuti: vale la richiesta già fatta'),
  ('pagamenti_email_ora', 10, 'pagamenti avviati all''ora per indirizzo email')
on conflict (chiave) do nothing;

create or replace function sito_limite(p_chiave text, p_predefinito int) returns int
language sql stable security invoker set search_path = public, pg_temp as $$
  select coalesce((select valore from sito_limiti where chiave = p_chiave), p_predefinito)
$$;
revoke all on function sito_limite(text, int) from public, anon, authenticated;

-- ───────────── chi sta chiamando ─────────────
-- Vero se la chiamata arriva dall'API pubblica (PostgREST: ruolo anon o authenticated), cioè dal sito o da chiunque
-- usi la chiave pubblica. Falso per il servizio sul Mac mini e per l'editor SQL, che si collegano al database.
-- Due segnali, ne basta uno: il ruolo impostato da PostgREST per la richiesta e il ruolo scritto nel gettone.
create or replace function chiamata_dal_sito() returns boolean language sql stable as $$
  select coalesce(current_setting('role', true), '') in ('anon', 'authenticated')
      or coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') in ('anon', 'authenticated')
$$;

-- ───────────── firma del sito (facoltativa) ─────────────
create table if not exists sito_segreti (
  chiave    text primary key check (chiave in ('firma')),
  sha256    text not null check (sha256 ~ '^[0-9a-f]{64}$'),   -- impronta del segreto: il segreto vero sta solo su Aruba
  creato_il timestamptz not null default now()
);
alter table sito_segreti enable row level security;
revoke all on sito_segreti from anon, authenticated;

-- Vero se la firma non è attiva, o se la chiamata porta nell'intestazione «x-aoi-firma» il segreto giusto.
create or replace function sito_firma_valida() returns boolean
language sql stable security invoker set search_path = public, pg_temp as $$
  select not exists (select 1 from sito_segreti where chiave = 'firma')
      or exists (select 1 from sito_segreti
                  where chiave = 'firma'
                    and sha256 = encode(sha256(convert_to(coalesce(
                          nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-aoi-firma', ''), 'UTF8')), 'hex'))
$$;
revoke all on function sito_firma_valida() from public, anon, authenticated;

-- Controlli comuni alle funzioni di scrittura aperte al sito. Restituisce il codice dell'errore, o null se va bene.
create or replace function sito_controllo(p_ip_hash text) returns text
language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin
  if not chiamata_dal_sito() then
    return null;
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
revoke all on function chiamata_dal_sito() from public, anon, authenticated;

-- ───────────── la stessa casella di posta ─────────────
-- Come email_normalizzata() del servizio (pagamenti.py): minuscole; per Gmail senza punti e senza «+alias».
-- In più, per tutti i domini, senza «+alias»: mario+1@esempio.it e mario+2@esempio.it sono la stessa casella.
create or replace function email_base(p_email text) returns text language sql immutable as $$
  select case
           when e !~ '^[^@]+@[^@]+$' then e
           when split_part(e, '@', 2) in ('gmail.com', 'googlemail.com')
             then replace(split_part(split_part(e, '@', 1), '+', 1), '.', '') || '@gmail.com'
           else split_part(split_part(e, '@', 1), '+', 1) || '@' || split_part(e, '@', 2)
         end
    from (select lower(btrim(coalesce(p_email, ''))) as e) t
$$;
create index if not exists contatti_liste_casella on contatti_liste (origine, (email_base(email)));
create index if not exists richieste_annuncio_email_creata on richieste_annuncio (email, creata_il);

-- ───────────── contatto_iscrivi: una sola mail per casella, tetto giornaliero ─────────────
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
  v_blocco text;
  v_gia_inviata boolean;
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
  v_blocco := sito_controllo(p_ip_hash);
  if v_blocco is not null then
    return jsonb_build_object('ok', false, 'errore', v_blocco);
  end if;
  if p_ip_hash is not null and
     (select count(*) from contatti_liste where ip_hash = p_ip_hash and aggiornato_il > now() - interval '1 hour') >= 5 then
    return jsonb_build_object('ok', false, 'errore', 'troppe_richieste');
  end if;
  -- Una sola mail per casella di posta e per lista, per sempre: se a questo indirizzo (o a un suo alias: maiuscole,
  -- «+qualcosa», punti di Gmail) la mail della lista è già partita, l'iscrizione si registra ma non parte altro.
  v_gia_inviata := exists (select 1 from contatti_liste
                            where origine = p_origine and email_base(email) = email_base(v_email) and mail_inviata_il is not null);

  select * into v_riga from contatti_liste where email = v_email and origine = p_origine for update;
  if not found then
    -- tetto di sicurezza sui contatti nuovi di tutto il sito (vedi sito_limiti): ogni contatto nuovo è una mail che parte
    if (select count(*) from contatti_liste where iscritto_il > now() - interval '24 hours')
       >= sito_limite('liste_nuovi_giorno', 300) then
      return jsonb_build_object('ok', false, 'errore', 'limite_giornaliero');
    end if;
    insert into contatti_liste (email, nome, telefono, origine, consenso_il, consenso_consulenza, consenso_consulenza_il,
                                utm_primo, utm_ultimo, pagina, ip_hash, mail_da_inviare)
    values (v_email, v_nome, v_tel, p_origine, now(), v_consulenza, case when v_consulenza then now() end,
            v_utm, v_utm, v_pagina, p_ip_hash, not v_gia_inviata)
    returning * into v_riga;
    insert into contatti_consensi (contatto_id, casella, azione, pagina) values (v_riga.id, 'lista', 'dato', v_pagina);
    if v_consulenza then
      insert into contatti_consensi (contatto_id, casella, azione, pagina) values (v_riga.id, 'consulenza', 'dato', v_pagina);
    end if;
    return jsonb_build_object('ok', true);
  end if;
  -- già iscritto: si aggiorna la riga. La mail NON si rimanda: parte solo se non è mai partita (vedi sopra).
  -- La casella «consulenza» lasciata vuota NON revoca un consenso dato prima: si revoca con il link o scrivendo.
  update contatti_liste
     set nome = v_nome, telefono = coalesce(v_tel, telefono), consenso_il = now(), aggiornato_il = now(), iscrizioni = iscrizioni + 1, disiscritto_il = null,
         consenso_consulenza = consenso_consulenza or v_consulenza,
         consenso_consulenza_il = case when v_consulenza then now() else consenso_consulenza_il end,
         utm_ultimo = case when v_utm = '{}'::jsonb then utm_ultimo else v_utm end,
         pagina = coalesce(v_pagina, pagina), ip_hash = coalesce(p_ip_hash, ip_hash),
         mail_da_inviare = (mail_da_inviare or mail_inviata_il is null) and not v_gia_inviata
   where id = v_riga.id;
  insert into contatti_consensi (contatto_id, casella, azione, pagina) values (v_riga.id, 'lista', 'dato', v_pagina);
  if v_consulenza then
    insert into contatti_consensi (contatto_id, casella, azione, pagina) values (v_riga.id, 'consulenza', 'dato', v_pagina);
  end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function contatto_iscrivi(text, text, text, boolean, jsonb, text, text, boolean, text) from public;
grant execute on function contatto_iscrivi(text, text, text, boolean, jsonb, text, text, boolean, text) to anon;

-- ───────────── richiesta_crea: doppioni, limite per email, tetto giornaliero ─────────────
create or replace function richiesta_crea(p_link text, p_email text, p_consenso_contatto boolean default false,
                                          p_ip_hash text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_link text := btrim(coalesce(p_link, ''));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_id bigint;
  v_codice text;
  v_pos int;
  v_stato text;
  v_blocco text;
begin
  if length(v_link) > 500 or v_link !~* '^https://(www\.)?(idealista\.it|immobiliare\.it)/[^\s]+$' then
    return jsonb_build_object('ok', false, 'errore', 'link_non_valido');
  end if;
  if length(v_email) > 200 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('ok', false, 'errore', 'email_non_valida');
  end if;
  v_blocco := sito_controllo(p_ip_hash);
  if v_blocco is not null then
    return jsonb_build_object('ok', false, 'errore', v_blocco);
  end if;
  -- stessa email e stesso annuncio chiesti da poco (doppio invio del modulo): si risponde con la richiesta che c'è già,
  -- senza crearne un'altra e senza scalare un'altra scheda. Se la prima è fallita, si può riprovare.
  select codice, stato into v_codice, v_stato from richieste_annuncio
   where email = v_email and link = v_link and stato not in ('errore', 'non_trovata')
     and creata_il > now() - make_interval(mins => sito_limite('richieste_doppione_minuti', 30))
   order by creata_il desc limit 1;
  if found then
    if v_stato = 'attesa_pagamento' then
      return jsonb_build_object('ok', true, 'codice', v_codice, 'serve_pagamento', true, 'doppione', true);
    end if;
    return jsonb_build_object('ok', true, 'codice', v_codice, 'doppione', true, 'saldo', saldo_schede(v_email));
  end if;
  if p_ip_hash is not null and
     (select count(*) from richieste_annuncio where ip_hash = p_ip_hash and creata_il > now() - interval '1 hour') >= 5 then
    return jsonb_build_object('ok', false, 'errore', 'troppe_richieste');
  end if;
  -- limite per indirizzo: vale chiunque chiami e qualunque impronta IP dichiari
  if (select count(*) from richieste_annuncio where email = v_email and creata_il > now() - interval '1 hour')
     >= sito_limite('richieste_email_ora', 10) then
    return jsonb_build_object('ok', false, 'errore', 'troppe_richieste');
  end if;
  -- tetto di sicurezza su tutto il sito (vedi sito_limiti)
  if (select count(*) from richieste_annuncio where creata_il > now() - interval '24 hours')
     >= sito_limite('richieste_giorno', 500) then
    return jsonb_build_object('ok', false, 'errore', 'limite_giornaliero');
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

-- ───────────── pagamento_crea: stessi controlli e limite per email ─────────────
create or replace function pagamento_crea(p_email text, p_prodotto text, p_fatturazione jsonb, p_consenso_recesso boolean,
                                          p_richiesta_codice text default null, p_ip_hash text default null,
                                          p_codice_promo text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_promo text := nullif(upper(btrim(coalesce(p_codice_promo, ''))), '');
  l listino;
  v_err text;
  v_codice text;
  v_blocco text;
begin
  if length(v_email) > 200 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('ok', false, 'errore', 'email_non_valida');
  end if;
  v_blocco := sito_controllo(p_ip_hash);
  if v_blocco is not null then
    return jsonb_build_object('ok', false, 'errore', v_blocco);
  end if;
  select * into l from listino where prodotto = p_prodotto and attivo and prodotto <> '_gratuite';
  if not found then
    return jsonb_build_object('ok', false, 'errore', 'prodotto_non_valido');
  end if;
  if v_promo is not null then
    if not exists (select 1 from omaggi where codice = v_promo and attivo and scade_il > now()) then
      return jsonb_build_object('ok', false, 'errore', 'codice_non_valido');
    end if;
    if l.ricorrente then
      return jsonb_build_object('ok', false, 'errore', 'codice_solo_pacchetti');
    end if;
  end if;
  if not coalesce(p_consenso_recesso, false) then
    return jsonb_build_object('ok', false, 'errore', 'consenso_recesso_mancante');
  end if;
  if v_promo is null then
    v_err := fatturazione_errore(p_fatturazione);
    if v_err is not null then
      return jsonb_build_object('ok', false, 'errore', v_err);
    end if;
  end if;
  if p_richiesta_codice is not null and not exists (select 1 from richieste_annuncio
       where codice = p_richiesta_codice and email = v_email) then
    return jsonb_build_object('ok', false, 'errore', 'richiesta_non_trovata');
  end if;
  if p_ip_hash is not null and
     (select count(*) from pagamenti where ip_hash = p_ip_hash and creato_il > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('ok', false, 'errore', 'troppe_richieste');
  end if;
  -- limite per indirizzo: vale chiunque chiami e qualunque impronta IP dichiari
  if (select count(*) from pagamenti where email = v_email and creato_il > now() - interval '1 hour')
     >= sito_limite('pagamenti_email_ora', 10) then
    return jsonb_build_object('ok', false, 'errore', 'troppe_richieste');
  end if;
  -- omaggio: importo 0 e nessun dato di fatturazione salvato
  insert into pagamenti (email, prodotto, importo_cent, richiesta_codice, fatturazione, consenso_recesso_il, ip_hash, codice_promo)
  values (v_email, l.prodotto, case when v_promo is null then l.prezzo_cent else 0 end, p_richiesta_codice,
          case when v_promo is null then p_fatturazione else '{}'::jsonb end, now(), p_ip_hash, v_promo)
  returning codice into v_codice;
  return jsonb_build_object('ok', true, 'codice', v_codice);
end $$;
revoke all on function pagamento_crea(text, text, jsonb, boolean, text, text, text) from public;
grant execute on function pagamento_crea(text, text, jsonb, boolean, text, text, text) to anon;

-- ───────────── firma del sito: come si attiva e come si spegne ─────────────
-- Spenta finché la tabella sito_segreti è vuota: tutto funziona come prima, con i limiti qui sopra.
-- Per attivarla (dopo che il PHP di questa versione è sul sito):
--   1. scegliere un segreto lungo e a caso (es. `openssl rand -hex 32`) e scriverlo in impostazioni-coda.php su Aruba,
--      alla voce 'firma_db';
--   2. nell'editor SQL di Supabase, sostituendo SEGRETO con lo stesso valore:
--        insert into sito_segreti (chiave, sha256)
--        values ('firma', encode(sha256(convert_to('SEGRETO', 'UTF8')), 'hex'))
--        on conflict (chiave) do update set sha256 = excluded.sha256, creato_il = now();
--   3. provare subito un modulo del sito. Se risponde «non autorizzato», spegnere:  delete from sito_segreti;
