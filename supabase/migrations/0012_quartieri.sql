-- Fase 2 — quartieri (decisione di daniele del 2/12/2026: confini dagli open data dei Comuni, per
-- Roma le zone urbanistiche di Roma Capitale, e da OpenStreetMap per gli altri comuni, citando la fonte).
-- Richiede la 0011.
--
-- I quartieri si caricano con `npm run quartieri:carica` da un file GeoJSON (coordinate WGS84). Ogni
-- asta con coordinate riceve il suo quartiere, come per le zone OMI; le ricerche possono indicarne uno
-- o più. La chiave è «codice ISTAT del comune:nome in minuscolo senza accenti», es. 58091:torre-angela.

create table if not exists quartieri (
  id          bigserial primary key,
  chiave      text not null unique,
  cod_comune  int not null references comuni,
  nome        text not null,
  livello     text,                                   -- es. zona urbanistica, quartiere, suburb (OSM)
  fonte       text not null,                          -- da citare: «Roma Capitale – open data», «© OpenStreetMap contributors (ODbL)»
  geometria   jsonb not null,                         -- Polygon GeoJSON [lon, lat], tutti gli anelli (pezzi e buchi)
  lat_min double precision not null, lat_max double precision not null,
  lon_min double precision not null, lon_max double precision not null,
  caricato_il timestamptz not null default now()
);
create index if not exists quartieri_comune on quartieri (cod_comune);
alter table quartieri enable row level security;
revoke all on quartieri from public, anon, authenticated;
grant select on quartieri to authenticated;
drop policy if exists staff_legge on quartieri;
create policy staff_legge on quartieri for select to authenticated using (e_staff());

alter table aste add column if not exists quartiere text, add column if not exists quartiere_calcolato_il timestamptz;
alter table ricerche add column if not exists quartieri text[];

-- Il quartiere del comune che contiene il punto (se due si sovrappongono, il più piccolo).
create or replace function quartiere_del_punto(p_lat double precision, p_lon double precision, p_cod_comune int)
returns quartieri language sql stable as $$
  select q.* from quartieri q
  where q.cod_comune = p_cod_comune
    and p_lat between q.lat_min and q.lat_max and p_lon between q.lon_min and q.lon_max
    and punto_in_area(p_lat, p_lon, q.geometria)
  order by (q.lat_max - q.lat_min) * (q.lon_max - q.lon_min)
  limit 1
$$;

-- Assegna il quartiere alle aste in corso con coordinate nei comuni che hanno quartieri: quelle mai
-- guardate o guardate prima dell'ultimo caricamento di quel comune (p_tutte = true: tutte).
create or replace function assegna_quartieri(p_tutte boolean default false)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with caricati as (select cod_comune, max(caricato_il) il from quartieri group by 1),
  fatte as (
    update aste a set quartiere = (quartiere_del_punto(a.lat, a.lon, a.cod_comune)).chiave, quartiere_calcolato_il = now()
    from caricati c
    where c.cod_comune = a.cod_comune and a.stato = 'in_corso' and a.lat is not null and a.lon is not null
      and (p_tutte or a.quartiere_calcolato_il is null or a.quartiere_calcolato_il < c.il)
    returning 1
  )
  select count(*) into n from fatte;
  return n;
end $$;
revoke execute on function assegna_quartieri(boolean) from public, anon, authenticated;

-- ───────────────────────── Ricerche: quartiere fra le zone ─────────────────────────
drop view if exists gestione_ricerche;
create view gestione_ricerche with (security_invoker = true) as
select r.*,
       (select count(*)::int from abbinamenti b where b.ricerca_id = r.id and b.stato = 'nuova' and b.completo) as nuove_complete,
       (select count(*)::int from abbinamenti b where b.ricerca_id = r.id and b.stato = 'nuova' and not b.completo) as nuove_da_verificare,
       (select count(*)::int from abbinamenti b where b.ricerca_id = r.id and b.stato = 'proposta') as proposte,
       (select count(*)::int from abbinamenti b where b.ricerca_id = r.id and b.stato = 'scartata') as scartate
from ricerche r;
revoke all on gestione_ricerche from public, anon, authenticated;
grant select on gestione_ricerche to authenticated;

create or replace function trova_abbinamenti_interna(p_ricerca bigint, p_aste bigint[] default null)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  r    ricerche%rowtype;
  oggi date := (now() at time zone 'Europe/Rome')::date;   -- data_ora_vendita è in ora italiana
  n    int;
  senza_zona boolean;
begin
  select * into r from ricerche where id = p_ricerca;
  if not found then
    raise exception 'ricerca % inesistente', p_ricerca;
  end if;
  if not r.attiva then
    return 0;
  end if;
  senza_zona := coalesce(cardinality(r.province), 0) = 0 and coalesce(cardinality(r.comuni), 0) = 0
    and r.raggio_km is null and r.area is null and coalesce(cardinality(r.cap), 0) = 0
    and coalesce(cardinality(r.zone_omi), 0) = 0 and coalesce(cardinality(r.quartieri), 0) = 0;

  with trovate as (
    select a.id_annuncio,
      array_remove(array[
        case when (r.prezzo_min is not null or r.prezzo_max is not null) and p.prezzo is null then 'prezzo' end,
        case when (r.mq_min is not null or r.mq_max is not null) and c.mq is null then 'mq' end,
        case when r.camere_min is not null and c.camere is null then 'camere' end,
        case when r.bagni_min is not null and c.bagni is null then 'bagni' end,
        case when (r.piano_min is not null or r.piano_max is not null) and c.piano_num is null then 'piano' end,
        case when r.ascensore and c.ascensore is null then 'ascensore' end,
        case when r.escludi_abusi and c.abusi is null then 'abusi' end,
        case when r.escludi_locati and c.stato_occupazione like 'locato%' then 'locato' end
      ], null) as motivi
    from aste a
    left join caratteristiche c on c.id_annuncio = a.id_annuncio and c.esito = 'ok'
    cross join lateral (
      select case r.campo_prezzo when 'prezzo_base' then a.prezzo_base else a.offerta_minima end as prezzo
    ) p
    where a.stato = 'in_corso'
      and (p_aste is null or a.id_annuncio = any(p_aste))
      -- data
      and a.data_ora_vendita >= oggi + coalesce(r.giorni_minimi_all_asta, 0)
      and (r.data_asta_entro is null or a.data_ora_vendita < r.data_asta_entro + 1)
      -- categoria
      and (coalesce(cardinality(r.categorie), 0) = 0 or a.categoria = any(r.categorie))
      -- regione (ricerche del cliente: solo quella del suo accesso)
      and (r.cod_regione is null or a.cod_regione = r.cod_regione)
      -- zona: basta una
      and (senza_zona
        or a.sigla_provincia = any(r.province)
        or a.cod_comune = any(r.comuni)
        or a.cap = any(r.cap)
        or a.zona_omi = any(r.zone_omi)
        or a.quartiere = any(r.quartieri)
        or (r.raggio_km is not null and distanza_km(r.centro_lat, r.centro_lon, a.lat, a.lon) <= r.raggio_km)
        or (r.area is not null and punto_in_area(a.lat, a.lon, r.area)))
      -- prezzo (base d'asta, salvo scelta diversa nella ricerca)
      and (r.prezzo_min is null or p.prezzo is null or p.prezzo >= r.prezzo_min)
      and (r.prezzo_max is null or p.prezzo is null or p.prezzo <= r.prezzo_max)
      -- perizia: scarta solo se il dato c'è
      and (r.mq_min is null or c.mq is null or c.mq >= r.mq_min)
      and (r.mq_max is null or c.mq is null or c.mq <= r.mq_max)
      and (r.camere_min is null or c.camere is null or c.camere >= r.camere_min)
      and (r.bagni_min is null or c.bagni is null or c.bagni >= r.bagni_min)
      and (r.piano_min is null or c.piano_num is null or c.piano_num >= r.piano_min)
      and (r.piano_max is null or c.piano_num is null or c.piano_num <= r.piano_max)
      and (r.ascensore is not true or c.ascensore is not false)
      and (not r.escludi_abusi or c.abusi is not true)
  ),
  scritte as (
    insert into abbinamenti (ricerca_id, id_annuncio, completo, da_verificare)
    select p_ricerca, t.id_annuncio, cardinality(t.motivi) = 0, t.motivi from trovate t
    on conflict (ricerca_id, id_annuncio) do update
      set completo = excluded.completo, da_verificare = excluded.da_verificare
  ),
  tolte as (
    delete from abbinamenti b
    where b.ricerca_id = p_ricerca and b.stato = 'nuova'
      and (p_aste is null or b.id_annuncio = any(p_aste))
      and not exists (select 1 from trovate t where t.id_annuncio = b.id_annuncio)
  )
  -- la query principale vede la tabella com'era prima: conta solo quelle che non c'erano
  select count(*) into n from trovate t
  where not exists (select 1 from abbinamenti b where b.ricerca_id = p_ricerca and b.id_annuncio = t.id_annuncio);
  return n;
end $$;
revoke execute on function trova_abbinamenti_interna(bigint, bigint[]) from public, anon, authenticated;

drop function if exists salva_mia_ricerca(bigint, text, int[], text[], jsonb, text[], numeric, int, int, text[]);
create or replace function salva_mia_ricerca(
  p_id bigint, p_nome text, p_comuni int[] default null, p_cap text[] default null, p_area jsonb default null,
  p_categorie text[] default null, p_prezzo_max numeric default null, p_mq_min int default null, p_camere_min int default null,
  p_zone_omi text[] default null, p_quartieri text[] default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_cliente bigint := mio_cliente_obbligatorio(); v abilitazioni_scouting; v_id bigint;
  v_nome text := btrim(coalesce(p_nome, ''));
  v_cap text[] := (select array_agg(distinct btrim(c)) from unnest(p_cap) c where btrim(c) <> '');
begin
  v := abilitazione_attiva(v_cliente);
  if v.id is null or not v.puo_impostare_ricerche then
    raise exception 'Le ricerche automatiche si attivano dopo la firma del mandato: scrivici per abilitarle.' using errcode = '42501';
  end if;
  if v.cod_regione is null then
    raise exception 'Scegli prima la regione su cui lavorare.' using errcode = '42501';
  end if;
  if v_nome = '' or length(v_nome) > 120 then
    raise exception 'Dai un nome alla ricerca (al massimo 120 caratteri).' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_comuni), 0) = 0 and coalesce(cardinality(v_cap), 0) = 0 and p_area is null
     and coalesce(cardinality(p_zone_omi), 0) = 0 and coalesce(cardinality(p_quartieri), 0) = 0 then
    raise exception 'Indica la zona: un comune, un quartiere, una zona OMI, un CAP oppure un''area disegnata sulla mappa.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_comuni) c where not exists (
      select 1 from comuni k join province p on p.sigla = k.sigla_provincia where k.cod_istat = c and p.cod_regione = v.cod_regione)) then
    raise exception 'Uno dei comuni non è nella regione del tuo accesso.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_zone_omi) z where not exists (
      select 1 from zone_omi o join province p on p.sigla = o.sigla_provincia where o.chiave = z and p.cod_regione = v.cod_regione)) then
    raise exception 'Una delle zone OMI non è nella regione del tuo accesso.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_quartieri) z where not exists (
      select 1 from quartieri q join comuni k on k.cod_istat = q.cod_comune join province p on p.sigla = k.sigla_provincia
      where q.chiave = z and p.cod_regione = v.cod_regione)) then
    raise exception 'Uno dei quartieri non è nella regione del tuo accesso.' using errcode = '22023';
  end if;
  if v_cap is not null and array_to_string(v_cap, ',') !~ '^[0-9]{5}(,[0-9]{5})*$' then
    raise exception 'Un CAP non è valido: servono 5 cifre.' using errcode = '22023';
  end if;
  if p_area is not null and not area_valida(p_area) then
    raise exception 'L''area disegnata non è valida: disegna un perimetro chiuso di almeno tre punti.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_categorie) c where c not in ('residenziale', 'commerciale', 'terreni', 'box', 'industriale')) then
    raise exception 'Categoria non valida.' using errcode = '22023';
  end if;
  if p_prezzo_max is not null and p_prezzo_max <= 0 or p_mq_min is not null and p_mq_min <= 0 or p_camere_min is not null and p_camere_min < 0 then
    raise exception 'Controlla budget, metri quadri e camere: servono numeri positivi.' using errcode = '22023';
  end if;

  if p_id is null then
    if (select count(*) from ricerche where cliente_id = v_cliente and creata_da = 'cliente' and attiva) >= 3 then
      raise exception 'Hai già 3 ricerche attive: disattivane una o scrivici.' using errcode = '54000';
    end if;
    insert into ricerche (cliente_id, nome, creata_da, cod_regione, comuni, zone_omi, quartieri, cap, area, categorie, campo_prezzo, prezzo_max, mq_min, camere_min)
    values (v_cliente, v_nome, 'cliente', v.cod_regione, nullif(p_comuni, '{}'), nullif(p_zone_omi, '{}'), nullif(p_quartieri, '{}'), v_cap, p_area, nullif(p_categorie, '{}'), 'prezzo_base',
            p_prezzo_max, p_mq_min, p_camere_min)
    returning id into v_id;
  else
    update ricerche set nome = v_nome, cod_regione = v.cod_regione, comuni = nullif(p_comuni, '{}'), zone_omi = nullif(p_zone_omi, '{}'), quartieri = nullif(p_quartieri, '{}'), cap = v_cap, area = p_area,
        categorie = nullif(p_categorie, '{}'), prezzo_max = p_prezzo_max, mq_min = p_mq_min, camere_min = p_camere_min,
        aggiornato_il = now()
      where id = p_id and cliente_id = v_cliente and creata_da = 'cliente'
      returning id into v_id;
    if v_id is null then
      raise exception 'Ricerca non trovata.' using errcode = '22023';
    end if;
  end if;
  perform trova_abbinamenti_interna(v_id);
  return v_id;
end $$;

revoke execute on function salva_mia_ricerca(bigint, text, int[], text[], jsonb, text[], numeric, int, int, text[], text[]) from public, anon;
grant execute on function salva_mia_ricerca(bigint, text, int[], text[], jsonb, text[], numeric, int, int, text[], text[]) to authenticated;

-- I quartieri della regione del cliente, per sceglierli.
create or replace view quartieri_scouting with (security_barrier = true) as
  select q.chiave, q.nome, k.nome comune, k.sigla_provincia, q.fonte
  from mia_abilitazione() a
  join province p on p.cod_regione = a.cod_regione
  join comuni k on k.sigla_provincia = p.sigla
  join quartieri q on q.cod_comune = k.cod_istat
  where a.id is not null;

drop view if exists mie_ricerche;
create view mie_ricerche with (security_barrier = true) as
  select r.id, r.nome, r.attiva, r.comuni, r.zone_omi, r.quartieri, r.cap, r.area, r.categorie, r.prezzo_max, r.mq_min, r.camere_min, r.creato_il,
    (select array_agg(k.nome || ' (' || k.sigla_provincia || ')' order by k.nome) from comuni k where k.cod_istat = any(r.comuni)) comuni_nomi,
    (select array_agg(distinct initcap(z.comune) || ' ' || z.zona || coalesce(' · ' || lower(z.descrizione), ''))
       from zone_omi z where z.chiave = any(r.zone_omi)) zone_omi_nomi,
    (select array_agg(q.nome order by q.nome) from quartieri q where q.chiave = any(r.quartieri)) quartieri_nomi,
    (select count(*)::int from abbinamenti b join aste a on a.id_annuncio = b.id_annuncio
      where b.ricerca_id = r.id and a.stato = 'in_corso') aste
  from ricerche r
  where r.cliente_id = mio_cliente_id() and r.creata_da = 'cliente';
revoke all on mie_ricerche, quartieri_scouting from public, anon;
grant select on mie_ricerche, quartieri_scouting to authenticated;

-- Il nome del quartiere nelle aste che vede lo staff e in quelle delle ricerche del cliente.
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
       c.valore_stima, tre_numeri(b.id_annuncio) as tre_numeri, a.zona_omi,
       (select q.nome from quartieri q where q.chiave = a.quartiere) as quartiere
from abbinamenti b
join ricerche r on r.id = b.ricerca_id
join clienti cl on cl.id = r.cliente_id
join aste a on a.id_annuncio = b.id_annuncio
left join caratteristiche c on c.id_annuncio = b.id_annuncio and c.esito = 'ok';

create or replace view mie_ricerche_aste with (security_barrier = true) as
  select b.ricerca_id, r.nome ricerca, b.id_annuncio, b.completo, b.da_verificare, b.trovato_il,
    a.categoria, a.tipologie_pvp, a.comune, a.sigla_provincia, a.indirizzo, a.prezzo_base, a.offerta_minima, a.data_ora_vendita,
    case when v.cod_regione = a.cod_regione then c.valore_stima end valore_stima,
    case when v.cod_regione = a.cod_regione then miei_tre_numeri(a.id_annuncio) end tre_numeri,
    b.trovato_il > now() - interval '7 days' nuova,
    (select q.nome from quartieri q where q.chiave = a.quartiere) quartiere
  from abbinamenti b
  join ricerche r on r.id = b.ricerca_id
  join aste a on a.id_annuncio = b.id_annuncio
  left join caratteristiche c on c.id_annuncio = a.id_annuncio and c.esito = 'ok'
  left join mia_abilitazione() v on v.id is not null
  where r.cliente_id = mio_cliente_id() and r.creata_da = 'cliente' and a.stato = 'in_corso';
revoke all on mie_ricerche_aste from public, anon;
grant select on mie_ricerche_aste to authenticated;
