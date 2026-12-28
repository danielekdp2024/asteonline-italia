import json, psycopg
from servizio.coda import url_database
with psycopg.connect(url_database(), prepare_threshold=None, connect_timeout=20) as c:
    c.execute("set default_transaction_read_only = on")
    r=c.execute("select raw_dettaglio from aste where id_annuncio=4671688").fetchone()[0]
s=json.dumps(r)
import re
i=s.find('siti'); print(s[i-50:i+600])
