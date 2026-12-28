"""Taratura delle soglie dei marchi: punteggio massimo di ogni modello su foto dell'archivio con e senza marchio.
Uso: taratura_marchi.py <haiku_appartamenti.jsonl> <cartella_foto> <uscita.json> [quante_negative]"""
import glob, json, random, re, sys, time
import numpy as np
sys.path.insert(0, __file__.rsplit("/", 1)[0])
import marchi as MA
from correzione import carica

haiku, cart, usc = sys.argv[1:4]
nneg = int(sys.argv[4]) if len(sys.argv) > 4 else 150
L = [json.loads(l) for l in open(haiku)]
def f(i):
    g = glob.glob(f"{cart}/{i.replace('/', '_')}.*"); return g[0] if g else None
pos = {}
for d in L:
    e = d.get("esito") or {}
    if not e.get("marchio_o_filigrana"): continue
    n = e.get("nota", "")
    a = d["id"].split("/")[0]
    k = ("ivg_milano" if a in {"4654609", "4660274", "4674189"} else "ivg_parma_piacenza") if re.search(r"istituto vendite|\bIVG\b", n, re.I) else \
        "pbg" if "PBG" in n else "ag" if re.search(r"astegiudiz|aste giudiz", n, re.I) else None
    if k: pos.setdefault(k, []).append(d["id"])
random.seed(7)
for k in pos: pos[k] = random.sample(pos[k], min(25, len(pos[k])))
neg = [d["id"] for d in L if (d.get("esito") or {}).get("tipo_immagine") == "foto" and not d["esito"].get("marchio_o_filigrana")]
neg = random.sample(neg, nneg)
soglie0 = {k: 0.0 for k in MA.SOGLIE}
out = {"positive": {}, "negative": {}}
t = time.time()
for k, ids in pos.items():
    for i in ids:
        a = carica(f(i)); c = MA.trova(a, soglie0)
        out["positive"].setdefault(k, []).append({"id": i, **{m: max([x["punteggio"] for x in c if x["modello"] == m] or [0]) for m in MA.SOGLIE}})
for i in neg:
    a = carica(f(i)); c = MA.trova(a, soglie0)
    out["negative"].setdefault("tutte", []).append({"id": i, **{m: max([x["punteggio"] for x in c if x["modello"] == m] or [0]) for m in MA.SOGLIE}})
json.dump(out, open(usc, "w"), indent=0)
print("s", round(time.time() - t))
for m in MA.SOGLIE:
    ng = sorted(x[m] for x in out["negative"]["tutte"])
    print(m, "negative: max %.2f p99 %.2f p95 %.2f" % (ng[-1], ng[int(len(ng) * .99) - 1], ng[int(len(ng) * .95) - 1]))
    for k, v in out["positive"].items():
        s = sorted(x[m] for x in v); print("   pos", k, "min %.2f med %.2f" % (s[0], s[len(s) // 2]))
