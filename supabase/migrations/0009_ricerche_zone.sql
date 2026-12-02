-- Fase 2 — ricerche dei mandati (decisioni del 2/12/2026). Richiede la 0008.
-- 1) Il budget si confronta con la BASE D'ASTA (resta margine per le spese): nuovo valore predefinito.
-- 2) Zona anche come AREA DISEGNATA sulla mappa (poligono GeoJSON) e come elenco di CAP, oltre a
--    province, comuni e raggio. Le zone si sommano: basta che l'asta stia in una di esse.
-- 3) Dopo la firma del mandato lo staff può permettere al cliente di impostare da sé le sue
--    ricerche (scouting automatico): solo dentro la regione del suo accesso, al massimo 3.

-- ───────────────────────── Area disegnata ─────────────────────────
-- Un poligono GeoJSON: {"type":"Polygon","coordinates":[[[lon,lat],…]]} (anche dentro una Feature).
create or replace function area_valida(p_area jsonb)
returns boolean language plpgsql immutable as $$
declare g jsonb := coalesce(p_area->'geometry', p_area); anello jsonb; p jsonb;
begin
  if g->>'type' is distinct from 'Polygon' then return false; end if;
  anello := g->'coordinates'->0;
  if jsonb_typeof(anello) <> 'array' or jsonb_array_length(anello) < 3 or jsonb_array_length(anello) > 500 then return false; end if;
  for p in select * from jsonb_array_elements(anello) loop
    if jsonb_typeof(p) <> 'array' or jsonb_typeof(p->0) <> 'number' or jsonb_typeof(p->1) <> 'number'
       or (p->>0)::float8 not between -180 and 180 or (p->>1)::float8 not between -90 and 90 then
      return false;
    end if;
  end loop;
  return true;
end $$;

-- Punto dentro l'area (regola pari-dispari, come RADAR). Senza coordinate: fuori.
create or replace function punto_in_area(p_lat double precision, p_lon double precision, p_area jsonb)
returns boolean language plpgsql immutable as $$
declare anello jsonb; n int; j int; xi float8; yi float8; xj float8; yj float8; dentro boolean := false;
begin
  if p_lat is null or p_lon is null or p_area is null then return false; end if;
  anello := coalesce(p_area->'geometry', p_area)->'coordinates'->0;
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
  return dentro;
end $$;

-- ───────────────────────── Ricerche: campi nuovi ─────────────────────────
alter table ricerche alter column campo_prezzo set default 'prezzo_base';
alter table ricerche
  add column if not exists area        jsonb,
  add column if not exists cap         text[],
  add column if not exists cod_regione int references regioni,   -- solo le ricerche del cliente: la regione del suo accesso
  add column if not exists creata_da   text not null default 'staff' check (creata_da in ('staff', 'cliente'));
alter table ricerche drop constraint if exists ricerche_area_valida;
alter table ricerche add constraint ricerche_area_valida check (area is null or area_valida(area));
alter table ricerche drop constraint if exists ricerche_cap_validi;
alter table ricerche add constraint ricerche_cap_validi check (cap is null or array_to_string(cap, ',') ~ '^[0-9]{5}(,[0-9]{5})*$');

alter table abilitazioni_scouting add column if not exists puo_impostare_ricerche boolean not null default false;

-- le viste dello staff riprendono le colonne nuove (r.* si legge alla creazione della vista)
drop view if exists gestione_ricerche;
drop view if exists gestione_scouting;
create view gestione_ricerche with (security_invoker = true) as
select r.*,
       (select count(*)::int from abbinamenti b where b.ricerca_id = r.id and b.stato = 'nuova' and b.completo) as nuove_complete,
       (select count(*)::int from abbinamenti b where b.ricerca_id = r.id and b.stato = 'nuova' and not b.completo) as nuove_da_verificare,
       (select count(*)::int from abbinamenti b where b.ricerca_id = r.id and b.stato = 'proposta') as proposte,
       (select count(*)::int from abbinamenti b where b.ricerca_id = r.id and b.stato = 'scartata') as scartate
from ricerche r;
create view gestione_scouting with (security_invoker = true) as
  select a.*, r.nome regione, c.nome, c.cognome, c.email,
    a.revocata_il is null and (now() at time zone 'Europe/Rome')::date between a.dal and a.al attiva
  from abilitazioni_scouting a
  join clienti c on c.id = a.cliente_id
  left join regioni r on r.cod_regione = a.cod_regione;
revoke all on gestione_ricerche, gestione_scouting from public, anon, authenticated;
grant select on gestione_ricerche, gestione_scouting to authenticated;

-- ───────────────────────── Abbinamenti con area, CAP e regione ─────────────────────────
-- Si ridefinisce la funzione interna (0006): l'involucro `trova_abbinamenti` col controllo sul ruolo resta com'è.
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
    and r.raggio_km is null and r.area is null and coalesce(cardinality(r.cap), 0) = 0;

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

-- ───────────────────────── Ricerche impostate dal cliente ─────────────────────────
create or replace view mio_scouting with (security_barrier = true) as
  select a.id, a.cod_regione, r.nome regione, a.dal, a.al, a.cod_regione is null deve_scegliere, a.puo_impostare_ricerche
  from mia_abilitazione() a
  left join regioni r on r.cod_regione = a.cod_regione
  where a.id is not null;
revoke all on mio_scouting from public, anon;
grant select on mio_scouting to authenticated;

-- Crea (p_id null) o modifica una ricerca del cliente. Zona: comuni della sua regione, CAP, area disegnata.
create or replace function salva_mia_ricerca(
  p_id bigint, p_nome text, p_comuni int[] default null, p_cap text[] default null, p_area jsonb default null,
  p_categorie text[] default null, p_prezzo_max numeric default null, p_mq_min int default null, p_camere_min int default null)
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
  if coalesce(cardinality(p_comuni), 0) = 0 and coalesce(cardinality(v_cap), 0) = 0 and p_area is null then
    raise exception 'Indica la zona: un comune, un CAP oppure un''area disegnata sulla mappa.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_comuni) c where not exists (
      select 1 from comuni k join province p on p.sigla = k.sigla_provincia where k.cod_istat = c and p.cod_regione = v.cod_regione)) then
    raise exception 'Uno dei comuni non è nella regione del tuo accesso.' using errcode = '22023';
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
    insert into ricerche (cliente_id, nome, creata_da, cod_regione, comuni, cap, area, categorie, campo_prezzo, prezzo_max, mq_min, camere_min)
    values (v_cliente, v_nome, 'cliente', v.cod_regione, nullif(p_comuni, '{}'), v_cap, p_area, nullif(p_categorie, '{}'), 'prezzo_base',
            p_prezzo_max, p_mq_min, p_camere_min)
    returning id into v_id;
  else
    update ricerche set nome = v_nome, cod_regione = v.cod_regione, comuni = nullif(p_comuni, '{}'), cap = v_cap, area = p_area,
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

-- Attiva o disattiva una propria ricerca (non si cancella: resta lo storico degli abbinamenti).
create or replace function attiva_mia_ricerca(p_id bigint, p_attiva boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_cliente bigint := mio_cliente_obbligatorio();
begin
  if p_attiva and (select count(*) from ricerche where cliente_id = v_cliente and creata_da = 'cliente' and attiva and id <> p_id) >= 3 then
    raise exception 'Hai già 3 ricerche attive: disattivane una o scrivici.' using errcode = '54000';
  end if;
  update ricerche set attiva = p_attiva, aggiornato_il = now() where id = p_id and cliente_id = v_cliente and creata_da = 'cliente';
  if not found then
    raise exception 'Ricerca non trovata.' using errcode = '22023';
  end if;
  if p_attiva then perform trova_abbinamenti_interna(p_id); end if;
end $$;

revoke execute on function salva_mia_ricerca(bigint, text, int[], text[], jsonb, text[], numeric, int, int), attiva_mia_ricerca(bigint, boolean) from public, anon;
grant execute on function salva_mia_ricerca(bigint, text, int[], text[], jsonb, text[], numeric, int, int), attiva_mia_ricerca(bigint, boolean) to authenticated;
revoke execute on function area_valida(jsonb), punto_in_area(double precision, double precision, jsonb) from public, anon;
grant execute on function area_valida(jsonb), punto_in_area(double precision, double precision, jsonb) to authenticated;

-- Le ricerche che il cliente ha impostato e le aste trovate (le vede tutte: è lui che fa lo scouting).
create or replace view mie_ricerche with (security_barrier = true) as
  select r.id, r.nome, r.attiva, r.comuni, r.cap, r.area, r.categorie, r.prezzo_max, r.mq_min, r.camere_min, r.creato_il,
    (select array_agg(k.nome || ' (' || k.sigla_provincia || ')' order by k.nome) from comuni k where k.cod_istat = any(r.comuni)) comuni_nomi,
    (select count(*)::int from abbinamenti b join aste a on a.id_annuncio = b.id_annuncio
      where b.ricerca_id = r.id and a.stato = 'in_corso') aste
  from ricerche r
  where r.cliente_id = mio_cliente_id() and r.creata_da = 'cliente';

create or replace view mie_ricerche_aste with (security_barrier = true) as
  select b.ricerca_id, r.nome ricerca, b.id_annuncio, b.completo, b.da_verificare, b.trovato_il,
    a.categoria, a.tipologie_pvp, a.comune, a.sigla_provincia, a.indirizzo, a.prezzo_base, a.offerta_minima, a.data_ora_vendita
  from abbinamenti b
  join ricerche r on r.id = b.ricerca_id
  join aste a on a.id_annuncio = b.id_annuncio
  where r.cliente_id = mio_cliente_id() and r.creata_da = 'cliente' and a.stato = 'in_corso';

-- I comuni fra cui il cliente sceglie la zona: solo quelli della regione del suo accesso.
create or replace view comuni_scouting with (security_barrier = true) as
  select k.cod_istat, k.nome, k.sigla_provincia
  from mia_abilitazione() a
  join province p on p.cod_regione = a.cod_regione
  join comuni k on k.sigla_provincia = p.sigla
  where a.id is not null;

revoke all on mie_ricerche, mie_ricerche_aste, comuni_scouting from public, anon;
grant select on mie_ricerche, mie_ricerche_aste, comuni_scouting to authenticated;
