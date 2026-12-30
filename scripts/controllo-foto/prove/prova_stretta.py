import json,os,sys
sys.path.insert(0,os.path.expanduser("~/asteonline-italia-prova21/scripts/controllo-foto/correzione"))
import numpy as np
from PIL import Image
import correzione_v4 as V, rilevatori as R, correzione as C
B=os.path.expanduser("~/Library/Application Support/AsteControlloFoto/prova_difficili/prova5_giro3")
E={json.loads(l)["id"]:json.loads(l)["esito"] for l in open(f"{B}/controllo_prima.jsonl")}
R1={json.loads(l)["id"]:json.loads(l)["esito"] for l in open(f"{B}/ricontrollo1.jsonl")}
out={}
for i in sys.argv[1:]:
    nf=V.nome_f(i); a=C.carica(f"{B}/prima/{nf}.jpg"); e=E[i]
    loc={"vietata":[], "volti":[], "targhe":[], "targhe_rilevatore":[]}
    loc["vietata"]=R.rileva(a)["vietata"]
    eb=dict(e)
    for k in ("marchi","persone","targhe","nomi"): eb[k]=(e.get(k) or [])+((R1.get(i) or {}).get(k) or [])
    for nome,larga,stretta,ee in (("normale",False,False,e),("larga",True,False,eb),("stretta",True,True,eb)):
        st=[]; b,fatto,_,z=V.correggi(a,ee,larga=larga,locali=loc,stretta=stretta,strutture=st)
        Image.fromarray(b).save(f"porte/{nf}_{nome}.jpg",quality=92)
        out[f"{i}|{nome}"]=len(st); print(i,nome,len(st),[f for f in fatto if "LaMa" in f or "scritta" in f][:3],flush=True)
