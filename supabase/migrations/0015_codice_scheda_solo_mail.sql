-- Consegna della scheda SOLO via mail (decisione di Daniele, 6/12/2026).
--
-- Prima: il codice restituito da richiesta_crea al browser apriva anche la scheda (/scheda/?c=<codice>) e richiesta_stato
-- restituiva l'esito completo, compresa la pagina della scheda. Bastava quindi un indirizzo email finto per avere la scheda.
--
-- Ora le chiavi sono due:
--   codice         → torna al browser; con richiesta_stato mostra solo lo stato, la posizione, se l'asta è stata trovata
--                    e l'email mascherata (es. da***@gmail.com). Mai la scheda, mai il suo link.
--   codice_scheda  → non esce mai da una funzione chiamabile da anon, tranne scheda_leggi che lo riceve. Il servizio sul
--                    Mac mini lo legge dalla riga (coda_prendi) e lo mette SOLO nella mail: /scheda/?c=<codice_scheda>.
--
-- Indipendente dalla 0014 (che non tocca richiesta_stato): si può applicare prima o dopo.

alter table richieste_annuncio add column if not exists codice_scheda text;
update richieste_annuncio set codice_scheda = replace(gen_random_uuid()::text, '-', '') where codice_scheda is null;
alter table richieste_annuncio alter column codice_scheda set default replace(gen_random_uuid()::text, '-', '');
alter table richieste_annuncio alter column codice_scheda set not null;
create unique index if not exists richieste_codice_scheda_idx on richieste_annuncio (codice_scheda);

-- da***@gmail.com: prime due lettere (una sola se la parte prima della @ è corta) e il dominio.
create or replace function email_mascherata(p_email text)
returns text language sql immutable set search_path = public, pg_temp as $$
  select case
    when p_email is null or position('@' in p_email) < 2 then '***'
    else left(split_part(p_email, '@', 1), case when length(split_part(p_email, '@', 1)) > 3 then 2 else 1 end)
         || '***@' || substring(p_email from '@([^@]*)$')
  end
$$;
revoke all on function email_mascherata(text) from public, anon, authenticated;

create or replace function richiesta_stato(p_codice text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r richieste_annuncio;
  v_pos int;
  v_battito timestamptz;
begin
  select * into r from richieste_annuncio where codice = p_codice;
  if not found then
    return jsonb_build_object('ok', false, 'errore', 'non_trovata');
  end if;
  select count(*)::int into v_pos from richieste_annuncio
   where stato in ('in_coda', 'in_lettura', 'in_ricerca_perizia') and creata_il <= r.creata_il;
  select max(battito) into v_battito from servizio_stato;
  return jsonb_build_object(
    'ok', true,
    'stato', r.stato,
    'posizione', case when r.stato in ('in_coda', 'in_lettura', 'in_ricerca_perizia') then v_pos end,
    -- esito dell'abbinamento, il livello senza dati: in ricerca della perizia l'asta è già stata trovata
    'asta_trovata', case when r.stato in ('in_ricerca_perizia', 'pronta') then true
                         when r.stato = 'non_trovata' then false end,
    'email', case when r.stato = 'pronta' then email_mascherata(r.email) end,
    'email_inviata', case when r.stato = 'pronta' then coalesce(r.esito -> 'email' ? 'inviata_il', false) end,
    'servizio_attivo', coalesce(v_battito > now() - interval '5 minutes', false),
    'aggiornata_il', r.aggiornata_il
  );
end $$;

-- La pagina /scheda/?c=<codice_scheda> (link nella mail). La scheda c'è solo a richiesta pronta.
create or replace function scheda_leggi(p_codice_scheda text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r richieste_annuncio;
begin
  if p_codice_scheda is null or p_codice_scheda !~ '^[a-f0-9]{32}$' then
    return jsonb_build_object('ok', false, 'errore', 'non_trovata');
  end if;
  select * into r from richieste_annuncio where codice_scheda = p_codice_scheda;
  if not found then
    return jsonb_build_object('ok', false, 'errore', 'non_trovata');
  end if;
  return jsonb_build_object(
    'ok', true,
    'stato', r.stato,
    'pagina', case when r.stato = 'pronta' then r.esito ->> 'pagina' end,
    'messaggio', case when r.stato = 'non_trovata' then r.esito ->> 'messaggio' end
  );
end $$;

revoke all on function richiesta_stato(text) from public;
revoke all on function scheda_leggi(text) from public;
grant execute on function richiesta_stato(text) to anon;
grant execute on function scheda_leggi(text) to anon;
