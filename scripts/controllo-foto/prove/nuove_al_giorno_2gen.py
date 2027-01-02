"""Quante foto nuove al giorno entrerebbero nella coda A (Daniele, 2/1/2027 sera, punto 7). Database in sola lettura.
Per le aste create ogni giorno negli ultimi 21 giorni: foto PVP su Drive che servono (8 per asta, 3 per terreni e box),
solo categorie e aste che la coda prende (in vendita, vendita futura). Le immagini non hanno data: vale la data di
creazione dell'asta. Uso (da ~/asteonline-abbinamento-lavori, PYTHONPATH=.): nuove_al_giorno_2gen.py"""
import psycopg
from servizio.coda import url_database

SQL = """
with f as (
  select a.id_annuncio, (a.creato_il at time zone 'Europe/Rome')::date giorno, a.categoria,
         count(*) filter (where i.fonte = 'pvp' and i.drive_file_id is not null) n,
         bool_or(a.stato = 'in_corso' and a.stato_annuncio_pvp is distinct from 'C') in_vendita,
         min(a.data_ora_vendita) vendita
    from aste a left join immagini i on i.id_annuncio = a.id_annuncio
   where a.creato_il >= now() - interval '21 days'
   group by 1, 2, 3)
select giorno, count(*) aste, count(*) filter (where n > 0) con_foto,
       sum(least(n, case when categoria in ('terreni', 'box') then 3 else 8 end))
         filter (where in_vendita and categoria not in ('beni_mobili', 'crediti_societa')
                 and vendita >= now()) foto_in_coda,
       sum(least(n, 8)) filter (where in_vendita and categoria = 'residenziale' and vendita >= now()) residenziali
  from f group by 1 order by 1"""
with psycopg.connect(url_database()) as c:
    c.read_only = True
    rr = c.execute(SQL).fetchall()
for r in rr:
    print(*r)
v = [r[3] or 0 for r in rr[:-1]]          # l'ultimo giorno può essere a metà
print("media al giorno (giorni interi):", round(sum(v) / max(1, len(v)), 1), "su", len(v), "giorni")
