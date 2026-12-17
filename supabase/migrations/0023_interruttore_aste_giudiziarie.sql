-- Interruttore unico e turno comune per i siti di pubblicità esterni (Daniele, 17/12/2026).
--
-- 1. INTERRUTTORE: una riga per portale. Per Aste Giudiziarie (foto del giro foto:ag E perizie del servizio sul Mac mini)
--    conta SOLO questa riga: acceso = false spegne tutto insieme. Si spegne anche da sola al primo blocco (403/429, verifica).
--      spegnere:   update portali_esterni set acceso = false, motivo = 'no alla PEC', cambiato_il = now() where portale = 'astegiudiziarie.it';
--      riaccendere: update portali_esterni set acceso = true, motivo = 'riacceso da Daniele', cambiato_il = now() where portale = 'astegiudiziarie.it';
--    (oppure dal Mac: npm run portale -- spegni|accendi|stato astegiudiziarie.it)
--
-- 2. TURNO COMUNE: prima di ogni richiesta al portale si apre una transazione e si chiama portale_turno(portale, pausa):
--    prende un lucchetto (pg_advisory_xact_lock) tenuto fino alla fine della transazione, cioè fino a richiesta finita,
--    e dice quanti secondi aspettare perché tra due richieste ci siano almeno `pausa` secondi. Dopo la richiesta si chiama
--    portale_fatto(portale) e si chiude la transazione. Così foto:ag (GitHub) e il servizio (Mac mini) non mandano
--    MAI due richieste insieme allo stesso portale.

create table if not exists portali_esterni (
  portale          text primary key,
  acceso           boolean not null default true,
  motivo           text,
  cambiato_il      timestamptz not null default now(),
  ultima_richiesta timestamptz
);
alter table portali_esterni enable row level security;   -- nessuna policy: non si legge dal sito
revoke all on portali_esterni from anon, authenticated;

insert into portali_esterni (portale, acceso, motivo) values
  ('astegiudiziarie.it', true, 'uso validato dal legale il 17/12/2026 (silenzio-assenso dopo la PEC)')
on conflict (portale) do nothing;

create or replace function portale_turno(p_portale text, p_pausa_s numeric default 6)
returns table (acceso boolean, attesa_s numeric)
language plpgsql
as $$
declare
  r portali_esterni%rowtype;
begin
  perform pg_advisory_xact_lock(hashtext('portale_turno:' || p_portale));
  select * into r from portali_esterni where portale = p_portale;
  if not found then
    return query select false, 0::numeric;   -- portale sconosciuto = spento
    return;
  end if;
  return query select r.acceso,
    greatest(0, p_pausa_s - coalesce(extract(epoch from clock_timestamp() - r.ultima_richiesta), p_pausa_s))::numeric;
end;
$$;

create or replace function portale_fatto(p_portale text)
returns void
language sql
as $$
  update portali_esterni set ultima_richiesta = clock_timestamp() where portale = p_portale;
$$;

-- spegnimento automatico al primo blocco (chiamato da foto:ag e dal servizio)
create or replace function portale_spegni(p_portale text, p_motivo text)
returns void
language sql
as $$
  update portali_esterni set acceso = false, motivo = left(p_motivo, 300), cambiato_il = now()
  where portale = p_portale and acceso;
$$;

revoke all on function portale_turno(text, numeric) from public, anon, authenticated;
revoke all on function portale_fatto(text) from public, anon, authenticated;
revoke all on function portale_spegni(text, text) from public, anon, authenticated;
