-- Fase 2 — zone OMI (decisioni del 2/12/2026: zone = comuni ISTAT + zone OMI + quartieri + area
-- disegnata; valutazione della zona solo con l'OMI per ora). Richiede la 0009.
--
-- Le zone OMI (perimetri e quotazioni dell'Agenzia delle Entrate, servizi pubblici) arrivano dal
-- caricatore `npm run omi:carica` nel formato che RADAR già cattura. Ogni asta con coordinate riceve
-- la sua zona (chiave «codice catastale del comune:zona», es. M082:B6, stabile fra i semestri):
-- - le ricerche possono indicare una o più zone OMI, come i comuni;
-- - la scheda dettagliata mostra le quotazioni OMI della zona dell'asta.

create table if not exists zone_omi (
  id              bigserial primary key,
  chiave          text not null,                      -- 'M082:B6'
  cod_catastale   text not null,                      -- comune, codice catastale (Belfiore)
  comune          text not null,
  sigla_provincia text not null references province,
  semestre        text not null check (semestre ~ '^[0-9]{4}[12]$'),   -- '20252' = 2° semestre 2025
  zona            text not null,
  fascia          text,
  descrizione     text,
  geometria       jsonb not null,                     -- Polygon GeoJSON [lon, lat]: tutti gli anelli (pezzi e buchi)
  lat_min double precision not null, lat_max double precision not null,
  lon_min double precision not null, lon_max double precision not null,
  caricata_il     timestamptz not null default now(),
  unique (chiave, semestre)
);
create index if not exists zone_omi_provincia on zone_omi (sigla_provincia, semestre);

create table if not exists quotazioni_omi (
  zona_id      bigint not null references zone_omi on delete cascade,
  destinazione text not null,                         -- Residenziale, Commerciale, Terziaria, Produttiva
  tipologia    text not null,                         -- Abitazioni civili, Box, Negozi, …
  stato        text not null default '',              -- Normale, Ottimo, Scadente
  min          numeric(10,2),                         -- €/m² (compravendita)
  max          numeric(10,2),
  superficie   text,                                  -- L = lorda, N = netta
  affitto_min  numeric(10,2),
  affitto_max  numeric(10,2),
  primary key (zona_id, destinazione, tipologia, stato)
);

alter table zone_omi enable row level security;
alter table quotazioni_omi enable row level security;
revoke all on zone_omi, quotazioni_omi from public, anon, authenticated;
grant select on zone_omi, quotazioni_omi to authenticated;
drop policy if exists staff_legge on zone_omi;
create policy staff_legge on zone_omi for select to authenticated using (e_staff());
drop policy if exists staff_legge on quotazioni_omi;
create policy staff_legge on quotazioni_omi for select to authenticated using (e_staff());

-- ───────────────────────── Punto in un poligono con più anelli ─────────────────────────
-- Il servizio delle zone mette nello stesso poligono pezzi e buchi: un punto è dentro se cade in un
-- numero dispari di anelli (come RADAR, D162). Vale anche per l'area disegnata (un solo anello).
create or replace function punto_in_area(p_lat double precision, p_lon double precision, p_area jsonb)
returns boolean language plpgsql immutable as $$
declare anello jsonb; n int; j int; xi float8; yi float8; xj float8; yj float8; dentro boolean := false;
begin
  if p_lat is null or p_lon is null or p_area is null then return false; end if;
  for anello in select * from jsonb_array_elements(coalesce(p_area->'geometry', p_area)->'coordinates') loop
    n := jsonb_array_length(anello);
    j := n - 1;
    for i in 0 .. n - 1 loop
      xi := (anello->i->>0)::float8; yi := (anello->i->>1)::float8;
      xj := (anello->j->>0)::float8; yj := (anello->j->>1)::float8;
      if (yi > p_lat) <> (yj > p_lat) and p_lon < (xj - xi) * (p_lat - yi) / (yj - yi) + xi then
        dentro := not dentro;
      end if;
      j := i;
    end loop;
  end loop;
  return dentro;
end $$;

-- ───────────────────────── La zona OMI di ogni asta ─────────────────────────
alter table aste add column if not exists zona_omi text, add column if not exists zona_omi_semestre text;
alter table ricerche add column if not exists zone_omi text[];

-- La zona del semestre più recente caricato per quella provincia che contiene il punto.
create or replace function zona_omi_del_punto(p_lat double precision, p_lon double precision, p_sigla text)
returns zone_omi language sql stable as $$
  select z.* from zone_omi z
  where z.sigla_provincia = p_sigla
    and z.semestre = (select max(semestre) from zone_omi where sigla_provincia = p_sigla)
    and p_lat between z.lat_min and z.lat_max and p_lon between z.lon_min and z.lon_max
    and punto_in_area(p_lat, p_lon, z.geometria)
  order by (z.lat_max - z.lat_min) * (z.lon_max - z.lon_min)   -- se due zone si toccano, la più piccola
  limit 1
$$;

-- Assegna la zona alle aste in corso con coordinate: quelle nuove o ferme a un semestre più vecchio
-- (p_tutte = true le ricalcola tutte). Restituisce quante aste ha guardato.
create or replace function assegna_zone_omi(p_tutte boolean default false)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with ultimi as (select sigla_provincia, max(semestre) semestre from zone_omi group by 1),
  da_fare as (
    select a.id_annuncio, a.lat, a.lon, a.sigla_provincia, u.semestre from aste a join ultimi u using (sigla_provincia)
    where a.stato = 'in_corso' and a.lat is not null and a.lon is not null
      and (p_tutte or a.zona_omi_semestre is distinct from u.semestre)
  ),
  fatte as (
    update aste a set zona_omi = (zona_omi_del_punto(d.lat, d.lon, d.sigla_provincia)).chiave, zona_omi_semestre = d.semestre
    from da_fare d where a.id_annuncio = d.id_annuncio
    returning 1
  )
  select count(*) into n from fatte;
  return n;
end $$;
revoke execute on function assegna_zone_omi(boolean) from public, anon, authenticated;

-- ───────────────────────── Ricerche: zona OMI fra le zone ─────────────────────────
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
    and coalesce(cardinality(r.zone_omi), 0) = 0;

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

-- ───────────────────────── Ricerche del cliente: anche per zona OMI ─────────────────────────
drop function if exists salva_mia_ricerca(bigint, text, int[], text[], jsonb, text[], numeric, int, int);
create or replace function salva_mia_ricerca(
  p_id bigint, p_nome text, p_comuni int[] default null, p_cap text[] default null, p_area jsonb default null,
  p_categorie text[] default null, p_prezzo_max numeric default null, p_mq_min int default null, p_camere_min int default null,
  p_zone_omi text[] default null)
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
     and coalesce(cardinality(p_zone_omi), 0) = 0 then
    raise exception 'Indica la zona: un comune, una zona OMI, un CAP oppure un''area disegnata sulla mappa.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_comuni) c where not exists (
      select 1 from comuni k join province p on p.sigla = k.sigla_provincia where k.cod_istat = c and p.cod_regione = v.cod_regione)) then
    raise exception 'Uno dei comuni non è nella regione del tuo accesso.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_zone_omi) z where not exists (
      select 1 from zone_omi o join province p on p.sigla = o.sigla_provincia where o.chiave = z and p.cod_regione = v.cod_regione)) then
    raise exception 'Una delle zone OMI non è nella regione del tuo accesso.' using errcode = '22023';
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
    insert into ricerche (cliente_id, nome, creata_da, cod_regione, comuni, zone_omi, cap, area, categorie, campo_prezzo, prezzo_max, mq_min, camere_min)
    values (v_cliente, v_nome, 'cliente', v.cod_regione, nullif(p_comuni, '{}'), nullif(p_zone_omi, '{}'), v_cap, p_area, nullif(p_categorie, '{}'), 'prezzo_base',
            p_prezzo_max, p_mq_min, p_camere_min)
    returning id into v_id;
  else
    update ricerche set nome = v_nome, cod_regione = v.cod_regione, comuni = nullif(p_comuni, '{}'), zone_omi = nullif(p_zone_omi, '{}'), cap = v_cap, area = p_area,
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

revoke execute on function salva_mia_ricerca(bigint, text, int[], text[], jsonb, text[], numeric, int, int, text[]) from public, anon;
grant execute on function salva_mia_ricerca(bigint, text, int[], text[], jsonb, text[], numeric, int, int, text[]) to authenticated;

-- Le zone OMI della regione del cliente (semestre più recente), per sceglierle.
create or replace view zone_omi_scouting with (security_barrier = true) as
  select z.chiave, z.comune, z.sigla_provincia, z.zona, z.fascia, z.descrizione
  from mia_abilitazione() a
  join province p on p.cod_regione = a.cod_regione
  join zone_omi z on z.sigla_provincia = p.sigla
  where a.id is not null
    and z.semestre = (select max(semestre) from zone_omi x where x.sigla_provincia = z.sigla_provincia);

drop view if exists mie_ricerche;
create view mie_ricerche with (security_barrier = true) as
  select r.id, r.nome, r.attiva, r.comuni, r.zone_omi, r.cap, r.area, r.categorie, r.prezzo_max, r.mq_min, r.camere_min, r.creato_il,
    (select array_agg(k.nome || ' (' || k.sigla_provincia || ')' order by k.nome) from comuni k where k.cod_istat = any(r.comuni)) comuni_nomi,
    (select array_agg(distinct initcap(z.comune) || ' ' || z.zona || coalesce(' · ' || lower(z.descrizione), ''))
       from zone_omi z where z.chiave = any(r.zone_omi)) zone_omi_nomi,
    (select count(*)::int from abbinamenti b join aste a on a.id_annuncio = b.id_annuncio
      where b.ricerca_id = r.id and a.stato = 'in_corso') aste
  from ricerche r
  where r.cliente_id = mio_cliente_id() and r.creata_da = 'cliente';

revoke all on mie_ricerche, zone_omi_scouting from public, anon;
grant select on mie_ricerche, zone_omi_scouting to authenticated;

-- ───────────────────────── Valutazione OMI nella scheda dettagliata ─────────────────────────
-- La scheda della 0008 resta com'è (stessi controlli su chi chiama); qui si aggiunge la parte OMI.
alter function scheda_dettagliata(bigint) rename to scheda_dettagliata_0008;
revoke execute on function scheda_dettagliata_0008(bigint) from public, anon, authenticated;

create or replace function scheda_dettagliata(p_id_annuncio bigint)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s jsonb := scheda_dettagliata_0008(p_id_annuncio); a aste; z zone_omi;
begin
  select * into a from aste where id_annuncio = p_id_annuncio;
  z := zona_omi_del_punto(a.lat, a.lon, a.sigla_provincia);
  if z.id is null then
    return s || jsonb_build_object('omi', null);
  end if;
  return s || jsonb_build_object('omi', jsonb_build_object(
    'chiave', z.chiave, 'zona', z.zona, 'fascia', z.fascia, 'descrizione', z.descrizione, 'comune', z.comune, 'semestre', z.semestre,
    'quotazioni', coalesce((select jsonb_agg(jsonb_build_object('destinazione', q.destinazione, 'tipologia', q.tipologia, 'stato', q.stato,
        'min', q.min, 'max', q.max, 'superficie', q.superficie)
        order by q.destinazione <> case a.categoria when 'commerciale' then 'Commerciale' when 'industriale' then 'Produttiva' else 'Residenziale' end,
                 q.destinazione, q.tipologia, array_position(array['Ottimo', 'Normale', 'Scadente'], q.stato))
      from quotazioni_omi q where q.zona_id = z.id), '[]'::jsonb)));
end $$;
revoke execute on function scheda_dettagliata(bigint) from public, anon;
grant execute on function scheda_dettagliata(bigint) to authenticated;
