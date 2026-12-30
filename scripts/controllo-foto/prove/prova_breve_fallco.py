"""Prova breve della riga Fallco intera (30/12 sera): prepara i ritagli PRIMA/DOPO per zoom_v4.mts.

- 4658261/32206 con i DOPO vecchi dei giri 2 e 3 e le zone nuove (riga intera): atteso resta true;
- 4658261/32206 con il DOPO nuovo (prova gratis, giro 3, primo tentativo): atteso resta false;
- le cinque foto pulite della prova breve di prima: si riusano i loro ritagli (atteso false).

uso: python prova_breve_fallco.py <cartella_correzione_v4> <cartella_prova_breve>
"""
import json
import os
import sys

sys.path.insert(0, sys.argv[1])
import correzione_v4 as V  # noqa: E402

BASE = os.path.expanduser("~/Library/Application Support/AsteControlloFoto/prova_difficili")
OUT = sys.argv[2]
os.makedirs(f"{OUT}/img", exist_ok=True)
gratis = json.load(open(f"{BASE}/prova_gratis_fallco/esito.json"))
zone = {(r["giro"], r["id"], r["tentativo"]): r["zone"] for r in gratis}
ID = "4658261/32206"
prima = V.C.carica(f"{BASE}/prova5_giro3/prima/4658261_32206.jpg")
H, W = prima.shape[:2]
lista, attesi = [], {}


def aggiungi(nome, dopo_path, zz, atteso):
    dopo = V.C.carica(dopo_path)
    for j, R in enumerate(V.gruppi_zone(zz, H, W)):
        p1, p2 = f"{OUT}/img/{nome}_m{j}_prima.jpg", f"{OUT}/img/{nome}_m{j}_dopo.jpg"
        V._salva_ingrandito(prima, R, p1)
        V._salva_ingrandito(dopo, R, p2)
        lista.append({"chiave": f"{nome}|{ID}|m{j}", "tipo": "marchio", "img": p1, "img2": p2})
    attesi[f"{nome}|{ID}"] = atteso


# DOPO vecchi: la copia approvata nei giri 2 e 3 (secondo tentativo, dopo2) con le zone nuove del secondo tentativo
for g in ("prova3_giro2", "prova5_giro3"):
    d = {x["id"]: x for x in V.leggi_jsonl(f"{BASE}/{g}/decisioni.jsonl")}[ID]
    aggiungi(f"vecchio_{g}", f"{BASE}/{g}/{d['copia']}", zone[(g, ID, 2)], True)
# DOPO nuovo
aggiungi("nuovo_giro3", f"{BASE}/prova_gratis_fallco/prova5_giro3_4658261_32206_t1.jpg", zone[("prova5_giro3", ID, 1)], False)
# le cinque pulite di prima
vecchia = json.load(open(f"{BASE}/prova_breve_zoom/lista.json"))
va = json.load(open(f"{BASE}/prova_breve_zoom/attesi.json"))
for x in vecchia:
    k = "|".join(x["chiave"].split("|")[:2])
    if va.get(k) is False:
        lista.append(x)
        attesi[k] = False
json.dump(lista, open(f"{OUT}/lista.json", "w"), indent=0, ensure_ascii=False)
json.dump(attesi, open(f"{OUT}/attesi.json", "w"), indent=1)
print(len(lista), "ritagli;", attesi)
