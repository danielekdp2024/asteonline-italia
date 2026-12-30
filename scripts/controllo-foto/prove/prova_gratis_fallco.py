"""Prova gratis della riga Fallco intera (30/12 sera): rifà la correzione delle foto Fallco della prova da 45 con le
risposte di Haiku già salvate (nessuna chiamata), primo tentativo e secondo tentativo, e salva DOPO e ritagli ingranditi
delle zone del marchio.

uso: python prova_gratis_fallco.py <cartella_correzione_v4> <uscita>
"""
import json
import os
import sys

sys.path.insert(0, sys.argv[1])
import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402
import correzione_v4 as V  # noqa: E402

BASE = os.path.expanduser("~/Library/Application Support/AsteControlloFoto/prova_difficili")
GIRI = ["prova3_giro1", "prova3_giro2", "prova5_giro3"]
OUT = sys.argv[2]
os.makedirs(OUT, exist_ok=True)
righe = []
for g in GIRI:
    cart = f"{BASE}/{g}"
    E = {d["id"]: d.get("esito") for d in V.leggi_jsonl(f"{cart}/controllo_prima.jsonl")}
    ric = [{d["id"]: d.get("esito") for d in V.leggi_jsonl(f"{cart}/ricontrollo{k}.jsonl")} for k in (1, 2)]
    for i, e in E.items():
        if not e or not any((k.get("portale") or "").lower() == "fallco" for k in e.get("marchi", [])):
            continue
        a = V.C.carica(f"{cart}/prima/{V.nome_f(i)}.jpg")
        H, W = a.shape[:2]
        for n in (1, 2):
            be = dict(e)
            if n == 2:
                for rr in ric[:1]:
                    x = rr.get(i)
                    if x:
                        for k in ("marchi", "persone", "targhe", "nomi"):
                            be[k] = (be.get(k) or []) + (x.get(k) or [])
            b, fatto, copie, zone = V.correggi(a, be, larga=(n > 1))
            nome = f"{g}_{V.nome_f(i)}_t{n}"
            Image.fromarray(b).save(f"{OUT}/{nome}.jpg", quality=92)
            zz = V.gruppi_zone(zone, H, W)
            for j, R in enumerate(zz):
                V._salva_ingrandito(b, R, f"{OUT}/{nome}_z{j}.jpg")
            righe.append({"giro": g, "id": i, "tentativo": n, "W": W, "zone": zone, "zone_zoom": zz, "fatto": fatto})
            print(g, i, n, W, zone, flush=True)
json.dump(righe, open(f"{OUT}/esito.json", "w"), indent=1, ensure_ascii=False)
