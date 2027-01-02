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
  - la scritta «È vietata la riproduzione in qualsiasi forma» (Fallco), con l'OCR;
  - solo come nota nel resoconto, senza fermare la foto: linee dritte della casa (porte, finestre, balconi) che la
    pulizia dei marchi interrompe (strutture_perse). Decisione di Daniele del 30/12 sera: se togliendo il marchio cambia
    un elemento della casa la foto si approva lo stesso (4653009, 4664382, 4668689).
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
# Daniele, 1/1/2027 ore 22:23: si copre solo la targa che si legge per intero. Misurato lo stesso giorno sulle 25 targhe
# che YOLO trova nelle 247 foto dei giri di prova (misura_soglia_targhe.py, ramo lavoro-controllo-foto): sotto i 30 px
# di larghezza nessuna si legge; tra 31 e 45 px dipende dalla nitidezza (qualche lettera sì, la targa intera quasi mai);
# da 60 px in su si leggono tutte. Sotto i 30 px non si cerca niente; da 30 px in su la targa trovata si copre (se i
# controlli non sono d'accordo sul fatto che si legga, si copre la sola targa).
LARGHEZZA_TARGA = 30
ALTEZZA_TARGA_MOTO = 10
# Daniele, 2/1/2027 ore 09:12, punto 2c: i visi troppo piccoli per riconoscere la persona non si toccano. Larghezza del
# viso (riquadro di Apple Vision o testa presa dalla sagoma) sotto la quale nessuno riconosce la persona. Misurata il
# 2/1 sui visi veri delle 247 foto dei giri di prova (misura_soglia_visi.py, ramo lavoro-controllo-foto): a 13-14 px
# (bambino nella foto appesa di 4637499/16468) si vedono capelli e forma, non i tratti; da 17-18 px (stesso bambino in
# un'altra foto, signore di 4680433/41627) i tratti si distinguono. I riquadri di Vision sono stretti sul viso.
LARGHEZZA_VISO = 15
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
_yolo_veicolo = None
CONF_TARGA_VEICOLO = 0.2    # sul veicolo ingrandito: la targa del terzo scooter di 4681811/42749 esce a 0,26


def _rilevatore_veicolo():
    global _yolo_veicolo
    if _yolo_veicolo is None:
        import logging
        from open_image_models import LicensePlateDetector
        logging.getLogger("open_image_models").setLevel(logging.ERROR)
        _yolo_veicolo = LicensePlateDetector(detection_model=MODELLO_TARGHE, conf_thresh=CONF_TARGA_VEICOLO,
                                             providers=["CPUExecutionProvider"])
    return _yolo_veicolo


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
            # una targa è più larga che alta, tranne quelle di moto e scooter, quasi quadrate (1/1/2027, 4681811/42749)
            if box[2] < 4 or box[3] < 2 or box[2] < 0.8 * box[3]:
                continue
            if not any(_iou(box, o[:4]) > 0.3 for o in out):
                out.append((*box, round(float(r.confidence), 2)))
    return out


def targhe_nel_veicolo(a, box):
    """Daniele, 1/1/2027 ore 22:23, punto 3: ogni veicolo abbastanza vicino si ingrandisce e si cerca la targa. Riquadro
    del veicolo (x, y, w, h) con un margine, ingrandito fino a 640 px (al massimo 4 volte): YOLO e OCR. Restituisce le
    targhe (x, y, w, h, da) nella foto intera, solo se larghe almeno LARGHEZZA_TARGA nella foto vera o lette dall'OCR."""
    H, W = a.shape[:2]
    x, y, w, h = box
    x0, y0 = int(max(0, x - 0.1 * w)), int(max(0, y - 0.1 * h))
    x1, y1 = int(min(W, x + 1.1 * w)), int(min(H, y + 1.1 * h))
    cr = a[y0:y1, x0:x1]
    if cr.shape[0] < 8 or cr.shape[1] < 8:
        return []
    k = max(1.0, min(4.0, PEZZO_YOLO / max(cr.shape[:2])))
    big = cv.resize(cr, None, fx=k, fy=k, interpolation=cv.INTER_CUBIC) if k > 1 else cr
    out = []
    for r in _rilevatore_veicolo().predict(np.ascontiguousarray(cv.cvtColor(big, cv.COLOR_RGB2BGR))):
        b = r.bounding_box
        t = (x0 + b.x1 / k, y0 + b.y1 / k, (b.x2 - b.x1) / k, (b.y2 - b.y1) / k)
        if t[2] >= 0.8 * t[3] and leggibile(t) and not gia_coperta(a, t):
            out.append((*t, "YOLO sul veicolo ingrandito"))
    for s, q in ocr(big):
        if e_targa(s):
            t = (x0 + q[0] / k, y0 + q[1] / k, q[2] / k, q[3] / k)
            if not any(_iou(t, o[:4]) > 0.2 for o in out):
                out.append((*t, "OCR sul veicolo ingrandito"))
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
    """Il centro del riquadro (x, y, w, h) cade nella zona [x0, y0, x1, y1]? Solo per i visi."""
    x, y, w, h = box
    return riq[0] <= x + w / 2 <= riq[2] and riq[1] <= y + h / 2 <= riq[3]


def gia_coperta(a, box, quota=0.5):
    """La zona (x, y, w, h) è già coperta da chi ha fatto la foto o la perizia (cerchio o striscia nera, rettangolo di
    colore pieno)? Daniele, 1/1/2027 ore 22:23: testa già coperta dal perito (4681618 foto 4) e targa già nera
    (4681666 foto 1) non si toccano. Conta la quota di pixel quasi neri e senza dettagli (o di un colore pieno)."""
    H, W = a.shape[:2]
    x, y, w, h = (int(round(v)) for v in box)
    x0, y0, x1, y1 = max(0, x), max(0, y), min(W, x + w), min(H, y + h)
    if x1 - x0 < 3 or y1 - y0 < 3:
        return False
    c = a[y0:y1, x0:x1].astype(np.int16)
    g = cv.cvtColor(a[y0:y1, x0:x1], cv.COLOR_RGB2GRAY).astype(np.float32)
    piatto = np.abs(cv.Laplacian(g, cv.CV_32F, ksize=3)) < 6
    nero = c.max(axis=2) < 45
    return bool((nero & piatto).mean() >= quota)


def viso_visibile(box):
    """Viso abbastanza grande da riconoscere la persona: largo almeno LARGHEZZA_VISO (box = x, y, w, h)."""
    return box[2] >= LARGHEZZA_VISO


def leggibile(box):
    """Targa abbastanza grande da potersi leggere. Auto (larga almeno il doppio dell'altezza): larga almeno
    LARGHEZZA_TARGA. Moto e scooter (targa quasi quadrata, su due righe, lettere alte circa 0,43 dell'altezza contro
    0,72 delle auto): alta almeno ALTEZZA_TARGA_MOTO, cioè lettere alte come quelle di un'auto larga 30 px."""
    w, h = box[2], box[3]
    return w >= LARGHEZZA_TARGA if w >= 2 * h else h >= ALTEZZA_TARGA_MOTO


def coperta(box, zone, quota=0.95):
    """Quota del riquadro (x, y, w, h) che cade dentro l'unione delle zone [x0, y0, x1, y1] ≥ quota? Per le targhe
    (Daniele, 31/12 sera, 4666744 foto 6): una targa sfocata solo a metà NON conta come già sfocata; conta solo se
    almeno il 95% della targa è dentro la zona sfocata."""
    x, y, w, h = (int(round(v)) for v in box)
    if w <= 0 or h <= 0:
        return False
    m = np.zeros((h, w), bool)
    for z in zone:
        a0, b0 = max(0, int(z[0]) - x), max(0, int(z[1]) - y)
        a1, b1 = min(w, int(np.ceil(z[2])) - x), min(h, int(np.ceil(z[3])) - y)
        if a1 > a0 and b1 > b0:
            m[b0:b1, a0:a1] = True
    return bool(m.mean() >= quota)


# ---------------------------------------------------------------- tutto insieme
def rileva(a, escludi_volti=(), gia_sfocate=()):
    """Tutto quello che i rilevatori locali trovano: {"volti": [...], "targhe": [box], "vietata": [box],
    "targhe_rilevatore": [box]} (box = [x, y, w, h] in pixel).
    escludi_volti: riquadri [x0,y0,x1,y1] di quadri, statue e TV dati sicuri dal controllo (i loro visi non contano).
    gia_sfocate: zone (x, y, w, h) già sfocate in questo tentativo: una targa del rilevatore coperta lì almeno al 95%
    non conta (coperta)."""
    righe = ocr_a_pezzi(a)
    vv = [v for v in volti(a) if viso_visibile(v["box"]) and not any(dentro(v["box"], r) for r in escludi_volti)]
    zs = [(x, y, x + w, y + h) for x, y, w, h in gia_sfocate]
    # solo targhe abbastanza larghe da leggersi, non già coperte dal perito (1/1/2027 ore 22:23)
    ty = [list(t[:4]) for t in targhe_yolo(a) if not coperta(t[:4], zs) and leggibile(t) and not gia_coperta(a, t[:4])]
    return {"volti": vv,
            "targhe": [list(b) for t, b in righe if e_targa(t)],
            "targhe_rilevatore": ty,
            "vietata": [list(b) for t, b in righe if VIETATA.search(t)]}


# ---------------------------------------------------------------- porte, finestre, balconi: solo nota


def _gradienti(a):
    g = cv.cvtColor(a, cv.COLOR_RGB2GRAY).astype(np.float32)
    return cv.Sobel(g, cv.CV_32F, 1, 0, ksize=3), cv.Sobel(g, cv.CV_32F, 0, 1, ksize=3)


def _segmenti(a):
    s = cv.createLineSegmentDetector(cv.LSD_REFINE_STD).detect(cv.cvtColor(a, cv.COLOR_RGB2GRAY))[0]
    return [] if s is None else s.reshape(-1, 4).tolist()


def _zona(shape, zone):
    Z = np.zeros(shape, bool)
    for x0, y0, x1, y1 in zone:
        Z[max(0, int(y0)):max(0, int(y1)), max(0, int(x0)):max(0, int(x1))] = True
    return Z


def strutture_perse(a, b, zone):
    """Linee dritte della casa interrotte dalla pulizia dei marchi. a, b: PRIMA e DOPO della SOLA pulizia dei marchi
    (prima di sfocare visi e targhe), stessa misura; zone: [x0,y0,x1,y1] in pixel dove si è tolto un marchio.
    Un segmento conta se è lungo (almeno il 3% del lato lungo), nel PRIMA ha un bordo netto, per almeno un quarto
    della lunghezza sta fuori dalla zona cambiata (è una linea della casa che continua, non un tratto del marchio) e
    dentro la zona cambiata nel DOPO il bordo sparisce per più di metà. Restituisce [[x0,y0,x1,y1,pixel_persi]].
    Prova gratis del 30/12 sui tre giri (93 tentativi): trova la porta e la finestra di 4653009 in ogni giro, il
    corrimano di 4664382/6898, l'architrave di 4647431/7892 (giro 1)."""
    H, W = a.shape[:2]
    if a.shape != b.shape or not zone:
        return []
    d = np.abs(a.astype(np.int16) - b.astype(np.int16)).max(2) > 10
    Cm = cv.dilate((d & _zona((H, W), zone)).astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    if Cm.sum() < 30:
        return []
    ax, ay = _gradienti(a)
    bx, by = _gradienti(b)
    L = max(18, 0.03 * max(H, W))
    out = []
    for x0, y0, x1, y1 in _segmenti(a):
        n = math.hypot(x1 - x0, y1 - y0)
        if n < L:
            continue
        k = int(n)
        t = np.linspace(0, 1, k)
        xs = np.clip(np.round(x0 + (x1 - x0) * t).astype(int), 0, W - 1)
        ys = np.clip(np.round(y0 + (y1 - y0) * t).astype(int), 0, H - 1)
        ins = Cm[ys, xs]
        if ins.mean() < 0.2 or (~ins).sum() < 0.25 * k:
            continue
        nx, ny = -(y1 - y0) / n, (x1 - x0) / n           # il contrasto si misura lungo la normale al segmento
        ea = np.abs(ax[ys, xs] * nx + ay[ys, xs] * ny)
        if np.median(ea[~ins]) < 40 or np.median(ea[ins]) < 40:
            continue
        eb = np.zeros(k, np.float32)
        for o in (-1, 0, 1):                              # nel DOPO il bordo può essere spostato di un pixel
            xo = np.clip(xs + int(round(o * nx)), 0, W - 1)
            yo = np.clip(ys + int(round(o * ny)), 0, H - 1)
            eb = np.maximum(eb, np.abs(bx[yo, xo] * nx + by[yo, xo] * ny))
        perso = eb[ins] < 0.35 * ea[ins]
        if perso.sum() >= 0.6 * L and perso.mean() > 0.5:
            out.append([round(x0), round(y0), round(x1), round(y1), int(perso.sum())])
    return out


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
