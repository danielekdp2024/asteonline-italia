-- Fase 2 — risultati della settimana con i tre numeri (richiesta di daniele del 2/12/2026: «la cosa
-- importante è avere la valutazione per ogni singola pratica: valore di stima, prezzo base d'asta e
-- offerta minima del prossimo esperimento utile»). Richiede la 0010.
--
-- Il controllo dei tre numeri segue le regole di RADAR (D198, D199, D207), con i soli dati del PVP e
-- della perizia letta (l'avviso di vendita qui non c'è):
-- - stima del perito: deve esserci. Se è diversa dalla base del primo esperimento è un'ATTENZIONE,
--   non un dubbio: il giudice può vendere a un prezzo diverso dalla perizia;
-- - prezzo base: deve esserci;
-- - offerta minima: deve esserci ed essere il 75% della base (art. 571 c.p.c., all'euro). Nelle vendite
--   che non sono esecuzioni può essere uguale alla base. Senza avviso, se non torna è un DUBBIO.
-- Con un MANCANTE o un DUBBIO la pratica è «da controllare» (in RADAR: bloccata, revisione manuale).

create or replace function tre_numeri_interna(p_id_annuncio bigint)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare a aste; v_stima numeric; v_primo numeric; v_regola numeric; esecuzione boolean;
  s jsonb; b jsonb; m jsonb;
begin
  select * into a from aste where id_annuncio = p_id_annuncio;
  if a.id_annuncio is null then return null; end if;
  select c.valore_stima into v_stima from caratteristiche c where c.id_annuncio = p_id_annuncio and c.esito = 'ok';
  -- base del primo esperimento: il più vecchio fra lo storico del lotto e l'esperimento in corso
  select x.prezzo_base into v_primo from (
    select data_vendita, prezzo_base from storico_vendite where id_lotto = a.id_lotto and prezzo_base is not null
    union all select a.data_ora_vendita, a.prezzo_base where a.prezzo_base is not null
  ) x order by x.data_vendita nulls last limit 1;
  esecuzione := coalesce(a.registro, '') || ' ' || coalesce(a.rito, '') ~* 'esecuz|espropr' or (a.registro is null and a.rito is null);

  s := case
    when v_stima is null then jsonb_build_object('esito', 'MANCANTE', 'nota', 'Stima del perito non letta: va presa dalla perizia.')
    when v_primo is not null and abs(v_stima - v_primo) <= v_primo * 0.01 then jsonb_build_object('esito', 'OK')
    when v_primo is not null then jsonb_build_object('esito', 'ATTENZIONE',
      'nota', format('Diversa dalla base del primo esperimento (%s €): il giudice può vendere a un prezzo diverso dalla perizia.',
                     replace(to_char(v_primo, 'FM999,999,999'), ',', '.')))
    else jsonb_build_object('esito', 'OK') end || jsonb_build_object('valore', v_stima);

  b := case when a.prezzo_base is null then jsonb_build_object('esito', 'MANCANTE', 'nota', 'Prezzo base non pubblicato sul PVP.')
    else jsonb_build_object('esito', 'OK') end || jsonb_build_object('valore', a.prezzo_base);

  v_regola := round(a.prezzo_base * 0.75);
  m := case
    when a.offerta_minima is null then jsonb_build_object('esito', 'MANCANTE', 'nota', 'Offerta minima non pubblicata sul PVP.')
    when a.prezzo_base is null then jsonb_build_object('esito', 'DUBBIO', 'nota', 'Senza prezzo base non si può controllare.')
    when abs(a.offerta_minima - v_regola) <= 1 then jsonb_build_object('esito', 'OK')
    when a.offerta_minima = a.prezzo_base and not esecuzione then jsonb_build_object('esito', 'OK', 'nota', 'Vendita a base d''asta.')
    else jsonb_build_object('esito', 'DUBBIO',
      'nota', format('Non è il 75%% della base (%s €): controllare l''avviso di vendita, che fa fede.', replace(to_char(v_regola, 'FM999,999,999'), ',', '.')))
    end || jsonb_build_object('valore', a.offerta_minima);

  return jsonb_build_object('stima', s, 'base', b, 'minima', m, 'base_primo_esperimento', v_primo,
    'da_controllare', s->>'esito' in ('MANCANTE', 'DUBBIO') or b->>'esito' in ('MANCANTE', 'DUBBIO') or m->>'esito' in ('MANCANTE', 'DUBBIO'));
end $$;
revoke execute on function tre_numeri_interna(bigint) from public, anon, authenticated;

-- Per lo staff (e il motore): agli altri risponde null, perché la stima è nella scheda riservata.
create or replace function tre_numeri(p_id_annuncio bigint)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when chiamata_interna() or e_staff() then tre_numeri_interna(p_id_annuncio) end
$$;
revoke execute on function tre_numeri(bigint) from public, anon;
grant execute on function tre_numeri(bigint) to authenticated;

-- Per il cliente: solo con l'accesso in corso e per le aste della sua regione (come la scheda dettagliata).
create or replace function miei_tre_numeri(p_id_annuncio bigint)
returns jsonb language sql stable security definer set search_path = public as $$
  select tre_numeri_interna(p_id_annuncio)
  where exists (select 1 from aste a join abilitazione_attiva(mio_cliente_id()) v on v.cod_regione = a.cod_regione
                where a.id_annuncio = p_id_annuncio)
$$;
revoke execute on function miei_tre_numeri(bigint) from public, anon;
grant execute on function miei_tre_numeri(bigint) to authenticated;

-- ───────────────────────── Staff: le aste abbinate con i tre numeri ─────────────────────────
-- (colonne nuove in fondo: la vista resta compatibile)
create or replace view gestione_abbinamenti with (security_invoker = true) as
select b.ricerca_id, b.id_annuncio, b.completo, b.da_verificare, b.stato, b.motivo_scarto,
       b.proposta_il, b.trovato_il,
       r.nome as ricerca, r.attiva as ricerca_attiva, r.campo_prezzo,
       r.cliente_id, cl.nome as cliente_nome, cl.cognome as cliente_cognome,
       a.categoria, a.tipologie_pvp, a.comune, a.sigla_provincia, a.indirizzo,
       a.prezzo_base, a.offerta_minima, a.data_ora_vendita, a.stato as stato_asta, a.link_pvp,
       a.tribunale, a.procedura, a.anno_procedura, a.numero_lotto,
       c.id_annuncio is not null as perizia_letta,
       c.tipologia, c.mq, c.camere, c.bagni, c.piano, c.ascensore, c.abusi,
       c.stato_occupazione as occupazione_perizia,
       c.valore_stima, tre_numeri(b.id_annuncio) as tre_numeri, a.zona_omi
from abbinamenti b
join ricerche r on r.id = b.ricerca_id
join clienti cl on cl.id = r.cliente_id
join aste a on a.id_annuncio = b.id_annuncio
left join caratteristiche c on c.id_annuncio = b.id_annuncio and c.esito = 'ok';

-- ───────────────────────── Cliente: le aste delle sue ricerche ─────────────────────────
-- La stima e il controllo dei tre numeri solo con l'accesso in corso e nella sua regione, come la
-- scheda dettagliata; «nuova» = trovata negli ultimi 7 giorni (la revisione della settimana).
create or replace view mie_ricerche_aste with (security_barrier = true) as
  select b.ricerca_id, r.nome ricerca, b.id_annuncio, b.completo, b.da_verificare, b.trovato_il,
    a.categoria, a.tipologie_pvp, a.comune, a.sigla_provincia, a.indirizzo, a.prezzo_base, a.offerta_minima, a.data_ora_vendita,
    case when v.cod_regione = a.cod_regione then c.valore_stima end valore_stima,
    case when v.cod_regione = a.cod_regione then miei_tre_numeri(a.id_annuncio) end tre_numeri,
    b.trovato_il > now() - interval '7 days' nuova
  from abbinamenti b
  join ricerche r on r.id = b.ricerca_id
  join aste a on a.id_annuncio = b.id_annuncio
  left join caratteristiche c on c.id_annuncio = a.id_annuncio and c.esito = 'ok'
  left join mia_abilitazione() v on v.id is not null
  where r.cliente_id = mio_cliente_id() and r.creata_da = 'cliente' and a.stato = 'in_corso';
revoke all on mie_ricerche_aste from public, anon;
grant select on mie_ricerche_aste to authenticated;

-- ───────────────────────── Scheda dettagliata: anche l'esito dei tre numeri ─────────────────────────
alter function scheda_dettagliata(bigint) rename to scheda_dettagliata_0010;
revoke execute on function scheda_dettagliata_0010(bigint) from public, anon, authenticated;
create or replace function scheda_dettagliata(p_id_annuncio bigint)
returns jsonb language sql stable security definer set search_path = public as $$
  select s || jsonb_build_object('tre_numeri', tre_numeri_interna(p_id_annuncio))
  from (select scheda_dettagliata_0010(p_id_annuncio) s) x
$$;
revoke execute on function scheda_dettagliata(bigint) from public, anon;
grant execute on function scheda_dettagliata(bigint) to authenticated;
