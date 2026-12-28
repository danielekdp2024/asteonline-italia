import json, psycopg, sys
from servizio.coda import url_database
ids=[4629899,4648356,4649762,4651214,4660983,4661940,4665740,4667120,4667569,4669930,4669976,4669983,4671842,4673206,4674701,4676809,
     4643400,4643441,4647069,4647102,4647115, 4656693,4659864,4660616, 4671688]
with psycopg.connect(url_database(), prepare_threshold=None, connect_timeout=20) as c:
    c.execute("set default_transaction_read_only = on")
    out={}
    for a in ids:
        r=c.execute("select comune, sigla_provincia, stato, data_ora_vendita::text, tipologia from aste where id_annuncio=%s",(a,)).fetchone() if False else None
        al=c.execute("select id_allegato,tipo,nome_file,dimensione,link_pvp,drive_file_id from allegati where id_annuncio=%s order by id_allegato",(a,)).fetchall()
        im=c.execute("select ordine,fonte,tipo,drive_file_id from immagini where id_annuncio=%s order by ordine",(a,)).fetchall()
        out[a]={"allegati":[list(x) for x in al],"immagini":[list(x) for x in im]}
    cols=c.execute("select column_name from information_schema.columns where table_name='aste'").fetchall()
    print([x[0] for x in cols])
json.dump(out,open("q25.json","w"),default=str,indent=1)
for a,v in out.items():
    print(a, len(v["immagini"]), [ (x[1],x[2][:40],x[3]) for x in v["allegati"]])
