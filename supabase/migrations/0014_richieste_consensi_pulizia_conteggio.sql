-- Richieste dal sito: consensi separati, cancellazione automatica, conteggio delle schede per email.
--
-- 1) Consensi separati. La scheda si riceve SENZA alcuna casella: basta il rimando all'informativa privacy
--    (base: richiesta dell'interessato). Il contatto per la consulenza gratuita richiede una casella FACOLTATIVA,
--    non preselezionata: contatto_consenso_il resta nullo se non è spuntata.
--    consenso_il resta com'è: data e ora della richiesta (presa visione dell'informativa).
-- 2) Conservazione (approvata da Daniele): richiesta, link ed email 12 mesi; impronta dell'IP 30 giorni.
--    richieste_pulizia() va chiamata ogni giorno (workflow GitHub «pulizia-richieste»).
-- 3) Decisione di prodotto: 10 schede gratuite al mese per email, poi pagamento. Per ora SOLO il conteggio
--    (schede_usate_mese): nessun blocco, nessuna soglia applicata. Pagamento e soglie si progettano dopo.

alter table richieste_annuncio add column if not exists contatto_consenso_il timestamptz;

drop function if exists richiesta_crea(text, text, boolean, text);

create or replace function richiesta_crea(p_link text, p_email text, p_consenso_contatto boolean default false,
                                          p_ip_hash text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_link text := btrim(coalesce(p_link, ''));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_codice text;
  v_pos int;
begin
  if length(v_link) > 500 or v_link !~* '^https://(www\.)?(idealista\.it|immobiliare\.it)/[^\s]+$' then
    return jsonb_build_object('ok', false, 'errore', 'link_non_valido');
  end if;
  if length(v_email) > 200 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('ok', false, 'errore', 'email_non_valida');
  end if;
  if p_ip_hash is not null and
     (select count(*) from richieste_annuncio where ip_hash = p_ip_hash and creata_il > now() - interval '1 hour') >= 5 then
    return jsonb_build_object('ok', false, 'errore', 'troppe_richieste');
  end if;
  if (select count(*) from richieste_annuncio where stato in ('in_coda', 'in_lettura', 'in_ricerca_perizia')) >= 200 then
    return jsonb_build_object('ok', false, 'errore', 'coda_piena');
  end if;
  insert into richieste_annuncio (link, email, consenso_il, contatto_consenso_il, ip_hash)
  values (v_link, v_email, now(), case when coalesce(p_consenso_contatto, false) then now() end, p_ip_hash)
  returning codice into v_codice;
  select count(*)::int into v_pos from richieste_annuncio
   where stato in ('in_coda', 'in_lettura', 'in_ricerca_perizia')
     and creata_il <= (select creata_il from richieste_annuncio where codice = v_codice);
  return jsonb_build_object('ok', true, 'codice', v_codice, 'posizione', v_pos);
end $$;

revoke all on function richiesta_crea(text, text, boolean, text) from public;
grant execute on function richiesta_crea(text, text, boolean, text) to anon;

-- Cancellazione automatica. Ritorna quante righe sono state cancellate e quante impronte IP azzerate.
create or replace function richieste_pulizia()
returns jsonb language plpgsql security invoker as $$
declare
  v_ip int;
  v_righe int;
begin
  update richieste_annuncio set ip_hash = null
   where ip_hash is not null and creata_il < now() - interval '30 days';
  get diagnostics v_ip = row_count;
  delete from richieste_annuncio where creata_il < now() - interval '12 months';
  get diagnostics v_righe = row_count;
  return jsonb_build_object('ip_azzerati', v_ip, 'righe_cancellate', v_righe);
end $$;

revoke all on function richieste_pulizia() from public, anon, authenticated;

-- Schede consegnate a un'email nel mese di calendario (fuso Europe/Rome). Solo conteggio, nessun limite applicato.
create or replace function schede_usate_mese(p_email text, p_riferimento timestamptz default now())
returns int language sql stable security invoker as $$
  select count(*)::int from richieste_annuncio
   where email = lower(btrim(p_email)) and stato = 'pronta'
     and date_trunc('month', finita_il at time zone 'Europe/Rome') = date_trunc('month', p_riferimento at time zone 'Europe/Rome')
$$;

revoke all on function schede_usate_mese(text, timestamptz) from public, anon, authenticated;
