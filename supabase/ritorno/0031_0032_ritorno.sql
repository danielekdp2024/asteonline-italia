-- RITORNO INDIETRO dalle migrazioni 0031 (rintraccio gratuito) e 0032 (Scheda non scalata senza perizia).
--
-- NON è una migrazione: sta fuori da supabase/migrations e `npm run db:migra` non la applica. Si lancia a mano, solo con
-- l'ok di Daniele, con `npm run db:ritorno-0031-0032` (scripts/ritorno-0031-0032.ts), che la esegue in una transazione:
-- o tutto o niente.
--
-- Che cosa fa:
--   1. rimette le tre funzioni com'erano prima, copiate parola per parola dalle migrazioni che le avevano definite:
--        richiesta_crea        da 0022_limiti_nel_database.sql   (finite le gratuite e senza crediti: attesa_pagamento)
--        richiesta_crea_asta   da 0029_richiesta_da_asta_pvp.sql
--        richiesta_stato       da 0017_stato_richiesta_percorso_cliente.sql (senza i campi «rintraccio» e «senza_scheda»)
--   2. toglie 0031 e 0032 dall'elenco delle migrazioni applicate, così `npm run db:migra` le può riapplicare.
--
-- Che cosa NON fa:
--   · non toglie la colonna richieste_annuncio.solo_rintraccio: resta, con il suo valore predefinito (false), e non dà
--     fastidio al sito di prima. Toglierla cancellerebbe un dato e romperebbe il servizio aggiornato, che la legge;
--   · non tocca le richieste già create: un rintraccio già in coda viene comunque lavorato dal servizio aggiornato.
--
-- Questo file si genera dalle migrazioni: la prova test/ritorno-0031-0032.test.ts fallisce se non coincide.

-- richiesta_crea: com'era in 0022_limiti_nel_database.sql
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

-- richiesta_crea_asta: com'era in 0029_richiesta_da_asta_pvp.sql
create or replace function richiesta_crea_asta(p_id_pvp bigint, p_email text, p_consenso_contatto boolean default false,
                                               p_ip_hash text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_link text;
  v_id bigint;
  v_codice text;
  v_pos int;
  v_stato text;
  v_blocco text;
  v_prec bigint;
  v_ripete bigint;
begin
  if p_id_pvp is null or p_id_pvp < 1 or p_id_pvp > 999999999 then
    return jsonb_build_object('ok', false, 'errore', 'asta_non_valida');
  end if;
  if length(v_email) > 200 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('ok', false, 'errore', 'email_non_valida');
  end if;
  v_blocco := sito_controllo(p_ip_hash);
  if v_blocco is not null then
    return jsonb_build_object('ok', false, 'errore', v_blocco);
  end if;
  -- solo aste che il sito pubblica: ancora in vendita e con la data dell'asta non passata (come l'esportazione del sito).
  -- Così non si scala una scheda per un'asta chiusa, sospesa o che non esiste.
  if not exists (select 1 from aste a
                  where a.id_annuncio = p_id_pvp and a.stato = 'in_corso' and a.stato_annuncio_pvp is distinct from 'C'
                    and a.data_ora_vendita >= (now() at time zone 'Europe/Rome')) then
    return jsonb_build_object('ok', false, 'errore', 'asta_non_disponibile');
  end if;
  -- stessa email e stessa asta negli ultimi 30 giorni: prima le richieste ancora aperte, poi l'ultima consegnata.
  -- Le richieste chiuse senza Scheda (errore, non trovata) non contano: lì il credito è già tornato nel saldo.
  select id, codice, stato into v_prec, v_codice, v_stato from richieste_annuncio
   where email = v_email and id_pvp = p_id_pvp and stato not in ('errore', 'non_trovata')
     and creata_il > now() - make_interval(days => sito_limite('scheda_ripetuta_giorni', 30))
   order by (stato = 'pronta'), creata_il desc limit 1;
  if found then
    if v_stato = 'attesa_pagamento' then
      return jsonb_build_object('ok', true, 'codice', v_codice, 'serve_pagamento', true, 'doppione', true);
    end if;
    -- ancora in lavorazione, oppure già rimandata troppe volte oggi: si risponde con la richiesta che c'è già
    if v_stato <> 'pronta'
       or (select count(*) from richieste_annuncio where email = v_email and id_pvp = p_id_pvp and ripete is not null
              and creata_il > now() - interval '24 hours') >= sito_limite('scheda_ripetuta_giorno', 3) then
      return jsonb_build_object('ok', true, 'codice', v_codice, 'doppione', true, 'saldo', saldo_schede(v_email));
    end if;
    v_ripete := v_prec;   -- Scheda Analisi già consegnata: la richiesta nuova la ripete, gratis
  end if;
  -- stessi limiti di richiesta_crea (0022): contano insieme le richieste da annuncio e quelle da asta
  if p_ip_hash is not null and
     (select count(*) from richieste_annuncio where ip_hash = p_ip_hash and creata_il > now() - interval '1 hour') >= 5 then
    return jsonb_build_object('ok', false, 'errore', 'troppe_richieste');
  end if;
  if (select count(*) from richieste_annuncio where email = v_email and creata_il > now() - interval '1 hour')
     >= sito_limite('richieste_email_ora', 10) then
    return jsonb_build_object('ok', false, 'errore', 'troppe_richieste');
  end if;
  if (select count(*) from richieste_annuncio where creata_il > now() - interval '24 hours')
     >= sito_limite('richieste_giorno', 500) then
    return jsonb_build_object('ok', false, 'errore', 'limite_giornaliero');
  end if;
  if (select count(*) from richieste_annuncio where stato in ('in_coda', 'in_lettura', 'in_ricerca_perizia')) >= 200 then
    return jsonb_build_object('ok', false, 'errore', 'coda_piena');
  end if;
  v_link := 'https://pvp.giustizia.it/pvp/it/detail_annuncio.page?idAnnuncio=' || p_id_pvp;
  insert into richieste_annuncio (link, id_pvp, email, consenso_il, contatto_consenso_il, ip_hash, stato, ripete)
  values (v_link, p_id_pvp, v_email, now(), case when coalesce(p_consenso_contatto, false) then now() end, p_ip_hash, 'attesa_pagamento', v_ripete)
  returning id, codice into v_id, v_codice;
  -- una richiesta che ripete una Scheda già consegnata non prenota niente: va in coda senza toccare il saldo
  if v_ripete is null and not credito_prenota(v_id) then
    return jsonb_build_object('ok', true, 'codice', v_codice, 'serve_pagamento', true);
  end if;
  update richieste_annuncio set stato = 'in_coda' where id = v_id;
  select count(*)::int into v_pos from richieste_annuncio
   where stato in ('in_coda', 'in_lettura', 'in_ricerca_perizia')
     and creata_il <= (select creata_il from richieste_annuncio where id = v_id);
  if v_ripete is not null then
    return jsonb_build_object('ok', true, 'codice', v_codice, 'posizione', v_pos, 'saldo', saldo_schede(v_email), 'ripetuta', true);
  end if;
  return jsonb_build_object('ok', true, 'codice', v_codice, 'posizione', v_pos, 'saldo', saldo_schede(v_email));
end $$;

-- richiesta_stato: com'era in 0017_stato_richiesta_percorso_cliente.sql
create or replace function richiesta_stato(p_codice text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r richieste_annuncio;
  v_pos int;
  v_battito timestamptz;
  v_gratuite int;
  v_pagate int;
begin
  select * into r from richieste_annuncio where codice = p_codice;
  if not found then
    return jsonb_build_object('ok', false, 'errore', 'non_trovata');
  end if;
  select count(*)::int into v_pos from richieste_annuncio
   where stato in ('in_coda', 'in_lettura', 'in_ricerca_perizia') and creata_il <= r.creata_il;
  select max(battito) into v_battito from servizio_stato;
  if r.stato = 'pronta' then
    select coalesce(sum(schede - usate) filter (where origine = 'gratuite'), 0)::int,
           coalesce(sum(schede - usate) filter (where origine <> 'gratuite'), 0)::int
      into v_gratuite, v_pagate
      from crediti
     where email = r.email and valido_dal <= now() and (scade_il is null or scade_il > now());
  end if;
  return jsonb_build_object(
    'ok', true,
    'stato', r.stato,
    'posizione', case when r.stato in ('in_coda', 'in_lettura', 'in_ricerca_perizia') then v_pos end,
    'asta_trovata', case when r.stato in ('in_ricerca_perizia', 'pronta') then true
                         when r.stato = 'non_trovata' then false end,
    'email', case when r.stato = 'pronta' then email_mascherata(r.email) end,
    'email_inviata', case when r.stato = 'pronta' then coalesce(r.esito -> 'email' ? 'inviata_il', false) end,
    'attesa_tecnica', coalesce((r.esito ->> 'attesa_tecnica')::boolean, false)
                      and r.stato in ('in_coda', 'in_lettura', 'in_ricerca_perizia'),
    'minuti', floor(extract(epoch from now() - r.creata_il) / 60)::int,
    'schede_gratuite', v_gratuite,
    'schede_pagate', v_pagate,
    'servizio_attivo', coalesce(v_battito > now() - interval '5 minutes', false),
    'aggiornata_il', r.aggiornata_il
  );
end $$;

delete from schema_migrazioni where nome in ('0031_rintraccio_gratuito.sql', '0032_senza_scheda_non_scalata.sql');
