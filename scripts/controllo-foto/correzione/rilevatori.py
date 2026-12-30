"""Rilevatori locali e gratuiti, su ogni foto prima della correzione e sul DOPO (Daniele, 30/12, dopo la prova da 36).

Il controllo con Haiku non dà sempre la stessa risposta (4647914/9453: targa sfocata in una prova, lasciata nell'altra),
quindi non è l'unico a decidere. Questi rilevatori danno sempre lo stesso risultato sulla stessa foto:
  - visi: Apple Vision (persone.swift) sulla foto vera e, se è piccola, anche su una copia ingrandita
    (4680433/41627: il viso si trova solo sulla foto vera);
  - targhe: OCR del Mac senza altezza minima del testo, sulla foto intera e su riquadri di 1000 px ingranditi 2 volte,
    con lo schema delle targhe italiane (AA 123 AA). Una targa che l'OCR legge è una targa leggibile.
    Limite misurato il 30/12: l'OCR legge 1 targa su circa 6 di quelle che un occhio legge (BT 191XN di 4678598/38600
    sì; quelle piccole di 4647914/9453, 4681051/42142, 4656992/186 no). Per questo ogni targa che Haiku vede si sfoca,
    anche se la dà non leggibile;
  - targhe con il rilevatore YOLO di open-image-models (yolo-v9-t-640-license-plate-end2end, MIT, ONNX, in locale;
    Daniele, 30/12 sera) a riquadri sovrapposti: trova anche le targhe che l'OCR non legge (4647914/9453). Al posto di
    YuNet sulla foto intera, che dava quasi solo falsi positivi e non riconosce le targhe europee (YuNet resta solo sul
    veicolo indicato da Haiku, correzione_v4.py). Sul DOPO una targa trovata dove si è già sfocato non conta: il
    rilevatore vede ancora la forma della targa sfocata;
  - la scritta «È vietata la riproduzione in qualsiasi forma» (Fallco), con l'OCR.
Quello che trovano sull'originale si corregge anche se Haiku non l'ha segnalato; se sul DOPO trovano ancora qualcosa,
la foto non si approva («da guardare»).
"""
from __future__ import annotations

import math
import os
import re
import tempfile

import cv2 as cv
import numpy as np
from PIL import Image

import correzione as C

VIETATA = re.compile(r"vietat\w*\s*la\s*ripr|riproduzion\w*\s*in\s*qualsia|in\s*qualsiasi\s*forma", re.I)
LATO_MIN_VISION = 1200      # foto più piccole: Vision lavora anche su una copia ingrandita
CONF_VOLTO = 0.5
PEZZO = 1000                # lato dei riquadri per l'OCR delle targhe
MODELLO_TARGHE = "yolo-v9-t-640-license-plate-end2end"
CONF_TARGA = 0.35          # misurato il 30/12: a 0,5 sfugge la targa mezza coperta di 4647914/9453 (0,36)
PEZZO_YOLO = 640            # lato dei riquadri per il rilevatore (alla risoluzione vera della foto)
_yolo = None

_A_LETTERA = str.maketrans("01", "OI")
_A_CIFRA = str.maketrans("O", "0")


# ---------------------------------------------------------------- OCR
def ocr(a):
    """Scritte con il loro riquadro (x, y, w, h) in pixel. Nessuna altezza minima: legge anche il testo piccolo."""
    import objc
    import Quartz
    import Vision
    from Foundation import NSURL
    im = Image.fromarray(a)
    W, H = im.size
    with objc.autorelease_pool():
        f = tempfile.mktemp(suffix=".png")
        im.save(f)
        try:
            src = Quartz.CGImageSourceCreateWithURL(NSURL.fileURLWithPath_(f), None)
            cg = Quartz.CGImageSourceCreateImageAtIndex(src, 0, None)
            req = Vision.VNRecognizeTextRequest.alloc().init()
            req.setRecognitionLevel_(Vision.VNRequestTextRecognitionLevelAccurate)
            req.setUsesLanguageCorrection_(False)
            req.setMinimumTextHeight_(0.0)
            Vision.VNImageRequestHandler.alloc().initWithCGImage_options_(cg, None).performRequests_error_([req], None)
        finally:
            os.unlink(f)
        out = []
        for o in req.results() or []:
            b = o.boundingBox()
            out.append((str(o.topCandidates_(1)[0].string()),
                        (b.origin.x * W, (1 - b.origin.y - b.size.height) * H, b.size.width * W, b.size.height * H)))
        return out


def ocr_a_pezzi(a):
    """OCR della foto intera (ingrandita fino a 2000 px) e, se è grande, di riquadri sovrapposti ingranditi 2 volte."""
    H, W = a.shape[:2]
    k = max(1.0, 2000 / max(H, W))
    big = cv.resize(a, None, fx=k, fy=k, interpolation=cv.INTER_CUBIC) if k > 1 else a
    righe = [(t, (x / k, y / k, w / k, h / k)) for t, (x, y, w, h) in ocr(big)]
    nx, ny = math.ceil(W / PEZZO), math.ceil(H / PEZZO)
    if nx * ny > 1:
        for gy in range(ny):
            for gx in range(nx):
                x0, x1 = int(max(0, (gx - 0.15) * W / nx)), int(min(W, (gx + 1.15) * W / nx))
                y0, y1 = int(max(0, (gy - 0.15) * H / ny)), int(min(H, (gy + 1.15) * H / ny))
                p = cv.resize(a[y0:y1, x0:x1], None, fx=2, fy=2, interpolation=cv.INTER_CUBIC)
                righe += [(t, (x / 2 + x0, y / 2 + y0, w / 2, h / 2)) for t, (x, y, w, h) in ocr(p)]
    return righe


def e_targa(t):
    """Targa italiana (AA 123 AA) letta dall'OCR in una riga corta: almeno 2 cifre vere al loro posto e 3 lettere vere."""
    s = re.sub(r"[^A-Z0-9]", "", t.upper())
    if not 7 <= len(s) <= 10:       # una targa è una riga corta: niente frasi, indirizzi, scritte dei portali
        return False
    for i in range(len(s) - 6):
        w = s[i:i + 7]
        if sum(ch.isdigit() for ch in w[2:5]) < 2 or sum(ch.isalpha() for ch in w[:2] + w[5:]) < 3:
            continue
        x = w[:2].translate(_A_LETTERA) + w[2:5].translate(_A_CIFRA) + w[5:].translate(_A_LETTERA)
        if C.TARGA_IT.fullmatch(x):
            return True
    return False


# ---------------------------------------------------------------- targhe con il rilevatore
def _rilevatore():
    global _yolo
    if _yolo is None:
        import logging
        from open_image_models import LicensePlateDetector
        logging.getLogger("open_image_models").setLevel(logging.ERROR)
        # solo CPU: con CoreML il modello va in errore quando non trova niente (risposta vuota presa per «nessuna targa»)
        _yolo = LicensePlateDetector(detection_model=MODELLO_TARGHE, conf_thresh=CONF_TARGA,
                                     providers=["CPUExecutionProvider"])
    return _yolo


def targhe_yolo(a):
    """Targhe trovate dal rilevatore YOLO: foto intera e riquadri sovrapposti di 640 px alla risoluzione vera
    (le targhe piccole di una foto grande si vedono solo così). [(x, y, w, h, conf)] in pixel."""
    H, W = a.shape[:2]
    d = _rilevatore()
    bgr = cv.cvtColor(a, cv.COLOR_RGB2BGR)
    pezzi = [(0, 0, W, H)]
    if max(H, W) > PEZZO_YOLO * 1.2:
        passo = int(PEZZO_YOLO * 0.75)
        for y0 in range(0, max(1, H - PEZZO_YOLO // 4), passo):
            for x0 in range(0, max(1, W - PEZZO_YOLO // 4), passo):
                pezzi.append((x0, y0, min(W, x0 + PEZZO_YOLO), min(H, y0 + PEZZO_YOLO)))
    out = []
    for x0, y0, x1, y1 in pezzi:
        for r in d.predict(np.ascontiguousarray(bgr[y0:y1, x0:x1])):
            b = r.bounding_box
            box = (b.x1 + x0, b.y1 + y0, b.x2 - b.x1, b.y2 - b.y1)
            if box[2] < 4 or box[3] < 2 or box[2] < 1.2 * box[3]:     # una targa è più larga che alta
                continue
            if not any(_iou(box, o[:4]) > 0.3 for o in out):
                out.append((*box, round(float(r.confidence), 2)))
    return out


# ---------------------------------------------------------------- visi
def _iou(p, q):
    ax, ay, aw, ah = p
    bx, by, bw, bh = q
    ix = max(0, min(ax + aw, bx + bw) - max(ax, bx))
    iy = max(0, min(ay + ah, by + bh) - max(ay, by))
    u = aw * ah + bw * bh - ix * iy
    return ix * iy / u if u else 0


def volti(a):
    """Volti trovati da Apple Vision: [{"box": (x, y, w, h) in pixel della foto, "conf": c}]."""
    H, W = a.shape[:2]
    k = max(1.0, LATO_MIN_VISION / max(H, W))
    copie = [(a, 1.0)] + ([(cv.resize(a, None, fx=k, fy=k, interpolation=cv.INTER_CUBIC), k)] if k > 1 else [])
    out = []
    for im, kk in copie:
        vv, _, _, _ = C.vision(im)
        for v in vv:
            if v.get("conf", 1) < CONF_VOLTO:
                continue
            x, y, w, h = v["box"]
            b = (x / kk, y / kk, w / kk, h / kk)
            if not any(_iou(b, o["box"]) > 0.3 for o in out):
                out.append({"box": b, "conf": round(float(v.get("conf", 1)), 2)})
    return out


def dentro(box, riq):
    x, y, w, h = box
    return riq[0] <= x + w / 2 <= riq[2] and riq[1] <= y + h / 2 <= riq[3]


# ---------------------------------------------------------------- tutto insieme
def rileva(a, escludi_volti=(), gia_sfocate=()):
    """Tutto quello che i rilevatori locali trovano: {"volti": [...], "targhe": [box], "vietata": [box],
    "targhe_rilevatore": [box]} (box = [x, y, w, h] in pixel).
    escludi_volti: riquadri [x0,y0,x1,y1] di quadri, statue e TV dati sicuri dal controllo (i loro visi non contano).
    gia_sfocate: zone (x, y, w, h) già sfocate in questo tentativo: una targa del rilevatore lì dentro non conta."""
    righe = ocr_a_pezzi(a)
    vv = [v for v in volti(a) if not any(dentro(v["box"], r) for r in escludi_volti)]
    zs = [(x, y, x + w, y + h) for x, y, w, h in gia_sfocate]
    ty = [list(t[:4]) for t in targhe_yolo(a) if not any(dentro(t[:4], z) for z in zs)]
    return {"volti": vv,
            "targhe": [list(b) for t, b in righe if e_targa(t)],
            "targhe_rilevatore": ty,
            "vietata": [list(b) for t, b in righe if VIETATA.search(t)]}


def conta(r):
    return {k: len(v) for k, v in (r or {}).items()}


def problemi_locali(r):
    """Che cosa trovano ancora i rilevatori locali sul DOPO (lista vuota = niente)."""
    if not r:
        return []
    out = []
    if r.get("volti"):
        out.append(f"Apple Vision trova ancora un viso ({len(r['volti'])})")
    if r.get("targhe"):
        out.append(f"l'OCR legge ancora una targa ({len(r['targhe'])})")
    if r.get("targhe_rilevatore"):
        out.append(f"il rilevatore trova ancora una targa ({len(r['targhe_rilevatore'])})")
    if r.get("vietata"):
        out.append("si legge ancora «È vietata la riproduzione in qualsiasi forma»")
    return out
