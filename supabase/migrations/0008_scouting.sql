-- Fase 2 — scheda dettagliata riservata e accesso allo scouting (decisioni del 2/12/2026).
-- Sul sito pubblico ognuno vede le informazioni principali dell'asta. La scheda dettagliata
-- (valore di stima del perito, occupazione e difformità dalla perizia, perizia, storico delle
-- vendite, analisi della perizia) si apre solo dopo la call conoscitiva: lo staff abilita il
-- cliente per un periodo; il cliente lavora su UNA regione, scelta da lui (se lo staff non l'ha
-- già indicata). Richiede la 0007.
--
-- Come per la 0007 il cliente non legge mai le tabelle: solo la vista `mio_scouting` e le funzioni
-- `scegli_regione_scouting` e `scheda_dettagliata`, che controllano chi chiama.

create table if not exists abilitazioni_scouting (
  id               bigserial primary key,
  cliente_id       bigint not null references clienti on delete cascade,
  cod_regione      int references regioni,              -- null = la sceglie il cliente
  dal              date not null default current_date,
  al               date not null,
  revocata_il      timestamptz,                         -- tolta prima della scadenza
  creata_da        uuid references profili,
  regione_scelta_il timestamptz,                        -- quando il cliente ha scelto la regione
  nota_staff       text,
  creato_il        timestamptz not null default now(),
  check (al >= dal)
);
create index if not exists abilitazioni_scouting_cliente on abilitazioni_scouting (cliente_id, al desc);

alter table abilitazioni_scouting enable row level security;
revoke all on abilitazioni_scouting from public, anon, authenticated;
grant select, insert, update, delete on abilitazioni_scouting to authenticated;
grant usage on sequence abilitazioni_scouting_id_seq to authenticated;
drop policy if exists staff_tutto on abilitazioni_scouting;
create policy staff_tutto on abilitazioni_scouting for all to authenticated using (e_staff()) with check (e_staff());

-- L'abilitazione in corso oggi (ora italiana) di un cliente: la più recente fra quelle valide.
create or replace function abilitazione_attiva(p_cliente bigint)
returns abilitazioni_scouting language sql stable security definer set search_path = public as $$
  select * from abilitazioni_scouting
  where cliente_id = p_cliente and revocata_il is null
    and (now() at time zone 'Europe/Rome')::date between dal and al
  order by al desc, id desc limit 1
$$;
revoke execute on function abilitazione_attiva(bigint) from public, anon, authenticated;

-- La stessa, per chi ha fatto l'accesso: l'unica che il cliente può chiamare (vede solo la sua).
create or replace function mia_abilitazione()
returns abilitazioni_scouting language sql stable security definer set search_path = public as $$
  select * from abilitazione_attiva(mio_cliente_id())
$$;
revoke execute on function mia_abilitazione() from public, anon;
grant execute on function mia_abilitazione() to authenticated;

-- Le regioni sono dati pubblici: lo staff le legge dalla tabella, il cliente dalla vista per la scelta.
grant select on regioni to authenticated;
drop policy if exists staff_legge on regioni;
create policy staff_legge on regioni for select to authenticated using (e_staff());
create or replace view regioni_scouting with (security_barrier = true) as
  select cod_regione, nome from regioni order by nome;
revoke all on regioni_scouting from public, anon;
grant select on regioni_scouting to authenticated;

-- ───────────────────────── Quello che vede il cliente ─────────────────────────
create or replace view mio_scouting with (security_barrier = true) as
  select a.id, a.cod_regione, r.nome regione, a.dal, a.al, a.cod_regione is null deve_scegliere
  from mia_abilitazione() a
  left join regioni r on r.cod_regione = a.cod_regione
  where a.id is not null;
revoke all on mio_scouting from public, anon;
grant select on mio_scouting to authenticated;

-- Il cliente sceglie la sua regione una volta sola; per cambiarla si chiede allo staff.
create or replace function scegli_regione_scouting(p_cod_regione int)
returns void language plpgsql security definer set search_path = public as $$
declare v_cliente bigint := mio_cliente_obbligatorio(); v abilitazioni_scouting;
begin
  v := abilitazione_attiva(v_cliente);
  if v.id is null then
    raise exception 'L''accesso alle schede dettagliate non è attivo: si apre dopo la call conoscitiva.' using errcode = '42501';
  end if;
  if v.cod_regione is not null then
    raise exception 'La regione è già scelta: per cambiarla scrivici.' using errcode = '22023';
  end if;
  if not exists (select 1 from regioni where cod_regione = p_cod_regione) then
    raise exception 'Regione non trovata.' using errcode = '22023';
  end if;
  update abilitazioni_scouting set cod_regione = p_cod_regione, regione_scelta_il = now() where id = v.id;
end $$;

-- La scheda dettagliata di un'asta: allo staff sempre, al cliente solo con l'abilitazione in corso
-- e solo per le aste della sua regione. Tutto in un oggetto JSON, letto dalla pagina dell'area.
create or replace function scheda_dettagliata(p_id_annuncio bigint)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_asta aste; v abilitazioni_scouting;
begin
  if auth.uid() is null then
    raise exception 'Devi fare l''accesso.' using errcode = '42501';
  end if;
  select * into v_asta from aste where id_annuncio = p_id_annuncio;
  if v_asta.id_annuncio is null then
    raise exception 'Asta non trovata.' using errcode = '22023';
  end if;
  if not e_staff() then
    v := abilitazione_attiva(mio_cliente_obbligatorio());
    if v.id is null then
      raise exception 'La scheda dettagliata si apre dopo la call conoscitiva gratuita.' using errcode = '42501';
    end if;
    if v.cod_regione is null then
      raise exception 'Scegli prima la regione su cui lavorare.' using errcode = '42501';
    end if;
    if v_asta.cod_regione is distinct from v.cod_regione then
      raise exception 'Questa asta è fuori dalla regione del tuo accesso.' using errcode = '42501';
    end if;
  end if;

  return jsonb_build_object(
    'id', v_asta.id_annuncio,
    'categoria', v_asta.categoria,
    'tipologia', v_asta.tipologie_pvp[1],
    'comune', v_asta.comune, 'sigla_provincia', v_asta.sigla_provincia, 'regione', v_asta.regione,
    'indirizzo', v_asta.indirizzo, 'descrizione', v_asta.descrizione,
    'tribunale', v_asta.tribunale, 'procedura', v_asta.procedura, 'anno_procedura', v_asta.anno_procedura,
    'numero_lotto', v_asta.numero_lotto,
    'prezzo_base', v_asta.prezzo_base, 'offerta_minima', v_asta.offerta_minima, 'rialzo_minimo', v_asta.rialzo_minimo,
    'data_ora_vendita', v_asta.data_ora_vendita, 'stato', v_asta.stato, 'link_pvp', v_asta.link_pvp,
    'perizia', (select jsonb_build_object(
        'esito', c.esito, 'valore_stima', c.valore_stima, 'mq', c.mq, 'mq_tipo', c.mq_tipo,
        'camere', c.camere, 'bagni', c.bagni, 'piano', c.piano, 'ascensore', c.ascensore,
        'stato_occupazione', c.stato_occupazione, 'abusi', c.abusi,
        'costo_regolarizzazione', c.costo_regolarizzazione, 'spese_condominiali_insolute', c.spese_condominiali_insolute,
        'stato_manutenzione', c.stato_manutenzione, 'anno_costruzione', c.anno_costruzione,
        'classe_energetica', c.classe_energetica, 'sintesi', c.sintesi, 'descrizione', c.descrizione)
      from caratteristiche c where c.id_annuncio = v_asta.id_annuncio),
    'documenti', coalesce((select jsonb_agg(jsonb_build_object('tipo', l.tipo, 'nome', l.nome_file, 'link_pvp', l.link_pvp)
        order by (l.tipo in ('PERIZ', 'STIMA') or l.nome_file ~* '(perizi|stima)') desc, l.nome_file)
      from allegati l where l.id_annuncio = v_asta.id_annuncio), '[]'::jsonb),
    'storico', coalesce((select jsonb_agg(jsonb_build_object('data_vendita', s.data_vendita, 'prezzo_base', s.prezzo_base,
        'offerta_minima', s.offerta_minima, 'esito', coalesce(s.desc_esito, s.esito)) order by s.data_vendita desc)
      from storico_vendite s where s.id_lotto = v_asta.id_lotto and s.id_annuncio <> v_asta.id_annuncio), '[]'::jsonb),
    -- l'analisi della perizia, se una persona l'ha già rivista e resa pronta (per qualunque cliente)
    'analisi', (select jsonb_build_object('occupazione', p.occupazione, 'difformita', p.difformita, 'stima', p.stima,
        'vincoli_spese', p.vincoli_spese, 'pronta_il', p.pronta_il)
      from analisi_perizie p where p.id_annuncio = v_asta.id_annuncio and p.stato = 'pronta'
      order by p.pronta_il desc nulls last limit 1)
  );
end $$;

revoke execute on function scegli_regione_scouting(int), scheda_dettagliata(bigint) from public, anon;
grant execute on function scegli_regione_scouting(int), scheda_dettagliata(bigint) to authenticated;

-- ───────────────────────── Per lo staff ─────────────────────────
create or replace view gestione_scouting with (security_invoker = true) as
  select a.*, r.nome regione, c.nome, c.cognome, c.email,
    a.revocata_il is null and (now() at time zone 'Europe/Rome')::date between a.dal and a.al attiva
  from abilitazioni_scouting a
  join clienti c on c.id = a.cliente_id
  left join regioni r on r.cod_regione = a.cod_regione;
grant select on gestione_scouting to authenticated;
