"""Soglia dei visi (Daniele, 2/1/2027 ore 09:12, punto 2c): visi troppo piccoli per riconoscere la persona non si
toccano. Apple Vision su tutte le foto e i ritagli delle prove (senza doppioni), poi un foglio con i visi in ordine di
larghezza, ingranditi, per guardarli. Uso: python misura_soglia_visi.py <cartella correzione> <uscita>"""
import glob, hashlib, json, os, sys
sys.path.insert(0, sys.argv[1])
import numpy as np
from PIL import Image, ImageDraw
import rilevatori as R, correzione_v4 as V

BASE = os.path.expanduser("~/Library/Application Support/AsteControlloFoto/prova_difficili")
OUT = sys.argv[2]
os.makedirs(OUT, exist_ok=True)
visti, facce = set(), []
for p in sorted(glob.glob(f"{BASE}/*/prima/*.jpg") + glob.glob(f"{BASE}/*/ritagli/*.jpg")):
    k = os.path.basename(p)
    if k in visti:
        continue
    visti.add(k)
    try:
        a = V.C.carica(p)
        for v in R.volti(a):
            x, y, w, h = v["box"]
            facce.append({"path": p, "box": [round(x), round(y), round(w), round(h)], "conf": round(float(v.get("conf", 0)), 2)})
    except Exception as err:          # noqa: BLE001
        print("errore", k, err)
json.dump(facce, open(f"{OUT}/visi.json", "w"), indent=0)
print(len(visti), "foto,", len(facce), "visi")
