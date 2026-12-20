-- Codici omaggio: tetto totale e un solo uso per indirizzo, controllati nel database (Daniele, 17/12/2026).
--
-- Prima: il database controllava solo che il codice esistesse e non fosse scaduto; l'uso unico per indirizzo lo
-- controllava il servizio quando attivava le schede, e un tetto totale non c'era.
-- Ora, dentro pagamento_crea (l'unica porta da cui il sito crea un ordine):
--   · tetto totale: riga «omaggi_tetto» di sito_limiti (30). Raggiunto il tetto il codice risulta NON VALIDO, con la
--     stessa risposta di un codice sbagliato o scaduto, sia quando il modulo chiede se vale (omaggio_info) sia all'invio;
--   · un solo uso per indirizzo (omaggi.per_email, oggi 1), con gli alias riportati alla casella vera (email_base).
-- Il servizio continua a ricontrollare codice, scadenza e uso per indirizzo quando attiva le schede: non cambia.
-- Il codice, la sua scadenza e il numero di schede non cambiano.
--
-- Per cambiare il tetto (editor SQL di Supabase):
--   update sito_limiti set valore = 50 where chiave = 'omaggi_tetto';
-- Per vedere quanti omaggi sono stati dati:
--   select omaggio_usi('IL-CODICE');
--
-- Per tornare indietro: rilanciare omaggio_info dalla migrazione 0021 e pagamento_crea dalla 0022.
-- La riga di sito_limiti e la funzione omaggio_usi possono restare: senza le due funzioni nuove non le usa nessuno.

insert into sito_limiti (chiave, valore, nota) values
  ('omaggi_tetto', 30, 'omaggi in tutto per ogni codice omaggio: raggiunto il tetto il codice risulta non valido (messaggio neutro)')
on conflict (chiave) do nothing;

-- Quante volte un codice è stato usato: omaggi concessi (ordine «pagato» con schede attivate) più gli ordini appena
-- inviati che il servizio non ha ancora lavorato («nuovo»). Gli ordini rifiutati o in errore non contano.
-- Con p_email: solo quelli di quell'indirizzo, alias compresi (a.b+x@gmail.com = ab@gmail.com).
-- Non è concessa al sito: direbbe se un indirizzo ha già usato un codice.
create or replace function omaggio_usi(p_codice text, p_email text default null) returns int
language sql stable security definer set search_path = public, pg_temp as $$
  select count(*)::int
    from pagamenti p
   where ((p.omaggio = p_codice and p.stato = 'pagato'
           and exists (select 1 from crediti c where c.pagamento_id = p.id and c.schede > 0))
       or (p.codice_promo = p_codice and p.stato = 'nuovo'))
     and (p_email is null or email_base(p.email) = email_base(p_email))
$$;
revoke all on function omaggio_usi(text, text) from public, anon, authenticated;

-- Il sito chiede se un codice vale: solo validità, schede e scadenza (nessun dato di clienti, nessun conteggio).
create or replace function omaggio_info(p_codice text) returns jsonb language sql stable security definer
set search_path = public, pg_temp as $$
  select coalesce((select jsonb_build_object('ok', true, 'valido', true, 'codice', codice, 'schede', schede, 'scade_il', scade_il)
                     from omaggi
                    where codice = upper(btrim(coalesce(p_codice, ''))) and attivo and scade_il > now()
                      and omaggio_usi(codice) < sito_limite('omaggi_tetto', 30)),
                  jsonb_build_object('ok', true, 'valido', false))
$$;
revoke all on function omaggio_info(text) from public;
grant execute on function omaggio_info(text) to anon;

-- Come nella migrazione 0022, più tetto e uso unico per indirizzo del codice omaggio.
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
  v_per_email int;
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
    -- la riga del codice resta bloccata fino alla fine della chiamata: due richieste arrivate insieme passano una alla
    -- volta, quindi il tetto e il limite per indirizzo non si superano nemmeno di uno
    select per_email into v_per_email from omaggi where codice = v_promo and attivo and scade_il > now() for update;
    if not found then
      return jsonb_build_object('ok', false, 'errore', 'codice_non_valido');
    end if;
    if l.ricorrente then
      return jsonb_build_object('ok', false, 'errore', 'codice_solo_pacchetti');
    end if;
    -- tetto raggiunto: stessa risposta di un codice sbagliato o scaduto (non si dice quanti omaggi sono stati dati)
    if omaggio_usi(v_promo) >= sito_limite('omaggi_tetto', 30) then
      return jsonb_build_object('ok', false, 'errore', 'codice_non_valido');
    end if;
    if omaggio_usi(v_promo, v_email) >= v_per_email then
      return jsonb_build_object('ok', false, 'errore', 'codice_gia_usato');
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
