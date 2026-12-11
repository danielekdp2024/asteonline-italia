-- Codici omaggio controllati dal sito prima dell'invio (Daniele, 11/12/2026):
-- · CLUB2026 dà al massimo 3 schede a persona, qualunque pacchetto sia scelto (non vale sull'abbonamento);
-- · con un codice valido il totale è 0 €: il modulo chiede solo email e la casella sull'inizio del servizio,
--   niente dati di fatturazione (nessuna fattura per l'omaggio).
-- Le regole le pubblica il servizio dal suo prezzi.json (pubblica_omaggi); il servizio ricontrolla codice, scadenza e
-- uso per email (alias Gmail normalizzati) quando attiva le schede.
create table if not exists omaggi (
  codice    text primary key,
  schede    int not null check (schede > 0),
  scade_il  timestamptz not null,
  per_email int not null default 1,
  attivo    boolean not null default true
);
alter table omaggi enable row level security;
insert into omaggi (codice, schede, scade_il, per_email)
values ('CLUB2026', 3, '2026-12-31T23:59:00+01:00', 1) on conflict (codice) do nothing;

-- Il sito chiede se un codice vale: solo validità, schede e scadenza (nessun dato di clienti).
create or replace function omaggio_info(p_codice text) returns jsonb language sql stable security definer
set search_path = public, pg_temp as $$
  select coalesce((select jsonb_build_object('ok', true, 'valido', true, 'codice', codice, 'schede', schede, 'scade_il', scade_il)
                     from omaggi where codice = upper(btrim(coalesce(p_codice, ''))) and attivo and scade_il > now()),
                  jsonb_build_object('ok', true, 'valido', false))
$$;
revoke all on function omaggio_info(text) from public;
grant execute on function omaggio_info(text) to anon;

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
  -- omaggio: importo 0 e nessun dato di fatturazione salvato
  insert into pagamenti (email, prodotto, importo_cent, richiesta_codice, fatturazione, consenso_recesso_il, ip_hash, codice_promo)
  values (v_email, l.prodotto, case when v_promo is null then l.prezzo_cent else 0 end, p_richiesta_codice,
          case when v_promo is null then p_fatturazione else '{}'::jsonb end, now(), p_ip_hash, v_promo)
  returning codice into v_codice;
  return jsonb_build_object('ok', true, 'codice', v_codice);
end $$;
revoke all on function pagamento_crea(text, text, jsonb, boolean, text, text, text) from public;
grant execute on function pagamento_crea(text, text, jsonb, boolean, text, text, text) to anon;
