-- Fase 2, passo 3 — area gestione (PIANO-RICERCHE-CLIENTI.md, sezioni 3 e 4).
-- Attiva le regole di accesso per lo STAFF: chi entra da /gestione con email e password e ha
-- ruolo 'staff' in `profili`. Le regole per i clienti (area clienti) sono il passo 5: qui NON
-- ci sono. Chi non è staff — chiave pubblica senza accesso, o utente con accesso ma senza ruolo
-- staff — continua a non vedere nulla.

-- ───────────────────────── Chi è staff ─────────────────────────
-- Vero se l'utente che ha fatto l'accesso ha ruolo 'staff'. `profili` si scrive solo dal
-- database (nessuna regola di scrittura): dal sito non ci si può promuovere da soli.
create or replace function e_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profili where id = auth.uid() and ruolo = 'staff')
$$;
revoke execute on function e_staff() from public, anon;
grant execute on function e_staff() to authenticated;

-- ───────────────────────── Permessi sulle tabelle ─────────────────────────
-- Supabase, di suo, concede tutto ad `anon` e `authenticated` su ogni tabella nuova e lascia
-- alla RLS il compito di chiudere. Qui i permessi si mettono a mano, il minimo che serve:
-- due chiusure invece di una.
revoke all on profili, clienti, ricerche, abbinamenti, email_clienti from public, anon, authenticated;
grant select on profili to authenticated;
grant select, insert, update, delete on clienti, ricerche, abbinamenti, email_clienti to authenticated;
grant usage on sequence clienti_id_seq, ricerche_id_seq, email_clienti_id_seq to authenticated;
-- in sola lettura: le aste da mostrare, la zona da scegliere, l'ora dell'ultima raccolta
grant select on aste, caratteristiche, province, comuni, esecuzioni to authenticated;

-- ───────────────────────── Regole (RLS) ─────────────────────────
-- staff: legge e scrive clienti, ricerche, abbinamenti, bozze email
create policy staff_tutto on clienti       for all to authenticated using (e_staff()) with check (e_staff());
create policy staff_tutto on ricerche      for all to authenticated using (e_staff()) with check (e_staff());
create policy staff_tutto on abbinamenti   for all to authenticated using (e_staff()) with check (e_staff());
create policy staff_tutto on email_clienti for all to authenticated using (e_staff()) with check (e_staff());
-- profili: lo staff li legge tutti ("seguito da"); ognuno legge il proprio (per sapere che ruolo ha)
create policy staff_legge on profili for select to authenticated using (e_staff() or id = auth.uid());
-- staff: legge soltanto
create policy staff_legge on aste            for select to authenticated using (e_staff());
create policy staff_legge on caratteristiche for select to authenticated using (e_staff());
create policy staff_legge on province        for select to authenticated using (e_staff());
create policy staff_legge on comuni          for select to authenticated using (e_staff());
create policy staff_legge on esecuzioni      for select to authenticated using (e_staff());

-- ───────────────────────── trova_abbinamenti con controllo sul ruolo ─────────────────────────
-- La funzione della 0005 diventa interna: resta non eseguibile da chi arriva dal sito.
-- `trova_abbinamenti` ora è un involucro che prima controlla chi chiama:
--  • il motore notturno (collegamento diretto al database, nessun utente) → passa, come prima;
--  • lo staff dall'area gestione → passa;
--  • chiunque altro arrivi dal sito → errore.
-- `trova_abbinamenti_tutte` (0005) la chiama per nome: continua a funzionare senza modifiche.
alter function trova_abbinamenti(bigint, bigint[]) rename to trova_abbinamenti_interna;

-- Vero se la chiamata NON arriva dal sito: collegamento diretto al database (nessun ruolo nella
-- richiesta) oppure chiave di servizio.
create or replace function chiamata_interna()
returns boolean language sql stable as $$
  select coalesce(auth.role(), '') in ('', 'service_role')
$$;
revoke execute on function chiamata_interna() from public, anon;
grant execute on function chiamata_interna() to authenticated;

create or replace function trova_abbinamenti(p_ricerca bigint, p_aste bigint[] default null)
returns int
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (chiamata_interna() or e_staff()) then
    raise exception 'trova_abbinamenti: riservata allo staff' using errcode = '42501';
  end if;
  return trova_abbinamenti_interna(p_ricerca, p_aste);
end $$;
revoke execute on function trova_abbinamenti(bigint, bigint[]) from public, anon;
grant execute on function trova_abbinamenti(bigint, bigint[]) to authenticated;
revoke execute on function trova_abbinamenti_interna(bigint, bigint[]) from public, anon, authenticated;

-- ───────────────────────── Viste per l'area gestione ─────────────────────────
-- security_invoker: la vista rispetta le regole di chi la legge (lo staff vede, gli altri no).

-- Abbinamento + ricerca + cliente + dati dell'asta (senza raw_*, senza custodi e delegati).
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
       c.stato_occupazione as occupazione_perizia
from abbinamenti b
join ricerche r on r.id = b.ricerca_id
join clienti cl on cl.id = r.cliente_id
join aste a on a.id_annuncio = b.id_annuncio
left join caratteristiche c on c.id_annuncio = b.id_annuncio and c.esito = 'ok';

-- Clienti con i conteggi per l'elenco. "Nuove" = da valutare: abbinamenti ancora 'nuova'
-- di ricerche attive.
create or replace view gestione_clienti with (security_invoker = true) as
select cl.*,
       (select count(*)::int from ricerche r where r.cliente_id = cl.id and r.attiva) as ricerche_attive,
       (select count(*)::int from abbinamenti b join ricerche r on r.id = b.ricerca_id
         where r.cliente_id = cl.id and r.attiva and b.stato = 'nuova') as aste_nuove,
       (select count(*)::int from abbinamenti b join ricerche r on r.id = b.ricerca_id
         where r.cliente_id = cl.id and b.stato = 'proposta') as aste_proposte
from clienti cl;

-- Ricerche con i conteggi delle aste compatibili, per stato.
create or replace view gestione_ricerche with (security_invoker = true) as
select r.*,
       (select count(*)::int from abbinamenti b where b.ricerca_id = r.id and b.stato = 'nuova' and b.completo) as nuove_complete,
       (select count(*)::int from abbinamenti b where b.ricerca_id = r.id and b.stato = 'nuova' and not b.completo) as nuove_da_verificare,
       (select count(*)::int from abbinamenti b where b.ricerca_id = r.id and b.stato = 'proposta') as proposte,
       (select count(*)::int from abbinamenti b where b.ricerca_id = r.id and b.stato = 'scartata') as scartate
from ricerche r;

revoke all on gestione_abbinamenti, gestione_clienti, gestione_ricerche from public, anon, authenticated;
grant select on gestione_abbinamenti, gestione_clienti, gestione_ricerche to authenticated;
