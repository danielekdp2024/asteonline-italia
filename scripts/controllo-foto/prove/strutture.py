"""Prototipo: linee dritte della casa (bordi di porte, finestre, balconi, scale, tettoie, muri) interrotte dalla pulizia
dei marchi. Confronta PRIMA e DOPO solo dentro le zone dei marchi."""
import numpy as np
import cv2 as cv


def _grad(g):
    gx = cv.Sobel(g, cv.CV_32F, 1, 0, ksize=3)
    gy = cv.Sobel(g, cv.CV_32F, 0, 1, ksize=3)
    return gx, gy


def strutture_perse(a, b, zone, debug=False):
    """a, b: PRIMA e DOPO (RGB, stessa misura). zone: [x0,y0,x1,y1] in pixel dove si è tolto un marchio.
    Restituisce i segmenti [x0,y0,x1,y1,lunghezza_persa] che nel PRIMA ci sono, entrano nella zona cambiata e nel DOPO
    lì dentro spariscono."""
    H, W = a.shape[:2]
    Z = np.zeros((H, W), bool)
    for x0, y0, x1, y1 in zone:
        Z[max(0, int(y0)):int(y1), max(0, int(x0)):int(x1)] = True
    d = np.abs(a.astype(np.int16) - b.astype(np.int16)).max(2) > 10
    C = cv.dilate((d & Z).astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    if C.sum() < 30:
        return []
    ga = cv.cvtColor(a, cv.COLOR_RGB2GRAY)
    gb = cv.cvtColor(b, cv.COLOR_RGB2GRAY)
    ax, ay = _grad(ga.astype(np.float32))
    bx, by = _grad(gb.astype(np.float32))
    lsd = cv.createLineSegmentDetector(cv.LSD_REFINE_STD)
    segs = lsd.detect(ga)[0]
    if segs is None:
        return []
    L = max(18, 0.03 * max(H, W))
    out = []
    for s in segs.reshape(-1, 4):
        x0, y0, x1, y1 = map(float, s)
        n = np.hypot(x1 - x0, y1 - y0)
        if n < L:
            continue
        k = int(n)
        t = np.linspace(0, 1, k)
        xs = np.clip(np.round(x0 + (x1 - x0) * t).astype(int), 0, W - 1)
        ys = np.clip(np.round(y0 + (y1 - y0) * t).astype(int), 0, H - 1)
        ins = C[ys, xs]
        if ins.mean() < 0.2:
            continue
        # normale al segmento: il contrasto si misura lungo la normale (bordo vero, non rumore)
        nx, ny = -(y1 - y0) / n, (x1 - x0) / n
        ea = np.abs(ax[ys, xs] * nx + ay[ys, xs] * ny)
        eb = np.zeros(k, np.float32)
        for o in (-1, 0, 1):        # il bordo nel DOPO può essere spostato di un pixel
            xo = np.clip(xs + int(round(o * nx)), 0, W - 1)
            yo = np.clip(ys + int(round(o * ny)), 0, H - 1)
            eb = np.maximum(eb, np.abs(bx[yo, xo] * nx + by[yo, xo] * ny))
        # fuori dalla zona cambiata il bordo deve esserci (continuità: è una linea della casa, non un tratto del marchio)
        fuori = ~ins
        if fuori.sum() < 0.25 * k or np.median(ea[fuori]) < 40:
            continue
        ai, bi = ea[ins], eb[ins]
        if np.median(ai) < 40:
            continue
        perso = bi < 0.35 * ai
        lp = perso.sum()
        if lp >= 0.6 * L and perso.mean() > 0.5:
            out.append([round(x0), round(y0), round(x1), round(y1), int(lp)])
    return out
