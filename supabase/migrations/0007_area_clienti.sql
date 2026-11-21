-- Fase 2 — area clienti (PIANO-RICERCHE-CLIENTI.md, sezioni 7 e 8).
-- Registrazione del cliente, richieste di contatto e consulenza, aste e zone seguite,
-- analisi della perizia, mandati. Richiede la 0006 (e_staff, permessi dello staff).
--
-- Come accede il cliente: MAI direttamente alle tabelle. Solo
--   • viste `mio_*` / `mie_*`, che mostrano le sole righe di chi ha fatto l'accesso e le sole
--     colonne che può vedere (niente note dello staff, niente bozze);
--   • funzioni, che controllano chi chiama, i dati e i tetti (10 aste, 3 zone, 3 analisi).
-- Le tabelle restano chiuse dalla RLS: le legge e le scrive solo lo staff.
-- Chi non ha fatto l'accesso (chiave pubblica) non vede e non esegue nulla.

-- ───────────────────────── Clienti: campi della registrazione ─────────────────────────
alter table clienti
  add column if not exists consenso_marketing   timestamptz,   -- null = non dato o revocato
  add column if not exists versione_informativa text,
  add column if not exists origine              text not null default 'staff'
    check (origine in ('staff', 'registrazione'));
-- un utente, una sola scheda cliente
create unique index if not exists clienti_utente_unico on clienti (utente_id) where utente_id is not null;

-- ───────────────────────── Tabelle ─────────────────────────
create table if not exists richieste (
  id          bigserial primary key,
  cliente_id  bigint not null references clienti on delete cascade,
  tipo        text not null check (tipo in ('contatto', 'consulenza', 'cancellazione')),
  id_annuncio bigint references aste on delete set null,   -- l'asta di cui si parla, se c'è
  messaggio   text,
  stato       text not null default 'nuova' check (stato in ('nuova', 'presa_in_carico', 'chiusa')),
  nota_staff  text,                                        -- il cliente non la vede
  creato_il   timestamptz not null default now(),
  gestita_il  timestamptz
);
create index if not exists richieste_cliente on richieste (cliente_id, creato_il desc);

create table if not exists aste_seguite (
  id                      bigserial primary key,
  cliente_id              bigint not null references clienti on delete cascade,
  id_annuncio             bigint not null references aste on delete cascade,
  creata_da               text not null default 'cliente' check (creata_da in ('cliente', 'staff')),
  -- com'era l'asta quando si è iniziato a seguirla: le novità sono le differenze da qui
  prezzo_base_iniziale    numeric(14,2),
  offerta_minima_iniziale numeric(14,2),
  data_vendita_iniziale   timestamp,
  stato_iniziale          text,
  creato_il               timestamptz not null default now(),
  unique (cliente_id, id_annuncio, creata_da)
);

create table if not exists zone_seguite (
  id              bigserial primary key,
  cliente_id      bigint not null references clienti on delete cascade,
  sigla_provincia text not null references province,
  cod_comune      int references comuni,                   -- null = tutta la provincia
  categoria       text,                                    -- null = tutte
  creata_da       text not null default 'cliente' check (creata_da in ('cliente', 'staff')),
  creato_il       timestamptz not null default now(),
  vista_il        timestamptz not null default now()       -- le aste arrivate dopo sono "nuove"
);
create index if not exists zone_seguite_cliente on zone_seguite (cliente_id);

create table if not exists analisi_perizie (
  id             bigserial primary key,
  cliente_id     bigint not null references clienti on delete cascade,
  id_annuncio    bigint not null references aste on delete cascade,
  stato          text not null default 'richiesta'
    check (stato in ('richiesta', 'in_revisione', 'pronta', 'non_disponibile')),
  -- le quattro parti, solo ciò che dice la perizia: il cliente le vede quando lo stato è 'pronta'
  occupazione    text,
  difformita     text,
  stima          text,
  vincoli_spese  text,
  bozza          jsonb,                                    -- bozza automatica, solo per lo staff
  nota_staff     text,
  rivista_da     uuid references profili,
  richiesta_il   timestamptz not null default now(),
  pronta_il      timestamptz,
  unique (cliente_id, id_annuncio)
);

create table if not exists mandati (
  id                  bigserial primary key,
  cliente_id          bigint not null references clienti on delete cascade,
  stato               text not null default 'proposto'
    check (stato in ('proposto', 'firmato', 'acconto_ricevuto', 'concluso', 'annullato')),
  acconto             numeric(10,2) not null default 500,
  provvigione_pct     numeric(5,2) not null default 3,
  firmato_il          date,
  acconto_ricevuto_il date,
  concluso_il         date,
  id_annuncio         bigint references aste on delete set null,   -- l'asta aggiudicata, se c'è
  note                text,
  creato_il           timestamptz not null default now()
);
create index if not exists mandati_cliente on mandati (cliente_id);

-- ───────────────────────── Permessi e regole: solo lo staff ─────────────────────────
alter table richieste       enable row level security;
alter table aste_seguite    enable row level security;
alter table zone_seguite    enable row level security;
alter table analisi_perizie enable row level security;
alter table mandati         enable row level security;

revoke all on richieste, aste_seguite, zone_seguite, analisi_perizie, mandati from public, anon, authenticated;
grant select, insert, update, delete on richieste, aste_seguite, zone_seguite, analisi_perizie, mandati to authenticated;
grant usage on sequence richieste_id_seq, aste_seguite_id_seq, zone_seguite_id_seq, analisi_perizie_id_seq, mandati_id_seq to authenticated;

create policy staff_tutto on richieste       for all to authenticated using (e_staff()) with check (e_staff());
create policy staff_tutto on aste_seguite    for all to authenticated using (e_staff()) with check (e_staff());
create policy staff_tutto on zone_seguite    for all to authenticated using (e_staff()) with check (e_staff());
create policy staff_tutto on analisi_perizie for all to authenticated using (e_staff()) with check (e_staff());
create policy staff_tutto on mandati         for all to authenticated using (e_staff()) with check (e_staff());

-- Chi segue un'asta (cliente o staff) parte dalla fotografia dell'asta in quel momento.
create or replace function aste_seguite_fotografia()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select a.prezzo_base, a.offerta_minima, a.data_ora_vendita, a.stato
    into new.prezzo_base_iniziale, new.offerta_minima_iniziale, new.data_vendita_iniziale, new.stato_iniziale
    from aste a where a.id_annuncio = new.id_annuncio;
  return new;
end $$;
revoke execute on function aste_seguite_fotografia() from public, anon, authenticated;
drop trigger if exists aste_seguite_fotografia on aste_seguite;
create trigger aste_seguite_fotografia before insert on aste_seguite
  for each row execute function aste_seguite_fotografia();

-- ───────────────────────── Chi sono ─────────────────────────
-- La scheda cliente di chi ha fatto l'accesso (null se non è registrato come cliente).
create or replace function mio_cliente_id()
returns bigint language sql stable security definer set search_path = public as $$
  select id from clienti where utente_id = auth.uid()
$$;

-- Come sopra, ma si ferma con un errore chiaro se manca: usata dalle funzioni che scrivono.
create or replace function mio_cliente_obbligatorio()
returns bigint language plpgsql stable security definer set search_path = public as $$
declare v bigint;
begin
  if auth.uid() is null then
    raise exception 'Devi fare l''accesso.' using errcode = '42501';
  end if;
  select id into v from clienti where utente_id = auth.uid();
  if v is null then
    raise exception 'Completa prima la registrazione.' using errcode = '42501';
  end if;
  return v;
end $$;

create or replace function telefono_valido(t text)
returns boolean language sql immutable as $$
  select coalesce(btrim(t) ~ '^[+0-9(][0-9 ()./-]{5,24}$', false)
$$;

-- ───────────────────────── Registrazione ─────────────────────────
-- Il sito la chiama al primo accesso, dopo che l'utente ha confermato l'email: crea il profilo
-- 'cliente' e la scheda cliente. Se lo staff aveva già una scheda con la stessa email e senza
-- accesso, la collega invece di crearne una seconda. Richiamata di nuovo, aggiorna i dati.
create or replace function completa_registrazione(
  p_nome text, p_cognome text, p_telefono text,
  p_consenso_privacy boolean, p_consenso_marketing boolean, p_versione_informativa text)
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_confermata boolean;
  v_id bigint;
  v_nome text := nullif(btrim(p_nome), '');
  v_cognome text := nullif(btrim(p_cognome), '');
begin
  if v_uid is null then
    raise exception 'Devi fare l''accesso.' using errcode = '42501';
  end if;
  if exists (select 1 from profili where id = v_uid and ruolo = 'staff') then
    raise exception 'Questo accesso è dello staff: non può registrarsi come cliente.' using errcode = '42501';
  end if;
  select u.email, u.email_confirmed_at is not null into v_email, v_confermata from auth.users u where u.id = v_uid;
  if not coalesce(v_confermata, false) then
    raise exception 'Conferma prima il tuo indirizzo email.' using errcode = '42501';
  end if;
  if v_nome is null or v_cognome is null then
    raise exception 'Nome e cognome sono obbligatori.' using errcode = '22023';
  end if;
  if not telefono_valido(p_telefono) then
    raise exception 'Il numero di telefono è obbligatorio.' using errcode = '22023';
  end if;
  if p_consenso_privacy is not true then
    raise exception 'Serve l''accettazione dell''informativa privacy.' using errcode = '22023';
  end if;

  insert into profili (id, ruolo, nome) values (v_uid, 'cliente', v_nome) on conflict (id) do nothing;

  select id into v_id from clienti where utente_id = v_uid;
  if v_id is null then
    -- scheda già aperta dallo staff con la stessa email (solo se è una sola: nel dubbio se ne crea una nuova)
    select min(id) into v_id from clienti
      where utente_id is null and lower(email) = lower(v_email) having count(*) = 1;
    if v_id is not null then
      update clienti set utente_id = v_uid where id = v_id;
    end if;
  end if;

  if v_id is null then
    insert into clienti (utente_id, nome, cognome, email, telefono, consenso_privacy, consenso_marketing,
                         versione_informativa, origine)
    values (v_uid, v_nome, v_cognome, v_email, btrim(p_telefono), now(),
            case when p_consenso_marketing then now() end, p_versione_informativa, 'registrazione')
    returning id into v_id;
  else
    update clienti set
      nome = v_nome, cognome = v_cognome, email = v_email, telefono = btrim(p_telefono),
      consenso_privacy = coalesce(consenso_privacy, now()),
      consenso_marketing = case when p_consenso_marketing then coalesce(consenso_marketing, now()) end,
      versione_informativa = coalesce(p_versione_informativa, versione_informativa)
    where id = v_id;
  end if;
  return v_id;
end $$;

create or replace function aggiorna_miei_dati(p_nome text, p_cognome text, p_telefono text)
returns void language plpgsql security definer set search_path = public as $$
declare v_id bigint := mio_cliente_obbligatorio();
begin
  if nullif(btrim(p_nome), '') is null or nullif(btrim(p_cognome), '') is null then
    raise exception 'Nome e cognome sono obbligatori.' using errcode = '22023';
  end if;
  if not telefono_valido(p_telefono) then
    raise exception 'Il numero di telefono è obbligatorio.' using errcode = '22023';
  end if;
  update clienti set nome = btrim(p_nome), cognome = btrim(p_cognome), telefono = btrim(p_telefono) where id = v_id;
end $$;

-- Il consenso alle comunicazioni commerciali si dà e si revoca quando si vuole.
create or replace function imposta_consenso_marketing(p_consenso boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_id bigint := mio_cliente_obbligatorio();
begin
  update clienti set consenso_marketing = case when p_consenso then coalesce(consenso_marketing, now()) end
   where id = v_id;
end $$;

-- ───────────────────────── Richieste di contatto e consulenza ─────────────────────────
create or replace function invia_richiesta(p_tipo text, p_id_annuncio bigint default null, p_messaggio text default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_cliente bigint := mio_cliente_obbligatorio(); v_id bigint;
begin
  if p_tipo is null or p_tipo not in ('contatto', 'consulenza', 'cancellazione') then
    raise exception 'Tipo di richiesta non valido.' using errcode = '22023';
  end if;
  if p_id_annuncio is not null and not exists (select 1 from aste where id_annuncio = p_id_annuncio) then
    raise exception 'Asta non trovata.' using errcode = '22023';
  end if;
  if (select count(*) from richieste where cliente_id = v_cliente and creato_il > now() - interval '24 hours') >= 5 then
    raise exception 'Hai già inviato diverse richieste: ti ricontatteremo al più presto.' using errcode = '54000';
  end if;
  insert into richieste (cliente_id, tipo, id_annuncio, messaggio)
  values (v_cliente, p_tipo, p_id_annuncio, nullif(left(btrim(coalesce(p_messaggio, '')), 2000), ''))
  returning id into v_id;
  return v_id;
end $$;

-- ───────────────────────── Aste seguite (fino a 10) ─────────────────────────
create or replace function segui_asta(p_id_annuncio bigint)
returns void language plpgsql security definer set search_path = public as $$
declare v_cliente bigint := mio_cliente_obbligatorio();
begin
  if not exists (select 1 from aste where id_annuncio = p_id_annuncio) then
    raise exception 'Asta non trovata.' using errcode = '22023';
  end if;
  if exists (select 1 from aste_seguite where cliente_id = v_cliente and id_annuncio = p_id_annuncio and creata_da = 'cliente') then
    return; -- la segue già
  end if;
  if (select count(*) from aste_seguite where cliente_id = v_cliente and creata_da = 'cliente') >= 10 then
    raise exception 'Puoi seguire al massimo 10 aste: togline una per aggiungere questa.' using errcode = '54000';
  end if;
  insert into aste_seguite (cliente_id, id_annuncio, creata_da) values (v_cliente, p_id_annuncio, 'cliente');
end $$;

create or replace function smetti_di_seguire_asta(p_id_annuncio bigint)
returns void language plpgsql security definer set search_path = public as $$
declare v_cliente bigint := mio_cliente_obbligatorio();
begin
  delete from aste_seguite where cliente_id = v_cliente and id_annuncio = p_id_annuncio and creata_da = 'cliente';
end $$;

-- ───────────────────────── Zone seguite (fino a 3) ─────────────────────────
create or replace function segui_zona(p_provincia text, p_cod_comune int default null, p_categoria text default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_cliente bigint := mio_cliente_obbligatorio(); v_id bigint; v_prov text := upper(btrim(p_provincia));
begin
  if not exists (select 1 from province where sigla = v_prov) then
    raise exception 'Provincia non trovata.' using errcode = '22023';
  end if;
  if p_cod_comune is not null and not exists (select 1 from comuni where cod_istat = p_cod_comune and sigla_provincia = v_prov) then
    raise exception 'Comune non trovato in questa provincia.' using errcode = '22023';
  end if;
  if p_categoria is not null and p_categoria not in ('residenziale', 'commerciale', 'terreni', 'box', 'industriale') then
    raise exception 'Categoria non valida.' using errcode = '22023';
  end if;
  select id into v_id from zone_seguite
   where cliente_id = v_cliente and creata_da = 'cliente' and sigla_provincia = v_prov
     and cod_comune is not distinct from p_cod_comune and categoria is not distinct from p_categoria;
  if v_id is not null then return v_id; end if; -- la segue già
  if (select count(*) from zone_seguite where cliente_id = v_cliente and creata_da = 'cliente') >= 3 then
    raise exception 'Puoi seguire al massimo 3 zone: togline una per aggiungere questa.' using errcode = '54000';
  end if;
  insert into zone_seguite (cliente_id, sigla_provincia, cod_comune, categoria, creata_da)
  values (v_cliente, v_prov, p_cod_comune, p_categoria, 'cliente') returning id into v_id;
  return v_id;
end $$;

-- Come segui_zona, ma con il nome del comune: è quello che il sito pubblico conosce.
create or replace function segui_zona_per_nome(p_provincia text, p_comune text default null, p_categoria text default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_cod int; v_n int;
begin
  if nullif(btrim(p_comune), '') is null then
    return segui_zona(p_provincia, null, p_categoria);
  end if;
  select min(cod_istat), count(*) into v_cod, v_n from comuni
   where sigla_provincia = upper(btrim(p_provincia)) and lower(nome) = lower(btrim(p_comune));
  if v_n <> 1 then
    raise exception 'Comune non trovato in questa provincia.' using errcode = '22023';
  end if;
  return segui_zona(p_provincia, v_cod, p_categoria);
end $$;

create or replace function smetti_di_seguire_zona(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare v_cliente bigint := mio_cliente_obbligatorio();
begin
  delete from zone_seguite where id = p_id and cliente_id = v_cliente and creata_da = 'cliente';
end $$;

-- Il cliente ha guardato le novità della zona: da ora "nuove" sono le aste che arrivano dopo.
create or replace function segna_zona_vista(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare v_cliente bigint := mio_cliente_obbligatorio();
begin
  update zone_seguite set vista_il = now() where id = p_id and cliente_id = v_cliente and creata_da = 'cliente';
end $$;

-- ───────────────────────── Analisi della perizia (fino a 3) ─────────────────────────
-- Il cliente la chiede; lo staff rivede la bozza e la rende 'pronta'. Quelle chiuse come
-- 'non_disponibile' (perizia mancante o illeggibile) non contano nel tetto.
create or replace function richiedi_analisi(p_id_annuncio bigint)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_cliente bigint := mio_cliente_obbligatorio(); v_id bigint;
begin
  if not exists (select 1 from aste where id_annuncio = p_id_annuncio) then
    raise exception 'Asta non trovata.' using errcode = '22023';
  end if;
  select id into v_id from analisi_perizie where cliente_id = v_cliente and id_annuncio = p_id_annuncio;
  if v_id is not null then return v_id; end if; -- già chiesta
  if (select count(*) from analisi_perizie where cliente_id = v_cliente and stato <> 'non_disponibile') >= 3 then
    raise exception 'Hai già chiesto 3 analisi: per altre aste richiedi una consulenza.' using errcode = '54000';
  end if;
  insert into analisi_perizie (cliente_id, id_annuncio) values (v_cliente, p_id_annuncio) returning id into v_id;
  return v_id;
end $$;

revoke execute on function mio_cliente_id(), mio_cliente_obbligatorio(), telefono_valido(text),
  completa_registrazione(text, text, text, boolean, boolean, text), aggiorna_miei_dati(text, text, text),
  imposta_consenso_marketing(boolean), invia_richiesta(text, bigint, text),
  segui_asta(bigint), smetti_di_seguire_asta(bigint),
  segui_zona(text, int, text), segui_zona_per_nome(text, text, text), smetti_di_seguire_zona(bigint), segna_zona_vista(bigint),
  richiedi_analisi(bigint) from public, anon;
grant execute on function mio_cliente_id(), mio_cliente_obbligatorio(), telefono_valido(text),
  completa_registrazione(text, text, text, boolean, boolean, text), aggiorna_miei_dati(text, text, text),
  imposta_consenso_marketing(boolean), invia_richiesta(text, bigint, text),
  segui_asta(bigint), smetti_di_seguire_asta(bigint),
  segui_zona(text, int, text), segui_zona_per_nome(text, text, text), smetti_di_seguire_zona(bigint), segna_zona_vista(bigint),
  richiedi_analisi(bigint) to authenticated;

-- ───────────────────────── Viste del cliente ─────────────────────────
-- NON sono security_invoker, di proposito: leggono le tabelle con i permessi di chi le ha create
-- (la RLS non le ferma) e mostrano solo le righe di auth.uid(). È l'unica via di lettura del cliente.
-- Dell'asta espongono solo dati pubblici: niente raw_*, custodi, delegati.

create or replace view mio_profilo with (security_barrier = true) as
select id, nome, cognome, email, telefono, consenso_privacy, consenso_marketing, versione_informativa, creato_il
from clienti where utente_id = auth.uid();

create or replace view mie_richieste with (security_barrier = true) as
select r.id, r.tipo, r.id_annuncio, r.messaggio, r.stato, r.creato_il
from richieste r where r.cliente_id = mio_cliente_id();

-- Le aste che seguo, con lo stato di oggi e cosa è cambiato da quando le seguo.
create or replace view mie_aste_seguite with (security_barrier = true) as
select s.id_annuncio, s.creato_il as seguita_dal,
       a.categoria, a.tipologie_pvp, a.comune, a.sigla_provincia, a.tribunale, a.procedura, a.anno_procedura,
       a.numero_lotto, a.prezzo_base, a.offerta_minima, a.data_ora_vendita, a.stato, a.link_pvp,
       s.prezzo_base_iniziale, s.offerta_minima_iniziale, s.data_vendita_iniziale, s.stato_iniziale,
       (a.prezzo_base is distinct from s.prezzo_base_iniziale
         or a.offerta_minima is distinct from s.offerta_minima_iniziale) as prezzo_cambiato,
       a.data_ora_vendita is distinct from s.data_vendita_iniziale as data_cambiata,
       a.stato is distinct from s.stato_iniziale as stato_cambiato
from aste_seguite s join aste a on a.id_annuncio = s.id_annuncio
where s.cliente_id = mio_cliente_id() and s.creata_da = 'cliente';

-- Le zone che seguo, con quante aste in corso ci sono e quante sono arrivate dall'ultima visita.
create or replace view mie_zone_seguite with (security_barrier = true) as
select z.id, z.sigla_provincia, pr.nome as provincia, z.cod_comune, c.nome as comune, z.categoria, z.creato_il, z.vista_il,
       n.in_corso, n.nuove
from zone_seguite z
join province pr on pr.sigla = z.sigla_provincia
left join comuni c on c.cod_istat = z.cod_comune
cross join lateral (
  select count(*)::int as in_corso, (count(*) filter (where a.creato_il > z.vista_il))::int as nuove
  from aste a
  where a.stato = 'in_corso' and a.sigla_provincia = z.sigla_provincia
    and (z.cod_comune is null or a.cod_comune = z.cod_comune)
    and (z.categoria is null or a.categoria = z.categoria)
) n
where z.cliente_id = mio_cliente_id() and z.creata_da = 'cliente';

-- Le analisi che ho chiesto: il testo compare solo quando lo staff l'ha resa 'pronta'.
create or replace view mie_analisi with (security_barrier = true) as
select p.id, p.id_annuncio, p.stato, p.richiesta_il, p.pronta_il,
       case when p.stato = 'pronta' then p.occupazione end   as occupazione,
       case when p.stato = 'pronta' then p.difformita end    as difformita,
       case when p.stato = 'pronta' then p.stima end         as stima,
       case when p.stato = 'pronta' then p.vincoli_spese end as vincoli_spese
from analisi_perizie p where p.cliente_id = mio_cliente_id();

-- Le aste che lo staff mi ha proposto (clienti con mandato): solo gli abbinamenti 'proposta'.
create or replace view mie_aste_proposte with (security_barrier = true) as
select r.nome as ricerca, b.id_annuncio, b.proposta_il,
       a.categoria, a.tipologie_pvp, a.comune, a.sigla_provincia, a.prezzo_base, a.offerta_minima,
       a.data_ora_vendita, a.stato, a.link_pvp
from abbinamenti b
join ricerche r on r.id = b.ricerca_id
join aste a on a.id_annuncio = b.id_annuncio
where r.cliente_id = mio_cliente_id() and b.stato = 'proposta';

revoke all on mio_profilo, mie_richieste, mie_aste_seguite, mie_zone_seguite, mie_analisi, mie_aste_proposte
  from public, anon, authenticated;
grant select on mio_profilo, mie_richieste, mie_aste_seguite, mie_zone_seguite, mie_analisi, mie_aste_proposte
  to authenticated;

-- ───────────────────────── Viste per lo staff (area gestione) ─────────────────────────
-- security_invoker: rispettano le regole di chi le legge (lo staff vede, gli altri no).
create or replace view gestione_richieste with (security_invoker = true) as
select r.*, cl.nome as cliente_nome, cl.cognome as cliente_cognome, cl.email as cliente_email,
       cl.telefono as cliente_telefono, cl.consenso_marketing is not null as cliente_marketing,
       a.tipologie_pvp, a.categoria, a.comune, a.sigla_provincia, a.link_pvp
from richieste r
join clienti cl on cl.id = r.cliente_id
left join aste a on a.id_annuncio = r.id_annuncio;

create or replace view gestione_analisi with (security_invoker = true) as
select p.*, cl.nome as cliente_nome, cl.cognome as cliente_cognome, cl.email as cliente_email, cl.telefono as cliente_telefono,
       a.tipologie_pvp, a.categoria, a.comune, a.sigla_provincia, a.tribunale, a.procedura, a.anno_procedura, a.link_pvp,
       a.prezzo_base, a.offerta_minima,
       c.id_annuncio is not null as perizia_letta, c.stato_occupazione as occupazione_perizia, c.abusi as abusi_perizia,
       c.dati as scheda_perizia   -- la scheda già letta dal motore: da qui la bozza immediata per lo staff
from analisi_perizie p
join clienti cl on cl.id = p.cliente_id
join aste a on a.id_annuncio = p.id_annuncio
left join caratteristiche c on c.id_annuncio = p.id_annuncio and c.esito = 'ok';

create or replace view gestione_mandati with (security_invoker = true) as
select m.*, cl.nome as cliente_nome, cl.cognome as cliente_cognome, cl.email as cliente_email, cl.telefono as cliente_telefono
from mandati m join clienti cl on cl.id = m.cliente_id;

revoke all on gestione_richieste, gestione_analisi, gestione_mandati from public, anon, authenticated;
grant select on gestione_richieste, gestione_analisi, gestione_mandati to authenticated;
