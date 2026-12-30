import json,sys,os
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image
from strutture import strutture_perse
R=os.path.expanduser("~/Library/Application Support/AsteControlloFoto/prova_difficili")
def lj(p): return [json.loads(l) for l in open(p)] if os.path.exists(p) else []
out={}
for g in sys.argv[1:]:
    B=f"{R}/{g}"
    for n in "123":
        for p in lj(f"{B}/passo{n}.jsonl"):
            z=p.get("zone_marchi") or []
            if not z: continue
            i=p["id"]; nf=i.replace("/","_").replace("#","_r")
            o=f"{B}/ritagli/{nf}.jpg" if "#" in i else f"{B}/prima/{nf}.jpg"
            d=f"{B}/dopo{n}/{nf}.jpg"
            if not os.path.exists(d): continue
            a=np.array(Image.open(o).convert("RGB")); b=np.array(Image.open(d).convert("RGB"))
            if a.shape!=b.shape: continue
            s=strutture_perse(a,b,z)
            out[f"{g}|{n}|{i}"]=s
            if s: print(g,n,i,len(s),s[:3])
json.dump(out,open("strutture_esito.json","w"))
print("controllate",len(out),"con linee perse",sum(1 for v in out.values() if v))
