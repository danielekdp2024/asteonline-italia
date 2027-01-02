"""Metodi della prima pulizia delle planimetrie: ESTRATTO di pulizia/metodi.py del ramo export-foto-pulite (#118).

Qui c'è solo quello che usano planimetrie_pvp.py e planimetrie_pvp_tutte.py, copiato pari pari (Daniele, 31/12/2026:
la #118 non si unisce intera, è in conflitto con main e contiene vecchio lavoro sulle foto). Niente pulizia delle foto,
niente Fallco, niente astalegale. Se un giorno arriva il metodi.py completo, sostituisce questo file: le funzioni qui
sotto sono le stesse.
"""
from __future__ import annotations

import math
import os
import re
import tempfile

CF = re.compile(r"[A-Z]{6}[0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z0-9]")
DPI = 200
# dopo queste parole, sulla stessa riga, c'è il nome di una persona: si oscura fino a fine riga
PAROLE_PERSONA = re.compile(r"richiedente|direttore|firmat[oa]|intestat[oa]|\b(geom|arch|ing|dott|sig(ra)?)\.", re.I)


def _ocr(im):
    import objc
    with objc.autorelease_pool():   # senza, in un giro lungo la memoria di Vision cresce fino all'abort (21/12)
        return _ocr_dentro(im)


def _ocr_dentro(im):
    import Quartz
    import Vision
    from Foundation import NSMakeRange, NSURL

    f = tempfile.mktemp(suffix=".png")
    im.save(f)
    try:
        src = Quartz.CGImageSourceCreateWithURL(NSURL.fileURLWithPath_(f), None)
        cg = Quartz.CGImageSourceCreateImageAtIndex(src, 0, None)
        W, H = im.size
        req = Vision.VNRecognizeTextRequest.alloc().init()
        req.setRecognitionLevel_(Vision.VNRequestTextRecognitionLevelAccurate)
        req.setRecognitionLanguages_(["it-IT"])
        req.setUsesLanguageCorrection_(False)
        Vision.VNImageRequestHandler.alloc().initWithCGImage_options_(cg, None).performRequests_error_([req], None)
    finally:
        os.unlink(f)

    def poli(o):
        return [(p.x * W, (1 - p.y) * H) for p in (o.topLeft(), o.topRight(), o.bottomRight(), o.bottomLeft())]

    out = []
    for o in req.results() or []:
        c = o.topCandidates_(1)[0]

        def pezzo(i, j, c=c):
            r, _ = c.boundingBoxForRange_error_(NSMakeRange(i, j - i), None)
            return poli(r) if r is not None else None

        out.append((c.string(), poli(o), pezzo))
    return out


SCRITTE_PERSONE = re.compile(
    r"architett|geometra|ingegner|perit|\bctu\b|allegat|consulente|custode|delegat|avv\.|notai|"
    r"\b(geom|arch|ing|dott|sig(ra)?|avv)\b\.?\s+[A-Z]", re.I)


def _indietro(pts, rot, W, H):
    if rot == 0:
        return pts
    if rot == 90:
        return [(W - y, x) for x, y in pts]
    return [(y, H - x) for x, y in pts]


def _allarga(p, d):
    """Riquadro allineato agli assi attorno al poligono, allargato di d pixel per lato (l'OCR stringe i bordi)."""
    xs = [x for x, _ in p]
    ys = [y for _, y in p]
    x0, x1, y0, y1 = min(xs) - d, max(xs) + d, min(ys) - d, max(ys) + d
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def _c(p):
    return (sum(x for x, _ in p) / 4, sum(y for _, y in p) / 4)


def _zone_ocr(im):
    W, H = im.size
    zone, note = [], []
    for rot in (0, 90, 270):
        righe = [(t, _indietro(p, rot, W, H), pz, rot) for t, p, pz in _ocr(im.rotate(rot, expand=True))]
        for t, p, pz, r in righe:
            s = t.upper()
            k = PAROLE_PERSONA.search(t)
            i = k.start() if k else -1
            m = CF.search(s.replace(" ", ""))
            if i >= 0 or m:
                a = i if i >= 0 else max(0, s.find(m.group(0)[:4]))
                q = pz(a, len(t))
                zone.append(_allarga(_indietro(q, r, W, H) if q else p, 8))
                note.append("nome o codice fiscale")
        prov = [x for x in righe if re.match(r"\s*prov\.?\s*[a-z]", x[0], re.I)]
        num = [x for x in righe if re.fullmatch(r"\s*n\.?\s*\d{1,5}\s*", x[0], re.I)]
        for pr in prov:
            pc = _c(pr[1])
            cand = sorted(num, key=lambda n: math.dist(_c(n[1]), pc))
            if not cand or math.dist(_c(cand[0][1]), pc) > 700:
                continue
            nc = _c(cand[0][1])
            L = math.dist(nc, pc)
            d = ((nc[0] - pc[0]) / L, (nc[1] - pc[1]) / L)
            up = (d[1], -d[0])
            lati = [math.dist(pr[1][0], pr[1][1]), math.dist(pr[1][1], pr[1][2])]
            v = (pr[1][1][0] - pr[1][0][0], pr[1][1][1] - pr[1][0][1])
            lun, sp = (lati[0], lati[1]) if abs(v[0] * d[0] + v[1] * d[1]) > lati[0] * 0.7 else (lati[1], lati[0])
            sp = min(sp, 40)
            a = (pc[0] - d[0] * (lun / 2 + 25), pc[1] - d[1] * (lun / 2 + 25))
            b = (nc[0] + d[0] * 60, nc[1] + d[1] * 60)
            alto, basso = 6.5 * sp, 1.0 * sp
            zone.append([(a[0] - up[0] * basso, a[1] - up[1] * basso), (b[0] - up[0] * basso, b[1] - up[1] * basso),
                         (b[0] + up[0] * alto, b[1] + up[1] * alto), (a[0] + up[0] * alto, a[1] + up[1] * alto)])
            note.append("riquadro del tecnico")
        if not prov and any(re.search(r"ministero delle finanze", x[0], re.I) for x in righe):
            for t, p, pz, r in righe:
                if re.search(r"iscritt\w* all", t, re.I) or re.search(r"compilat", t, re.I):
                    y0 = min(y for _, y in p) - 140
                    zone.append([(0, y0), (W, y0), (W, H), (0, H)])
                    note.append("fascia con tecnico e firma")
                    break
    return zone, note


def _zone_testo(pagina, s):
    tp = pagina.get_textpage()
    t = tp.get_text_range()
    H = pagina.get_size()[1]
    z = []
    pezzi = [(m.start(), m.end()) for m in re.finditer(r"Richiedente:?\s*\S+", t)]
    pezzi += [(m.start(), t.find("\n", m.start()) if t.find("\n", m.start()) > 0 else len(t))
              for m in re.finditer(r"Direttore\s+\S", t)]
    pezzi += [(m.start(), m.end()) for m in CF.finditer(t)]
    for a, b in pezzi:
        for k in range(tp.count_rects(a, b - a)):
            l, bo, r, to = tp.get_rect(k)
            z.append([(l * s - 3, (H - to) * s - 3), (r * s + 3, (H - to) * s - 3),
                      (r * s + 3, (H - bo) * s + 3), (l * s - 3, (H - bo) * s + 3)])
    return z, len(pezzi)
