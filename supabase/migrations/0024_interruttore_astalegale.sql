-- Interruttore unico e turno comune per astalegale.net (Daniele, 17/12/2026).
--
-- Contratto astalegale.net PRO: copre l'acquisizione e la pubblicazione delle foto. Si entra SOLO con la sessione PRO
-- (profilo Chrome dedicato del servizio sul Mac mini), mai in modo anonimo.
--
-- 1. INTERRUTTORE: riga 'astalegale.net' di portali_esterni. Parte SPENTA. Conta solo questa riga, e vale per tutto
--    ciò che usa astalegale (oggi le foto, npm run foto:astalegale). Si spegne anche da sola al primo blocco,
--    captcha o avviso di uso eccessivo.
--      accendere: update portali_esterni set acceso = true,  motivo = 'acceso da Daniele', cambiato_il = now() where portale = 'astalegale.net';
--      spegnere:  update portali_esterni set acceso = false, motivo = 'spento da Daniele', cambiato_il = now() where portale = 'astalegale.net';
--    (oppure dal Mac: npm run portale -- stato|accendi|spegni astalegale.net)
--
-- 2. TURNO COMUNE: prima di ogni richiesta si chiama portale_turno(portale, pausa) dentro una transazione. Il lucchetto
--    (pg_advisory_xact_lock) resta preso fino a richiesta finita e dice quanto aspettare perché tra due richieste ci
--    siano almeno `pausa` secondi. Dopo la richiesta: portale_fatto(portale). Una sola richiesta alla volta in tutto il sistema.
--
-- Stessa tabella e stesse funzioni della 0023 (PR #102, non unita): qui tutto è idempotente, quindi le due migrazioni
-- possono convivere in qualsiasi ordine. Questa NON inserisce la riga di Aste Giudiziarie.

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
  ('astalegale.net', false, 'spento di default: lo accende Daniele (contratto PRO, foto)')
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

-- spegnimento automatico al primo blocco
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
