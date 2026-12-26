-- Aste a cui non si può più partecipare, lato richieste della Scheda Analisi (Daniele, 26/12/2026).
--
-- Passato il termine delle offerte (se manca, la data della vendita) l'asta esce dal sito (esportazione e pagina, PR #132).
-- Qui le due funzioni che servono ad analizza.php per non far partire una richiesta e per dire alla pagina quale avviso
-- mostrare. Sono funzioni NUOVE: richiesta_crea, richiesta_crea_asta e richiesta_stato non cambiano.
--
--   asta_scaduta(id)             {ok, scaduta}: vero se all'asta non si può più partecipare. Stessa condizione
--                                dell'esportazione (ASTA_SCADUTA in src/db/repo.ts): il termine che precede la pubblicazione
--                                dell'annuncio non è credibile (errore alla fonte) e non conta, vale la data della vendita.
--                                Un'asta che non c'è non è «scaduta»: la rifiuta richiesta_crea_asta come prima.
--   richiesta_asta_chiusa(cod)   {ok, asta}: il numero PVP dell'asta, solo se la richiesta è stata chiusa senza Scheda
--                                perché l'asta riconosciuta non è più partecipabile (lo scrive il servizio nell'esito,
--                                chiave «asta_chiusa»). Esce il solo numero, mai altro dell'esito. Si legge col codice
--                                della richiesta, che ha soltanto il browser che l'ha inviata.
create or replace function asta_scaduta(p_id_pvp bigint)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('ok', true, 'scaduta', coalesce((
    select least(case when a.data_pubblicazione is null or a.termine_offerte::date >= a.data_pubblicazione
                      then a.termine_offerte end, a.data_ora_vendita) < (now() at time zone 'Europe/Rome')
      from aste a where a.id_annuncio = p_id_pvp), false));
$$;
revoke all on function asta_scaduta(bigint) from public;
grant execute on function asta_scaduta(bigint) to anon;

create or replace function richiesta_asta_chiusa(p_codice text)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select jsonb_build_object('ok', true, 'asta', (r.esito -> 'asta_chiusa' ->> 'id')::bigint)
      from richieste_annuncio r
     where r.codice = p_codice and r.stato = 'non_trovata' and (r.esito -> 'asta_chiusa' ->> 'id') ~ '^[1-9][0-9]{0,8}$'),
    jsonb_build_object('ok', true));
$$;
revoke all on function richiesta_asta_chiusa(text) from public;
grant execute on function richiesta_asta_chiusa(text) to anon;
