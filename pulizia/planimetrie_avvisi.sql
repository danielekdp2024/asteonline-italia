-- Planimetrie per il Dossier: QUALE CASA È IN VENDITA (Daniele, 01/01/2027). Sola lettura.
-- Per le aste di immobili residenziali ancora in vendita (lo stesso filtro di planimetrie_case.sql, nello stesso
-- ordine): che cosa dice l'avviso dell'immobile. Il risultato, salvato in JSON (una lista di righe), è l'ingresso di
--     python pulizia/planimetrie_avvisi.py avvisi.json > avvisi.tsv
-- che ne ricava, asta per asta, foglio/particella/subalterno, i piani della casa e se avviso e perizia concordano.
select a.id_annuncio as asta, a.comune, a.sigla_provincia as prov, to_char(a.termine_offerte, 'YYYY-MM-DD') as termine,
       a.descrizione, a.indirizzo,
       (select coalesce(jsonb_agg(jsonb_build_object('tipologia', b.tipologia, 'descrizione', b.descrizione, 'dati_catastali', b.dati_catastali)), '[]'::jsonb)
          from beni b where b.id_annuncio = a.id_annuncio) as beni,
       c.piano, c.dati->>'lotto_trovato' as lotto_trovato, c.dati->'_metodo_lotto'->>'esito' as lotto_esito
from aste a left join caratteristiche c on c.id_annuncio = a.id_annuncio
where a.categoria = 'residenziale'
  and a.stato = 'in_corso' and a.stato_annuncio_pvp is distinct from 'C'
  and (a.termine_offerte is null or a.termine_offerte > now() + interval '5 days')
order by a.termine_offerte asc nulls last, a.id_annuncio
