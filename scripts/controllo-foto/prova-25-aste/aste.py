import json, psycopg
from servizio.coda import url_database
ids=list(json.load(open('/private/tmp/claude-501/s/179509516117/scratchpad/p26/q25.json')))
with psycopg.connect(url_database(), prepare_threshold=None, connect_timeout=20) as c:
    c.execute("set default_transaction_read_only = on")
    r=c.execute("select id_annuncio, link_pvp, categoria, tipologie_pvp::text, comune, sigla_provincia, data_ora_vendita::date::text, stato from aste where id_annuncio = any(%s)",([int(i) for i in ids],)).fetchall()
json.dump({str(x[0]):x[1:] for x in r},open('/private/tmp/claude-501/s/179509516117/scratchpad/p26/aste.json','w'),indent=1)
for x in r: print(x)
