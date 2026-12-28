"""Immagini Google (Street View, Maps, Earth, satellitari) già online sul sito: per ogni candidata si scaricano, una
alla volta, le foto pubblicate della sua asta (dati/foto/<id>/<n>.webp, sito nostro) e si confronta l'impronta.
Uso: google_online.py <candidate.json> <uscita.json>   candidate: [{"id","asta","file", ...}]"""
import io, json, sys, time, urllib.request
import cv2 as cv, numpy as np
from PIL import Image, ImageOps

SITO = "https://www.asteonlineitalia.it/dati/foto"


def impronta(im):
    g = np.array(ImageOps.exif_transpose(im).convert("L").resize((33, 32), Image.LANCZOS)).astype(np.int16)
    return (g[:, 1:] > g[:, :-1]).flatten()


def scarica(u):
    try:
        with urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "controllo-foto"}), timeout=20) as r:
            return r.read()
    except Exception:
        return None


cand, usc = sys.argv[1:3]
C = json.load(open(cand))
online = {}
out = []
for c in C:
    a = c["asta"]
    if a not in online:
        online[a] = []
        for n in range(1, 60):
            b = scarica(f"{SITO}/{a}/{n}.webp")
            time.sleep(0.4)
            if not b:
                break
            online[a].append((n, impronta(Image.open(io.BytesIO(b)))))
    h = impronta(Image.open(c["file"]))
    best = min(((int((h != o).sum()), n) for n, o in online[a]), default=(999, None))
    out.append({**c, "foto_online_asta": len(online[a]), "online": best[0] <= 120, "numero_sul_sito": best[1] if best[0] <= 120 else None,
                "distanza": best[0], "url_sito": f"{SITO}/{a}/{best[1]}.webp" if best[0] <= 120 else None})
    print(c["id"], len(online[a]), best, flush=True)
json.dump(out, open(usc, "w"), indent=1, ensure_ascii=False)
