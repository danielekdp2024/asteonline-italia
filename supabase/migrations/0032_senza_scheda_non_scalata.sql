-- Scheda Analisi non scalata quando la perizia non c'è (Daniele, 22/12/2026, verifica G).
--
-- Fin qui, con la perizia non pubblicata, presente solo su un altro portale e non scaricabile, o con il lotto non
-- identificato, il cliente riceveva comunque una Scheda con i soli dati del Portale e la scheda veniva scalata.
-- Ora il servizio (asteonline-abbinamento) in questi casi restituisce la scheda al saldo (credito_rilascia, 0016) e manda
-- una mail con le informazioni gratuite dell'asta e i pulsanti Scheda Analisi e consulenza. La richiesta chiude in
-- `pronta` con `esito.senza_scheda = true`. Errore tecnico e asta non trovata restano come sono.
--
-- Qui cambiano due cose, tutte e due senza effetto finché il servizio non scrive `senza_scheda`:
--   richiesta_stato       aggiunge `senza_scheda`, così la pagina non scrive «Scheda Analisi inviata»;
--   richiesta_crea_asta   una richiesta chiusa senza Scheda non conta come «Scheda già consegnata»: chiederla di nuovo
--                         entro 30 giorni non è una ripetizione gratuita, è una richiesta normale (prenota una scheda).
--                         Senza questa riga, una Scheda rifatta dopo la pubblicazione della perizia uscirebbe gratis.
-- Si può applicare prima o dopo l'aggiornamento del servizio; va applicata dopo la 0031.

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
     -- chiusa senza Scheda (perizia non pubblicata, lotto non identificato): la scheda è tornata nel saldo, non c'è
     -- niente da ripetere gratis. Una nuova richiesta è una richiesta normale.
     and not coalesce(esito -> 'senza_scheda' = 'true'::jsonb, false)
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
    'senza_scheda', r.stato = 'pronta' and coalesce(r.esito -> 'senza_scheda' = 'true'::jsonb, false),
    'attesa_tecnica', coalesce((r.esito ->> 'attesa_tecnica')::boolean, false)
                      and r.stato in ('in_coda', 'in_lettura', 'in_ricerca_perizia'),
    'minuti', floor(extract(epoch from now() - r.creata_il) / 60)::int,
    'schede_gratuite', v_gratuite,
    'schede_pagate', v_pagate,
    'servizio_attivo', coalesce(v_battito > now() - interval '5 minutes', false),
    'aggiornata_il', r.aggiornata_il
  );
end $$;
