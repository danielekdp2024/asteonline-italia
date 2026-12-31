"""Prova gratis del 31/12 (viso fuori posto, Fallco letto male, logo Fallco): rifà la correzione delle quattro foto
con TUTTE le risposte di Haiku già salvate nei cinque giri (nessuna chiamata), tentativo 1, 2 e 3 come nel giro, e
controlla in automatico:
  - 4664139/8714: «viso coperto» solo se la zona sfocata copre davvero la testa (riquadro vero della testa, misurato a
    occhio sulla foto: x 229-242, y 75-90 su 250x187); in ogni giro un tentativo deve coprirla;
  - 4658261/32206 e 4662563/23369: logo Fallco trovato col modello e pulito, scritta «www.fallcoaste.it» tolta col
    modello qualunque portale dica Haiku;
  - 4658476/11684#1: logo Fallco trovato col modello e pulito.
Salva i DOPO e i ritagli ingranditi PRIMA/DOPO per guardarli a occhio.

uso: python prova_gratis_31dic.py <cartella_correzione_v4> <uscita>
"""
import json
import os
import sys

sys.path.insert(0, sys.argv[1])
import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402
import correzione_v4 as V  # noqa: E402

BASE = os.path.expanduser("~/Library/Application Support/AsteControlloFoto/prova_difficili")
GIRI = ["prova3_giro1", "prova3_giro2", "prova5_giro3", "prova6_giro1", "prova6_giro2"]
FOTO = ["4664139/8714", "4658261/32206", "4662563/23369", "4658476/11684#1"]
TESTA_8714 = (229, 75, 242, 90)
OUT = sys.argv[2]
os.makedirs(OUT, exist_ok=True)


def copre(zone, H, W, k, gt):
    """Quota del riquadro vero della testa coperta dalle ellissi sfocate."""
    m = np.zeros((H, W), bool)
    for z in zone:
        m |= V.C.ellisse((H, W), z, k)
    x0, y0, x1, y1 = gt
    return float(m[y0:y1, x0:x1].mean())


def immagine(cart, i):
    return f"{cart}/ritagli/{V.nome_f(i)}.jpg" if "#" in i else f"{cart}/prima/{V.nome_f(i)}.jpg"


righe, errori = [], []
for g in GIRI:
    cart = f"{BASE}/{g}"
    E = {d["id"]: d.get("esito") for d in V.leggi_jsonl(f"{cart}/controllo_prima.jsonl") + V.leggi_jsonl(f"{cart}/controllo_ritagli.jsonl")}
    ric = [{d["id"]: d.get("esito") for d in V.leggi_jsonl(f"{cart}/ricontrollo{k}.jsonl")} for k in (1, 2)]
    for i in FOTO:
        e = E.get(i)
        if not e:
            continue
        a = V.C.carica(immagine(cart, i))
        H, W = a.shape[:2]
        coperta_in_un_tentativo = False
        for n in (1, 2, 3):
            be = dict(e)
            if n > 1:
                aggiunte = [rr.get(i) for rr in ric[:n - 1] if rr.get(i)]
                if len(aggiunte) < n - 1 and n == 3:
                    break
                for x in aggiunte:
                    for k in ("marchi", "persone", "targhe", "nomi"):
                        be[k] = (be.get(k) or []) + (x.get(k) or [])
            sf, info = {"visi": [], "targhe": []}, {}
            loc = V.R.rileva(a, V.escludi_volti(be, H, W))
            b, fatto, copie, zone = V.correggi(a, be, larga=(n > 1), locali=loc, sfocati=sf, info=info)
            nome = f"{g}_{V.nome_f(i)}_t{n}"
            Image.fromarray(b).save(f"{OUT}/{nome}.jpg", quality=92)
            r = {"giro": g, "id": i, "tentativo": n, "fatto": fatto, "logo": info.get("logo_fallco")}
            if i == "4664139/8714":
                senza = sf.get("senza_vision", [])
                testa = [t for t in senza if t]
                q = copre(testa, H, W, 1.4 if n > 1 else 1.25, TESTA_8714) if testa else 0.0
                r.update(copertura_testa=round(q, 2), non_verificati=sum(1 for t in senza if t is None))
                scritto = any(f.startswith("viso coperto") for f in fatto)
                if scritto and q < 0.8:
                    errori.append(f"{g} {i} t{n}: scrive «viso coperto» ma la testa è coperta solo al {q:.0%}")
                if q >= 0.8:
                    coperta_in_un_tentativo = True
                for j, t in enumerate(testa):
                    bx = [int(t[0]), int(t[1]), int(t[0] + t[2]), int(t[1] + t[3])]
                    R = V._ritaglio(b, bx, 2.6, 0.15)
                    V._salva_ingrandito(np.hstack([a[R[1]:R[3], R[0]:R[2]], b[R[1]:R[3], R[0]:R[2]]]), (0, 0, 2 * (R[2] - R[0]), R[3] - R[1]), f"{OUT}/{nome}_viso{j}.jpg")
            else:
                resta = V.logo_resta(b, info.get("logo_fallco"))
                r["logo_resta"] = resta
                if not info.get("logo_fallco"):
                    errori.append(f"{g} {i} t{n}: logo Fallco non trovato col modello")
                elif resta:
                    errori.append(f"{g} {i} t{n}: il logo Fallco resta (fascia rossa o martelletto)")
                if i in ("4658261/32206", "4662563/23369"):
                    www = any("www.fallcoaste.it" in f for f in fatto)
                    r["www"] = www
                    if not www:
                        errori.append(f"{g} {i} t{n}: scritta www.fallcoaste.it non cercata o non trovata col modello")
                    # la scritta non si ritrova più sul DOPO (soglia alta, in tutta la fascia centrale)
                    p = V.trova_www(b, (0, int(0.4 * H), W, int(0.6 * H)))
                    r["www_dopo"] = None if p is None else round(p[0], 3)
                    if p is not None and p[0] >= V.SOGLIA_WWW:
                        errori.append(f"{g} {i} t{n}: la scritta si ritrova ancora sul DOPO ({p[0]:.2f})")
                for j, R in enumerate(V.gruppi_zone(zone, H, W)):
                    V._salva_ingrandito(np.hstack([a[R[1]:R[3], R[0]:R[2]], b[R[1]:R[3], R[0]:R[2]]]), (0, 0, 2 * (R[2] - R[0]), R[3] - R[1]), f"{OUT}/{nome}_z{j}.jpg")
            righe.append(r)
            print(json.dumps(r, ensure_ascii=False)[:300], flush=True)
            # come nel giro: se il tentativo non ha problemi locali sul viso, il tentativo dopo non serve per 8714
            if i == "4664139/8714" and r.get("copertura_testa", 0) >= 0.8:
                break
        if i == "4664139/8714" and not coperta_in_un_tentativo:
            errori.append(f"{g} {i}: la testa non è coperta in nessun tentativo")
json.dump({"righe": righe, "errori": errori}, open(f"{OUT}/esito.json", "w"), indent=1, ensure_ascii=False)
print("\nERRORI:" if errori else "\nTUTTO GIUSTO", *errori, sep="\n")
