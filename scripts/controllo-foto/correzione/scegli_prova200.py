"""Prova grande prima di accendere la correzione (Daniele, 28/12/2026, punto 9): 200 foto MAI VISTE (QUANTE=…), scelte a caso
tra le foto PVP della galleria (prime 8) delle aste in vendita. Escluse le foto già passate da una prova precedente
(appartamenti/haiku_appartamenti.jsonl) e quelle dell'elenco delle escluse (immagini Google). Database in sola lettura.
Uso (da ~/asteonline-abbinamento, PYTHONPATH=.): scegli_prova200.py <cartella_uscita> [seme]"""
import json, os, sys
import psycopg
from servizio.coda import url_database

out = sys.argv[1]
seme = float(sys.argv[2]) if len(sys.argv) > 2 else 0.2812
B = os.path.expanduser("~/Library/Application Support/AsteControlloFoto")
viste = {json.loads(l)["id"] for l in open(f"{B}/appartamenti/haiku_appartamenti.jsonl")}
import glob
for f in glob.glob(f"{B}/*/lista.json"):          # ogni prova precedente (v3, prova 200 del 28/12, 67 rifatte…)
    viste |= {x["id"] for x in json.load(open(f))}
QUANTE = int(os.environ.get("QUANTE", 200))
GRUPPO = os.environ.get("GRUPPO")
with psycopg.connect(url_database()) as c:
    c.execute("set default_transaction_read_only = on")
    cur = c.cursor()
    cur.execute("select setseed(%s)", (seme,))
    cur.execute("""
      with g as (
        select i.id, i.id_annuncio, i.ordine, i.drive_file_id, a.categoria, a.comune, a.sigla_provincia,
               row_number() over (partition by i.id_annuncio order by i.ordine) n
          from immagini i join aste a on a.id_annuncio = i.id_annuncio
         where i.fonte = 'pvp' and i.drive_file_id is not null and a.stato = 'in_corso' and a.dettaglio_completo
           and a.categoria not in ('beni_mobili', 'crediti_societa')
           and a.data_ora_vendita >= (now() at time zone 'Europe/Rome'))
      select * from g where n <= 8 order by random() limit 1500""")
    righe = cur.fetchall()
esc = {l.split("#")[0].strip() for l in open(os.path.expanduser("~/asteonline-italia-foto-google/elenchi/foto-escluse.txt")) if l.strip() and not l.startswith("#")}
lista = []
for (idimg, asta, ordine, fid, cat, comune, prov, n) in righe:
    i = f"{asta}/{n:02d}"
    if i in viste or fid in esc:
        continue
    lista.append({"id": i, "id_img": idimg, "asta": asta, "n": n, "drive_file_id": fid, "categoria": cat, "comune": comune,
                  "prov": prov, "gruppo": GRUPPO or cat, "path": f"{out}/originali/{asta}_{n:02d}.jpg"})
    if len(lista) == QUANTE:
        break
json.dump(lista, open(f"{out}/lista.json", "w"), indent=0)
import collections
print(len(lista), "foto,", len({x["asta"] for x in lista}), "aste", collections.Counter(x["categoria"] for x in lista))
