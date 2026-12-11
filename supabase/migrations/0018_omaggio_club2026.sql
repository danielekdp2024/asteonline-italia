-- Codice omaggio CLUB2026 (Daniele, 10/12/2026): ordini a 0 € con un coupon Stripe al 100%.
-- · pagamenti.omaggio: il codice usato (null = pagamento normale). L'ordine a 0 € NON va in fatture_da_emettere.
-- · crediti.origine 'omaggio': schede con la scadenza del codice (CLUB2026: 31/12/2026 23:59 di Roma); poi spariscono
--   dal saldo da sole (saldo_schede conta solo i crediti non scaduti). Le schede pagate non cambiano.
-- · pagamento_stato: per la pagina di ringraziamento, codice, schede attivate e scadenza (nessun dato del cliente).
alter table pagamenti add column if not exists omaggio text;
create index if not exists pagamenti_omaggio_idx on pagamenti (omaggio) where omaggio is not null;

alter table crediti drop constraint if exists crediti_origine_check;
alter table crediti add constraint crediti_origine_check
  check (origine in ('gratuite', 'pacchetto', 'abbonamento', 'omaggio'));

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
    'servizio_attivo', coalesce(v_battito > now() - interval '5 minutes', false));
end $$;

revoke all on function pagamento_stato(text) from public;
grant execute on function pagamento_stato(text) to anon;
