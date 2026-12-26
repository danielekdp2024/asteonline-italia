-- Salvataggio vero delle foto astalegale.net (Daniele, 19/12/2026). Numero 0027: la 0025 è della #109 (applicata),
-- la 0026 è nella #110. Tutto idempotente: si può rilanciare.
--
-- 1. immagini.tipo: 'foto' (predefinito, tutte le righe di oggi) oppure 'planimetria'. Le planimetrie non vanno mai
--    nella galleria: il sito e i conteggi «mancano foto» leggono solo tipo = 'foto'. Le planimetrie PDF NON stanno
--    qui ma in `allegati` (tipo 'PLANIM', fonte 'astalegale'), e per ora non vanno sul sito.
--
-- 2. portali_esterni, regole del lavoro di fondo (oggi solo le foto astalegale), cambiabili senza toccare il codice:
--      fascia_inizio / fascia_fine  ora di Roma in cui le foto possono girare; vuote = H24 (oggi, sito senza traffico).
--                                   Con la pubblicità: npm run portale -- fascia astalegale.net 00:00 07:00
--      tetto_giorno                 richieste al giorno al portale (8.000 per astalegale.net); vuoto = nessun tetto.
--                                   Contano TUTTE le richieste (anche quelle per i clienti), ma il tetto ferma solo le
--                                   foto: i clienti non vengono mai bloccati.
--      giorno / richieste_giorno    contatore del giorno (Roma), aggiornato da solo a ogni richiesta (trigger su
--                                   ultima_richiesta, così vale qualunque versione di portale_fatto sia installata;
--                                   chi aggiorna a mano ultima_richiesta conta una richiesta in più).
--
-- 3. portale_lavoro(portale): può partire o continuare il lavoro di fondo? (interruttore, fascia, tetto, coda clienti)

alter table immagini add column if not exists tipo text not null default 'foto';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'immagini_tipo_valido') then
    alter table immagini add constraint immagini_tipo_valido check (tipo in ('foto', 'planimetria'));
  end if;
end $$;

alter table portali_esterni add column if not exists fascia_inizio time;
alter table portali_esterni add column if not exists fascia_fine time;
alter table portali_esterni add column if not exists tetto_giorno integer check (tetto_giorno is null or tetto_giorno >= 0);
alter table portali_esterni add column if not exists giorno date;
alter table portali_esterni add column if not exists richieste_giorno integer not null default 0;

update portali_esterni set tetto_giorno = 8000 where portale = 'astalegale.net' and tetto_giorno is null;

-- contatore del giorno: ogni volta che si segna una richiesta (portale_fatto aggiorna ultima_richiesta)
create or replace function portale_conta_richiesta()
returns trigger
language plpgsql
as $$
declare
  oggi date := (now() at time zone 'Europe/Rome')::date;
begin
  -- il trigger scatta solo se l'update scrive ultima_richiesta (cioè portale_fatto): ogni volta è una richiesta
  if new.giorno is distinct from oggi then
    new.giorno := oggi;
    new.richieste_giorno := 1;
  else
    new.richieste_giorno := coalesce(new.richieste_giorno, 0) + 1;
  end if;
  return new;
end;
$$;

drop trigger if exists portale_conta_richiesta on portali_esterni;
create trigger portale_conta_richiesta before update of ultima_richiesta on portali_esterni
  for each row execute function portale_conta_richiesta();

-- Il lavoro di fondo (foto) può andare? «motivo» dice perché no. Ordine dei controlli: interruttore, fascia, tetto, clienti.
create or replace function portale_lavoro(p_portale text)
returns table (puo boolean, motivo text, richieste_oggi integer, tetto integer)
language plpgsql
as $$
declare
  r portali_esterni%rowtype;
  ora time := (now() at time zone 'Europe/Rome')::time;
  oggi date := (now() at time zone 'Europe/Rome')::date;
  fatte integer;
  dentro boolean;
begin
  select * into r from portali_esterni where portale = p_portale;
  if not found then
    return query select false, 'portale sconosciuto'::text, 0, null::integer;
    return;
  end if;
  fatte := case when r.giorno = oggi then r.richieste_giorno else 0 end;
  if not r.acceso then
    return query select false, ('interruttore spento: ' || coalesce(r.motivo, ''))::text, fatte, r.tetto_giorno;
    return;
  end if;
  if r.fascia_inizio is not null and r.fascia_fine is not null then
    dentro := case when r.fascia_inizio <= r.fascia_fine then ora >= r.fascia_inizio and ora < r.fascia_fine
                   else ora >= r.fascia_inizio or ora < r.fascia_fine end;   -- fascia a cavallo della mezzanotte
    if not dentro then
      return query select false, ('fuori fascia (' || to_char(r.fascia_inizio, 'HH24:MI') || '–' || to_char(r.fascia_fine, 'HH24:MI') || ')')::text,
        fatte, r.tetto_giorno;
      return;
    end if;
  end if;
  if r.tetto_giorno is not null and fatte >= r.tetto_giorno then
    return query select false, ('tetto del giorno raggiunto (' || fatte || ' su ' || r.tetto_giorno || ')')::text, fatte, r.tetto_giorno;
    return;
  end if;
  if exists (select 1 from richieste_annuncio where stato in ('in_coda', 'in_lettura', 'in_ricerca_perizia')) then
    return query select false, 'richieste clienti in coda: precedenza ai clienti'::text, fatte, r.tetto_giorno;
    return;
  end if;
  return query select true, 'ok'::text, fatte, r.tetto_giorno;
end;
$$;

revoke all on function portale_conta_richiesta() from public, anon, authenticated;
revoke all on function portale_lavoro(text) from public, anon, authenticated;
