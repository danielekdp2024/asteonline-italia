-- Codice omaggio scritto nel modulo di acquisto del sito (Daniele, 11/12/2026). Stripe rifiuta i Checkout a 0 € in
-- modalità pagamento («total amount due cannot be zero in payment mode»), quindi CLUB2026 non passa più da Stripe:
-- il sito salva il codice nel pagamento, il servizio lo controlla (codice valido, solo pacchetti, una volta per email,
-- entro il 31/12) e attiva le schede omaggio senza Checkout né fattura. Se il codice non vale, il pagamento va in
-- «errore» con il motivo, che pagamento_stato rende alla pagina; il cliente può riprovare senza codice.
alter table pagamenti add column if not exists codice_promo text;

drop function if exists pagamento_crea(text, text, jsonb, boolean, text, text);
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
begin
  if length(v_email) > 200 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('ok', false, 'errore', 'email_non_valida');
  end if;
  select * into l from listino where prodotto = p_prodotto and attivo and prodotto <> '_gratuite';
  if not found then
    return jsonb_build_object('ok', false, 'errore', 'prodotto_non_valido');
  end if;
  if v_promo is not null and (v_promo !~ '^[A-Z0-9]{3,30}$' or l.ricorrente) then
    return jsonb_build_object('ok', false, 'errore', 'codice_non_valido');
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
  insert into pagamenti (email, prodotto, importo_cent, richiesta_codice, fatturazione, consenso_recesso_il, ip_hash, codice_promo)
  values (v_email, l.prodotto, l.prezzo_cent, p_richiesta_codice, p_fatturazione, now(), p_ip_hash, v_promo)
  returning codice into v_codice;
  return jsonb_build_object('ok', true, 'codice', v_codice);
end $$;
revoke all on function pagamento_crea(text, text, jsonb, boolean, text, text, text) from public;
grant execute on function pagamento_crea(text, text, jsonb, boolean, text, text, text) to anon;

-- pagamento_stato: in più il motivo, solo per i codici omaggio rifiutati (nessun altro dettaglio d'errore al sito)
create or replace function pagamento_stato(p_codice text) returns jsonb language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  p pagamenti;
  v_battito timestamptz;
  v_omaggio jsonb;
begin
  select * into p from pagamenti where codice = p_codice;
  if not found then
    return jsonb_build_object('ok', false, 'errore', 'non_trovato');
  end if;
  select max(battito) into v_battito from servizio_stato;
  if p.stato = 'pagato' and p.omaggio is not null then
    select jsonb_build_object('codice', p.omaggio, 'schede', coalesce(sum(c.schede), 0), 'scade_il', max(c.scade_il))
      into v_omaggio from crediti c where c.pagamento_id = p.id and c.origine = 'omaggio';
  end if;
  return jsonb_build_object('ok', true, 'stato', p.stato,
    'url_checkout', case when p.stato = 'in_checkout' then p.url_checkout end,
    'saldo', case when p.stato = 'pagato' then saldo_schede(p.email) end,
    'omaggio', v_omaggio,
    'motivo', case when p.stato = 'errore' and p.errore in ('codice_non_valido', 'codice_gia_usato') then p.errore end,
    'servizio_attivo', coalesce(v_battito > now() - interval '5 minutes', false));
end $$;
revoke all on function pagamento_stato(text) from public;
grant execute on function pagamento_stato(text) to anon;
