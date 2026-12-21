-- Richiesta della Scheda Analisi a partire dal numero dell'asta sul PVP (Daniele, 21/12/2026).
--
-- Fin qui una richiesta nasceva solo dal link di un annuncio (richiesta_crea). Il pulsante «Ricevi la Scheda Analisi» della
-- pagina di un'asta conosce già l'asta: manda il suo numero PVP e l'email. Stessa coda, stesse regole e stessi crediti
-- (le prime gratuite per email, poi il pagamento): cambia solo da dove si parte.
--
--   id_pvp   colonna nuova di richieste_annuncio: il numero dell'asta, solo per le richieste nate da qui. Il servizio,
--            quando la trova, salta la lettura dell'annuncio e l'abbinamento.
--   link     resta obbligatorio: per queste richieste è l'indirizzo della pagina dell'asta sul PVP (niente cambia per
--            chi legge la colonna).
--   ripete   colonna nuova: la richiesta già consegnata che questa ripete (stessa email, stessa asta, entro 30 giorni).
--            Una richiesta con `ripete` è gratuita: non prenota crediti, né acquistati né gratuiti.
--
-- Stessa asta chiesta di nuovo dalla stessa email entro 30 giorni (Daniele, 21/12/2026):
--   · la prima richiesta è ancora aperta (in attesa del pagamento o in lavorazione): non se ne crea una seconda;
--   · la Scheda Analisi è già stata consegnata: si rimanda gratis. Il servizio rimanda quella già fatta oppure, se nel
--     frattempo i dati della vendita sono cambiati, la rifà: sempre gratis.
--   Al massimo 3 rinvii in 24 ore per la stessa email e la stessa asta (limite `scheda_ripetuta_giorno`): oltre, si
--   risponde con la richiesta già consegnata e non parte un'altra mail. I 30 giorni sono il limite `scheda_ripetuta_giorni`.
--
-- ORDINE: il pulsante sul sito va acceso solo dopo l'aggiornamento del servizio (asteonline-abbinamento), che deve saper
-- lavorare le richieste con id_pvp. Applicare questa migrazione prima non cambia niente: nessuno chiama la funzione nuova.
alter table richieste_annuncio add column if not exists id_pvp bigint;
-- on delete set null: la pulizia dei 12 mesi (0014) cancella le richieste vecchie senza inciampare in quelle che le ripetono
alter table richieste_annuncio add column if not exists ripete bigint references richieste_annuncio (id) on delete set null;
create index if not exists richieste_id_pvp_idx on richieste_annuncio (id_pvp, email) where id_pvp is not null;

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

revoke all on function richiesta_crea_asta(bigint, text, boolean, text) from public;
grant execute on function richiesta_crea_asta(bigint, text, boolean, text) to anon;
