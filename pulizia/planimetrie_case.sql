-- Planimetrie per il Dossier: SOLO CASE (Daniele, 31/12/2026). Sola lettura.
-- Le aste di immobili residenziali ancora in vendita, prima quelle con il termine delle offerte più vicino, ma non
-- quelle che scadono entro 5 giorni (il Dossier non farebbe in tempo a servire). Le aste senza termine vanno in coda.
-- Il risultato (numero<TAB>comune, in quest'ordine) è l'elenco per:
--     python pulizia/planimetrie_dossier.py --elenco case.tsv --comuni case.tsv
select a.id_annuncio as asta, a.comune, a.sigla_provincia as prov, a.regione, to_char(a.termine_offerte, 'YYYY-MM-DD') as termine
from aste a
where a.categoria = 'residenziale'
  and a.stato = 'in_corso' and a.stato_annuncio_pvp is distinct from 'C'
  and (a.termine_offerte is null or a.termine_offerte > now() + interval '5 days')
order by a.termine_offerte asc nulls last, a.id_annuncio;

-- Gli allegati di quelle aste, per la prima pulizia: da questo elenco «planimetrie_pvp_tutte.py --scegli» tiene quelli
-- che dal nome sono planimetrie (colonne: id, asta, prov, regione, drive, ext, nome).
select l.id_allegato as id, l.id_annuncio as asta, a.sigla_provincia as prov, a.regione, l.drive_file_id as drive,
       lower(substring(l.nome_file from '\.([A-Za-z0-9]{2,5})$')) as ext, l.nome_file as nome
from allegati l join aste a on a.id_annuncio = l.id_annuncio
where a.categoria = 'residenziale'
  and a.stato = 'in_corso' and a.stato_annuncio_pvp is distinct from 'C'
  and (a.termine_offerte is null or a.termine_offerte > now() + interval '5 days')
  and l.drive_file_id is not null
order by a.termine_offerte asc nulls last, l.id_annuncio, l.id_allegato
