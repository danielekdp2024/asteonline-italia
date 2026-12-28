-- Rintraccio gratuito in «Ho visto un annuncio» (Daniele, 22/12/2026).
--
-- Fin qui, finite le 2 Schede Analisi gratuite e senza crediti, la richiesta nata dal link di un annuncio restava in
-- `attesa_pagamento`: il pagamento era chiesto PRIMA di cercare l'asta. Ora l'asta si cerca comunque:
--   · prime 2 richieste, o crediti disponibili: come prima, la richiesta prenota una scheda e diventa una Scheda Analisi;
--   · gratuite finite e nessun credito: la richiesta va in coda con `solo_rintraccio`, senza prenotare niente. Il servizio
--     legge l'annuncio e cerca l'asta; se la trova manda una mail con le informazioni principali (quelle della pagina
--     gratuita) e i link a Scheda Analisi e consulenza. Niente PDF, niente lettura della perizia, nessun credito scalato;
--   · asta non trovata: lo stesso messaggio unico di sempre, senza richiesta di pagamento.
-- I limiti per visitatore e per email, il tetto giornaliero e la coda piena restano quelli della 0022, invariati.
-- Le richieste dalla pagina di un'asta (richiesta_crea_asta, 0029) NON cambiano: lì l'asta è già nota e, finite le
-- gratuite, resta il pagamento.
-- Le richieste già ferme in `attesa_pagamento` restano come sono e ripartono con il pagamento (richieste_sblocca).
--
--   solo_rintraccio   colonna nuova di richieste_annuncio: true = solo ricerca dell'asta e mail, nessuna Scheda Analisi.
--                     Una richiesta così non ha mai un credito (credito_id vuoto) e chiude in `pronta` quando la mail è
--                     partita, oppure in `non_trovata` / `errore` come le altre.
--   richiesta_stato   aggiunge il campo `rintraccio`, così la pagina non scrive «Scheda Analisi inviata».
--
-- ORDINE: va applicata DOPO l'aggiornamento del servizio (asteonline-abbinamento, ramo rintraccio-gratuito). Un servizio
-- vecchio tratterebbe una richiesta `solo_rintraccio` come una Scheda Analisi completa, gratis.
alter table richieste_annuncio add column if not exists solo_rintraccio boolean not null default false;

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
  v_rintraccio boolean;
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
  select codice, stato, solo_rintraccio into v_codice, v_stato, v_rintraccio from richieste_annuncio
   where email = v_email and link = v_link and stato not in ('errore', 'non_trovata')
     and creata_il > now() - make_interval(mins => sito_limite('richieste_doppione_minuti', 30))
   order by creata_il desc limit 1;
  if found then
    if v_stato = 'attesa_pagamento' then
      return jsonb_build_object('ok', true, 'codice', v_codice, 'serve_pagamento', true, 'doppione', true);
    end if;
    if v_rintraccio then
      return jsonb_build_object('ok', true, 'codice', v_codice, 'doppione', true, 'rintraccio', true, 'saldo', saldo_schede(v_email));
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
  -- Schede gratuite finite e nessun credito: niente attesa del pagamento. La richiesta va in coda come «solo rintraccio»,
  -- senza prenotare niente (credito_id resta vuoto): il servizio cerca l'asta e, se la trova, scrive al cliente.
  v_rintraccio := not credito_prenota(v_id);
  update richieste_annuncio set stato = 'in_coda', solo_rintraccio = v_rintraccio where id = v_id;
  select count(*)::int into v_pos from richieste_annuncio
   where stato in ('in_coda', 'in_lettura', 'in_ricerca_perizia')
     and creata_il <= (select creata_il from richieste_annuncio where id = v_id);
  if v_rintraccio then
    return jsonb_build_object('ok', true, 'codice', v_codice, 'posizione', v_pos, 'rintraccio', true, 'saldo', 0);
  end if;
  return jsonb_build_object('ok', true, 'codice', v_codice, 'posizione', v_pos, 'saldo', saldo_schede(v_email));
end $$;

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
    'rintraccio', r.solo_rintraccio,
    'attesa_tecnica', coalesce((r.esito ->> 'attesa_tecnica')::boolean, false)
                      and r.stato in ('in_coda', 'in_lettura', 'in_ricerca_perizia'),
    'minuti', floor(extract(epoch from now() - r.creata_il) / 60)::int,
    'schede_gratuite', v_gratuite,
    'schede_pagate', v_pagate,
    'servizio_attivo', coalesce(v_battito > now() - interval '5 minutes', false),
    'aggiornata_il', r.aggiornata_il
  );
end $$;
