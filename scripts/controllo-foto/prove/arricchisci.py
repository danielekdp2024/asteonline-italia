import json,sys,psycopg
from servizio.coda import url_database
C=sys.argv[1]
E=[json.loads(l) for l in open(f"{C}/esiti.jsonl")]
ids=sorted({int(e['id_img']) for e in E})
with psycopg.connect(url_database()) as c:
    c.execute("set default_transaction_read_only = on")
    r=c.execute("""select id,n,di from (select id,row_number() over (partition by id_annuncio order by ordine,id) n,
       count(*) over (partition by id_annuncio) di from immagini where id_annuncio in
       (select id_annuncio from immagini where id = any(%s))) t where id = any(%s)""",(ids,ids)).fetchall()
M={a:(n,d) for a,n,d in r}
for e in E:
    n,d=M.get(int(e['id_img']),(None,None)); e['n'],e['di']=n,d
    e['drive_link']=f"https://drive.google.com/file/d/{e['drive_file_id']}/view"
open(f"{C}/esiti.jsonl","w").write("".join(json.dumps(e,ensure_ascii=False)+"\n" for e in E)); print(C, len(E), sum(1 for e in E if e['n']))
