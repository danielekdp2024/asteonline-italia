-- Percorso del cliente dopo «Analizza» (decisione di Daniele, 9/12/2026).
-- richiesta_stato aggiunge solo campi; quelli che c'erano restano uguali:
--   attesa_tecnica  true se la richiesta sta riprovando dopo un errore tecnico (servizio, PR abbinamento #37)
--   minuti          minuti passati dalla richiesta (la pagina mostra il testo di ritardo oltre i 15)
--   schede_gratuite / schede_pagate   schede rimaste all'email della richiesta, solo a scheda pronta
-- I valori si vedono solo col codice della richiesta, che ha soltanto il browser che l'ha inviata.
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
revoke all on function richiesta_stato(text) from public;
grant execute on function richiesta_stato(text) to anon;
