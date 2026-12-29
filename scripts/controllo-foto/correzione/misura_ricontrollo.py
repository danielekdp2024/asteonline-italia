"""Misura (Daniele, 29/12/2026 sera, punto 4): il ricontrollo Haiku si può saltare quando né il primo controllo Haiku
né i rilevatori locali (modelli dei marchi, Apple Vision per le persone, targhe, scritte) trovano nulla?

Sulle cartelle di prove v4 già fatte, per ogni foto «candidata al salto»:
  - controllo_prima: tipo «foto», nessun marchio, persona vera, targa, nome, nessun dubbio;
  - passo1: «intatta», nessuna correzione locale, nessuna copia o zona di marchio, nessun residuo;
guarda che cosa ha detto il ricontrollo1 (problemi() di correzione_v4) e lo stato finale in esiti.jsonl.
Se il ricontrollo non trova mai nulla su queste foto, saltarlo non cambia il risultato e risparmia la sua spesa.

Uso: python misura_ricontrollo.py <cartella> [<cartella> ...]  → riepilogo su stdout e misura_ricontrollo.json
Nessuna chiamata all'API, nessuna scrittura fuori dal file di uscita.
"""
from __future__ import annotations

import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import correzione_v4 as V  # noqa: E402


def leggi(p):
    if not os.path.exists(p):
        return []
    return [json.loads(l) for l in open(p) if l.strip()]


def pulito_prima(e):
    if not e or e.get("tipo") != "foto" or e.get("dubbio"):
        return False
    persone_vere = [p for p in e.get("persone", []) if p.get("tipo") in V.VERI]
    return not (e.get("marchi") or persone_vere or e.get("targhe") or e.get("nomi"))


def locale_vuoto(p):
    if not p or p.get("stato") != "intatta":
        return False
    corr = [f for f in p.get("fatto", []) if not f.startswith("persone non toccate")]
    return not (corr or p.get("zone_marchi") or p.get("copie_marchi") or p.get("residui"))


def misura(cart):
    prima = {d["id"]: d.get("esito") for d in leggi(f"{cart}/controllo_prima.jsonl")}
    p1 = {d["id"]: d for d in leggi(f"{cart}/passo1.jsonl")}
    r1 = {d["id"]: d for d in leggi(f"{cart}/ricontrollo1.jsonl")}
    es = {d["id"]: d for d in leggi(f"{cart}/esiti.jsonl") if "stato" in d}
    out = {"cartella": os.path.basename(cart.rstrip("/")), "foto": len(es), "candidate": 0, "ricontrollate": 0,
           "ricontrollo_trova": [], "stati_finali": {}, "dollari_ricontrollo_candidate": 0.0, "dollari_totali": None}
    for i, e in prima.items():
        if "#" in i or not pulito_prima(e) or not locale_vuoto(p1.get(i)):
            continue
        out["candidate"] += 1
        st = es.get(i, {}).get("stato", "?")
        out["stati_finali"][st] = out["stati_finali"].get(st, 0) + 1
        r = r1.get(i)
        if not r:
            continue
        out["ricontrollate"] += 1
        out["dollari_ricontrollo_candidate"] += r.get("dollari") or 0
        pr = V.problemi(r.get("esito"), p1[i].get("residui"))
        if pr:
            out["ricontrollo_trova"].append({"id": i, "problemi": pr, "stato_finale": st})
    sp = f"{cart}/spesa.json"
    if os.path.exists(sp):
        out["dollari_totali"] = json.load(open(sp)).get("dollari")
    return out


if __name__ == "__main__":
    tutti = [misura(c) for c in sys.argv[1:] if os.path.exists(f"{c}/controllo_prima.jsonl")]
    tot = {k: sum(t[k] for t in tutti) for k in ("foto", "candidate", "ricontrollate")}
    tot["ricontrollo_trova"] = sum(len(t["ricontrollo_trova"]) for t in tutti)
    tot["dollari_ricontrollo_candidate"] = round(sum(t["dollari_ricontrollo_candidate"] for t in tutti), 4)
    tot["dollari_totali"] = round(sum(t["dollari_totali"] or 0 for t in tutti), 4)
    for t in tutti:
        print(f'{t["cartella"]:<22} foto {t["foto"]:>4}  candidate {t["candidate"]:>4}  ricontrollate {t["ricontrollate"]:>4}  '
              f'il ricontrollo trova {len(t["ricontrollo_trova"]):>2}  spesa ricontrollo {t["dollari_ricontrollo_candidate"]:.4f} $ '
              f'su {t["dollari_totali"] or 0:.4f} $')
        for x in t["ricontrollo_trova"]:
            print(f'    {x["id"]}: {"; ".join(x["problemi"])[:140]} → {x["stato_finale"]}')
    print("TOTALE", json.dumps(tot, ensure_ascii=False))
    json.dump({"cartelle": tutti, "totale": tot}, open("misura_ricontrollo.json", "w"), ensure_ascii=False, indent=1)
