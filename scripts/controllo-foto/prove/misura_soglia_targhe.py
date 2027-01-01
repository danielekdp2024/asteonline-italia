"""Punto 4 del messaggio di Daniele dell'1/1/2027 (ore 22:23): sotto quale larghezza in pixel una targa non si legge più,
su foto vere. Cerca le targhe con YOLO (rilevatori.targhe_yolo) nelle foto dei giri di prova (ritagli e foto intere, senza
doppioni), prova a leggerle con l'OCR del Mac (ingrandite 3 volte) e salva ogni targa ritagliata, alla risoluzione
vera, in ordine di larghezza, con un foglio di confronto per l'occhio.
Uso: python misura_soglia_targhe.py <cartella_correzione_v4> <uscita>"""
import glob, hashlib, json, os, re, sys, time
sys.path.insert(0, sys.argv[1])
import numpy as np, cv2 as cv
import rilevatori as R
import correzione as C  # noqa: E402
from PIL import Image

BASE = os.path.expanduser("~/Library/Application Support/AsteControlloFoto/prova_difficili")
OUT = sys.argv[2]
os.makedirs(f"{OUT}/targhe", exist_ok=True)
visti, righe = set(), []
ff = sorted(glob.glob(f"{BASE}/prova*/ritagli/*.jpg") + glob.glob(f"{BASE}/prova*/prima/*.jpg") + glob.glob(f"{BASE}/prova*/perizia/*.jpg"))
t0 = time.time()
for f in ff:
    nome = os.path.basename(f)
    if nome in visti:
        continue
    visti.add(nome)
    a = np.array(Image.open(f).convert("RGB"))
    H, W = a.shape[:2]
    for x, y, w, h, c in R.targhe_yolo(a):
        x, y, w, h = map(int, (x, y, w, h))
        cr = a[max(0, y - h // 2):y + h + h // 2, max(0, x - w // 4):x + w + w // 4]
        big = cv.resize(cr, None, fx=3, fy=3, interpolation=cv.INTER_CUBIC)
        testo = " ".join(t for t, _ in C.righe_ocr(big, True))
        s = re.sub(r"[^A-Z0-9]", "", testo.upper())
        k = f"{nome[:-4]}_{x}_{y}"
        Image.fromarray(cr).save(f"{OUT}/targhe/{k}.png")
        righe.append({"foto": f.replace(BASE + "/", ""), "box": [x, y, w, h], "conf": c, "W": W, "H": H, "ocr": s,
                      "ocr_targa": bool(C.TARGA_IT.search(s)), "file": f"targhe/{k}.png"})
righe.sort(key=lambda r: r["box"][2])
json.dump(righe, open(f"{OUT}/targhe.json", "w"), indent=0)
print(len(visti), "foto,", len(righe), "targhe,", round(time.time() - t0), "s")
