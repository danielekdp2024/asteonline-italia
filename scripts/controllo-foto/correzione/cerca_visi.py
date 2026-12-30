"""Cerca visi (gratis, Apple Vision) nelle foto ORIGINALI già scaricate in locale dalle prove precedenti.
Serve a scegliere foto di prova con visi; non scrive nulla altrove.
Uso: python cerca_visi.py <uscita.jsonl>   (riprende da dove si era fermato)
"""
import glob
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import correzione as C  # noqa: E402

BASE = os.path.expanduser("~/Library/Application Support/AsteControlloFoto")
out = sys.argv[1]
fatti = set()
if os.path.exists(out):
    fatti = {json.loads(l)["nome"] for l in open(out)}
visti = {}
for pat in ("*/originali/*", "*/*/originali/*", "*/*/*/originali/*", "appartamenti/foto/*"):
    for p in glob.glob(f"{BASE}/{pat}"):
        if p.lower().endswith((".jpg", ".jpeg", ".png")) and "/persone/" not in p:
            visti.setdefault(os.path.basename(p), p)
with open(out, "a") as fo:
    for nome, p in sorted(visti.items()):
        if nome in fatti:
            continue
        r = {"nome": nome, "path": p}
        try:
            a = C.carica(p)
            volti, corpi, _, _ = C.vision(a)
            r.update(lato=max(a.shape[:2]), volti=[v["box"] for v in volti], corpi=len(corpi) if hasattr(corpi, "__len__") else int(corpi))
        except Exception as e:  # noqa: BLE001
            r["errore"] = str(e)[:120]
        fo.write(json.dumps(r) + "\n")
        fo.flush()
print("fatto", len(visti))
