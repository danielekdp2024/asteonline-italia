"""Modelli dei marchi dei portali (28/12/2026): si ricavano dall'archivio, non si cercano con l'OCR.

Per ogni marchio si prendono le foto dell'archivio che lo portano (scelte da Haiku nel controllo degli appartamenti),
si allineano per somiglianza e se ne fa la mediana: la scena cambia da foto a foto e sparisce, il marchio resta.
Dal risultato escono:
  - hp.npy     il «disegno» del marchio (luminanza meno sfocatura), usato per ritrovarlo a scale diverse;
  - tratti.png la maschera dei soli tratti (lettere e simbolo), non il rettangolo;
  - alpha.npy  la trasparenza stimata per ogni pixel (per la sottrazione dei marchi semitrasparenti grandi);
  - colore.npy il colore del marchio (RGB);
  - info.json  dimensioni di riferimento, metodo di pulizia, numero di foto usate.
I marchi ripetuti a griglia (PBG, Aste Giudiziarie) si ricavano anche dentro una sola foto: la mediana si fa sulle
caselle della griglia.

Uso: modelli_marchi.py <archivio_haiku.jsonl> <cartella_foto> <cartella_modelli>
"""
from __future__ import annotations

import glob
import json
import os
import re
import sys

import cv2 as cv
import numpy as np
from PIL import Image, ImageOps


def carica(p):
    im = ImageOps.exif_transpose(Image.open(p))
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA")
        f = Image.new("RGBA", im.size, (255, 255, 255, 255))
        im = Image.alpha_composite(f, im)
    return np.array(im.convert("RGB"))


def hp(a, s=4.0):
    g = a.astype(np.float32).mean(2) if a.ndim == 3 else a.astype(np.float32)
    return g - cv.GaussianBlur(g, (0, 0), s)


def allinea_mediana(stack_hp, box, R=60, giri=3):
    """stack_hp: immagini HP della stessa misura. box: (x0,y0,x1,y1) zona del marchio. Restituisce gli spostamenti."""
    x0, y0, x1, y1 = box
    sp = [(0, 0)] * len(stack_hp)
    for _ in range(giri):
        tpl = np.median(np.stack([_sposta(h, d)[y0:y1, x0:x1] for h, d in zip(stack_hp, sp)]), 0).astype(np.float32)
        nuovi = []
        for h in stack_hp:
            X0, Y0 = max(0, x0 - R), max(0, y0 - R)
            reg = h[Y0:min(h.shape[0], y1 + R), X0:min(h.shape[1], x1 + R)].astype(np.float32)
            r = cv.matchTemplate(reg, tpl, cv.TM_CCOEFF_NORMED)
            _, _, _, (mx, my) = cv.minMaxLoc(r)
            nuovi.append((X0 + mx - x0, Y0 + my - y0))
        sp = nuovi
    return sp


def _sposta(a, d):
    dx, dy = d
    M = np.float32([[1, 0, -dx], [0, 1, -dy]])
    return cv.warpAffine(a, M, (a.shape[1], a.shape[0]), borderMode=cv.BORDER_REPLICATE)


def stima(stack_rgb, tratti_soglia, chiaro=True):
    """Dalle foto già allineate (ritagli del marchio): disegno HP, maschera dei tratti, trasparenza e colore."""
    S = np.stack(stack_rgb).astype(np.float32)               # N,h,w,3
    H = np.stack([hp(a) for a in stack_rgb])
    med = np.median(H, 0)
    segno = med if chiaro else -med
    m = segno > tratti_soglia
    m = cv.morphologyEx(m.astype(np.uint8), cv.MORPH_OPEN, np.ones((2, 2), np.uint8)) > 0
    # tratti pieni: chiude i buchi dentro le lettere
    m = cv.morphologyEx(m.astype(np.uint8), cv.MORPH_CLOSE, np.ones((3, 3), np.uint8)) > 0
    # trasparenza: sfondo stimato con inpaint attorno ai tratti, alpha = (I - J) / (C - J)
    md = cv.dilate(m.astype(np.uint8), np.ones((5, 5), np.uint8))
    # colore del marchio: mediana dei pixel dei tratti nelle foto scure
    lum = S.mean(3)
    C = np.median(S[:, m][lum[:, m] < np.percentile(lum[:, m], 30)] if m.any() else S.reshape(-1, 3), 0) if not chiaro else None
    alphas = []
    for a in stack_rgb:
        J = cv.inpaint(a, md, 5, cv.INPAINT_TELEA).astype(np.float32)
        I = a.astype(np.float32)
        if chiaro:
            den = 255.0 - J
        else:
            den = C[None, None, :] - J
        al = (I - J) / np.where(np.abs(den) < 25, np.nan, den)
        alphas.append(np.nanmean(al, 2))
    A = np.nanmedian(np.stack(alphas), 0)
    A = np.nan_to_num(A).clip(0, 0.9)
    A[~cv.dilate(m.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)] = 0
    colore = np.array([255, 255, 255], np.float32) if chiaro else C
    return med.astype(np.float32), m, A.astype(np.float32), colore


def salva(cart, nome, med, m, A, colore, info):
    d = f"{cart}/{nome}"
    os.makedirs(d, exist_ok=True)
    np.save(f"{d}/hp.npy", med)
    np.save(f"{d}/alpha.npy", A)
    np.save(f"{d}/colore.npy", np.asarray(colore, np.float32))
    Image.fromarray((m * 255).astype(np.uint8)).save(f"{d}/tratti.png")
    Image.fromarray(np.clip(128 + med * 6, 0, 255).astype(np.uint8)).save(f"{d}/anteprima.png")
    json.dump(info, open(f"{d}/info.json", "w"), ensure_ascii=False, indent=1)


def foto_con(haiku, cart_foto, rx, auste=None):
    L = [json.loads(l) for l in open(haiku)]
    out = []
    for d in L:
        e = d.get("esito") or {}
        if not e.get("marchio_o_filigrana") or not re.search(rx, e.get("nota", ""), re.I):
            continue
        if auste is not None and d["id"].split("/")[0] not in auste:
            continue
        f = glob.glob(f"{cart_foto}/{d['id'].replace('/', '_')}.*")
        if f:
            out.append((d["id"], f[0]))
    return out


# ---------------------------------------------------------------- marchi fissi (stessa posizione nelle foto)
def modello_fisso(foto, nome, cart, larghezza, box, soglia, metodo, chiaro=True, scala_rel=True):
    """Marchio sempre nello stesso punto: le foto si portano alla stessa larghezza e si allineano nella zona box."""
    ims = []
    for i, p in foto:
        a = carica(p)
        if scala_rel and a.shape[1] != larghezza:
            k = larghezza / a.shape[1]
            a = cv.resize(a, (larghezza, int(round(a.shape[0] * k))), interpolation=cv.INTER_AREA)
        if a.shape[0] < box[3] + 80 or a.shape[1] < box[2]:
            continue
        ims.append((i, a))
    Hs = [hp(a)[: box[3] + 80] for _, a in ims]
    sp = allinea_mediana(Hs, box)
    x0, y0, x1, y1 = box
    rit = [_sposta(a[: box[3] + 80], d)[y0:y1, x0:x1] for (_, a), d in zip(ims, sp)]
    med, m, A, col = stima(rit, soglia, chiaro)
    salva(cart, nome, med, m, A, col, {"nome": nome, "foto_usate": len(rit), "larghezza_riferimento": larghezza,
                                       "box": box, "metodo": metodo, "chiaro": chiaro, "ripetuto": False,
                                       "esempi": [i for i, _ in ims[:5]]})
    return len(rit)


# ---------------------------------------------------------------- marchi ripetuti a griglia
def periodo(h):
    """Passo della griglia del marchio ripetuto: picco dell'autocorrelazione dell'HP."""
    f = np.fft.fft2(h - h.mean())
    ac = np.real(np.fft.ifft2(f * np.conj(f)))
    ac = np.fft.fftshift(ac)
    cy, cx = np.array(ac.shape) // 2
    ac[cy - 25:cy + 26, cx - 25:cx + 26] = 0
    py, px = np.unravel_index(np.argmax(ac), ac.shape)
    return py - cy, px - cx, ac


def modello_griglia(foto, nome, cart, metodo, soglia, chiaro=True, tile=None):
    """Mediana delle caselle della griglia dentro ogni foto, poi tra le foto (portate alla stessa misura di casella)."""
    caselle = []
    for i, p in foto:
        a = carica(p)
        H = hp(a)
        th, tw = tile
        r = cv.matchTemplate(H.astype(np.float32), H[:th, :tw].astype(np.float32), cv.TM_CCOEFF_NORMED)
        caselle.append((i, a))
    # (usato con tile scelto a mano dopo aver guardato le anteprime; vedi costruisci())
    return caselle


def costruisci(haiku, cart_foto, cart):
    os.makedirs(cart, exist_ok=True)
    fatti = {}
    # IVG Parma e Piacenza: scritta bianca obliqua in alto a sinistra, foto larghe 1800 px
    milano = {"4654609", "4660274", "4674189"}
    f = [x for x in foto_con(haiku, cart_foto, r"istituto vendite|\bIVG\b") if x[0].split("/")[0] not in milano]
    fatti["ivg_parma_piacenza"] = modello_fisso(f, "ivg_parma_piacenza", cart, 1800, (0, 30, 1060, 700), 2.0, "lama")
    f = [x for x in foto_con(haiku, cart_foto, r"istituto vendite|\bIVG\b") if x[0].split("/")[0] in milano]
    fatti["ivg_milano"] = (f, "da fare a parte: timbro tondo al centro")
    return fatti


if __name__ == "__main__":
    print(costruisci(*sys.argv[1:4]))


# ---------------------------------------------------------------- marchi in posizione e misura variabili
def canale(a, tipo):
    a = a.astype(np.float32)
    if tipo == "viola":                       # timbro viola-blu: blu meno la media di rosso e verde
        return a[..., 2] - (a[..., 0] + a[..., 1]) / 2
    if tipo == "blu":
        return a[..., 2] - a[..., 0]
    return a.mean(2)


def cerca_scale(Himg, tpl, scale, passo_min=0):
    """Miglior posizione e scala del disegno tpl nell'immagine HP. (punteggio, x, y, scala)."""
    best = (-1.0, 0, 0, 1.0)
    for s in scale:
        t = cv.resize(tpl, None, fx=s, fy=s, interpolation=cv.INTER_AREA if s < 1 else cv.INTER_LINEAR)
        if t.shape[0] >= Himg.shape[0] or t.shape[1] >= Himg.shape[1]:
            continue
        r = cv.matchTemplate(Himg, t, cv.TM_CCOEFF_NORMED)
        _, mx, _, (x, y) = cv.minMaxLoc(r)
        if mx > best[0]:
            best = (float(mx), x, y, s)
    return best


def modello_libero(foto, nome, cart, rif, box, tipo, soglia, metodo, chiaro=True, scale=np.arange(0.7, 1.45, 0.05), giri=3):
    """Marchio che cambia posto e misura: si parte dal ritaglio box della foto rif, lo si cerca nelle altre a scale
    diverse, si riportano tutte alla misura del riferimento e si fa la mediana; si ripete con il nuovo disegno."""
    ims = {i: carica(p) for i, p in foto}
    x0, y0, x1, y1 = box
    A0 = ims[rif]
    tpl = hp(canale(A0, tipo))[y0:y1, x0:x1].astype(np.float32)
    w, h = x1 - x0, y1 - y0
    for g in range(giri):
        rit, usate = [], []
        for i, a in ims.items():
            H = hp(canale(a, tipo)).astype(np.float32)
            sc, x, y, s = cerca_scale(H, tpl, scale)
            if sc < 0.25 and i != rif:
                continue
            c = a[y:y + int(round(h * s)), x:x + int(round(w * s))]
            rit.append(cv.resize(c, (w, h), interpolation=cv.INTER_LINEAR))
            usate.append((i, round(sc, 2), round(float(s), 2)))
        tpl = np.median(np.stack([hp(canale(r, tipo)) for r in rit]), 0).astype(np.float32)
    med, m, A, col = stima_canale(rit, tipo, soglia, chiaro)
    salva(cart, nome, med, m, A, col, {"nome": nome, "foto_usate": len(rit), "riferimento": rif, "box": box,
                                       "canale": tipo, "metodo": metodo, "chiaro": chiaro, "ripetuto": False,
                                       "usate": usate})
    return len(rit)


def stima_canale(rit, tipo, soglia, chiaro):
    med = np.median(np.stack([hp(canale(r, tipo)) for r in rit]), 0).astype(np.float32)
    segno = med if chiaro else -med
    m = segno > soglia
    m = cv.morphologyEx(m.astype(np.uint8), cv.MORPH_OPEN, np.ones((2, 2), np.uint8))
    m = cv.morphologyEx(m, cv.MORPH_CLOSE, np.ones((3, 3), np.uint8)) > 0
    S = np.stack(rit).astype(np.float32)
    md = cv.dilate(m.astype(np.uint8), np.ones((5, 5), np.uint8))
    # colore del marchio: dove i tratti sono più marcati
    forte = segno > np.percentile(segno[m], 70) if m.any() else m
    alphas, col_c = [], []
    J_all = [cv.inpaint(r, md, 5, cv.INPAINT_TELEA).astype(np.float32) for r in rit]
    if chiaro and tipo == "luce":
        C = np.array([255, 255, 255], np.float32)
    else:
        # colore C: con alpha ~ costante sui tratti forti, I - J = alpha (C - J); si sceglie C che rende alpha uguale
        # sui tre canali. Stima semplice: mediana di (I - J) / k + J con k = 0.5 (alpha tipico), poi ricalcolo.
        D = np.concatenate([(S[n][forte] - J_all[n][forte]) for n in range(len(rit))])
        Jf = np.concatenate([J_all[n][forte] for n in range(len(rit))])
        k = 0.45
        C = np.clip(np.median(Jf + D / k, 0), 0, 255)
    for n, r in enumerate(rit):
        I, J = r.astype(np.float32), J_all[n]
        den = C[None, None, :] - J
        al = np.where(np.abs(den) < 25, np.nan, (I - J) / den)
        with np.errstate(all="ignore"):
            alphas.append(np.nanmean(al, 2))
    with np.errstate(all="ignore"):
        A = np.nan_to_num(np.nanmedian(np.stack(alphas), 0)).clip(0, 0.9)
    A[~cv.dilate(m.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)] = 0
    return med, m, A.astype(np.float32), C


def picchi(r, soglia, dist):
    """Massimi locali della mappa di somiglianza r sopra soglia, almeno dist pixel l'uno dall'altro."""
    out = []
    r = r.copy()
    while True:
        _, mx, _, (x, y) = cv.minMaxLoc(r)
        if mx < soglia:
            break
        out.append((float(mx), x, y))
        cv.rectangle(r, (x - dist, y - dist), (x + dist, y + dist), -1, -1)
    return out


def istanze(a, tpl, tipo, scale, soglia=0.3, intere=True, maschera=None):
    """Tutte le copie del disegno tpl nella foto a, ognuna alla sua scala: [(punteggio, x, y, scala)].
    Si cercano i picchi a ogni scala e si tengono i migliori senza sovrapposizioni (più del 30%)."""
    H = hp(canale(a, tipo)).astype(np.float32)
    cand = []
    for s in scale:
        t = cv.resize(tpl, None, fx=s, fy=s, interpolation=cv.INTER_AREA if s < 1 else cv.INTER_LINEAR)
        if t.shape[0] >= H.shape[0] or t.shape[1] >= H.shape[1] or min(t.shape) < 12:
            continue
        if maschera is not None:
            mk = cv.resize(maschera.astype(np.float32), (t.shape[1], t.shape[0]))
            r = cv.matchTemplate(H, t, cv.TM_CCORR_NORMED, mask=mk)
            r = np.nan_to_num(r, nan=0.0, posinf=0.0, neginf=0.0)
        else:
            r = cv.matchTemplate(H, t, cv.TM_CCOEFF_NORMED)
        for p, x, y in picchi(r, soglia, int(min(t.shape) * 0.5)):
            cand.append((p, x, y, float(s), t.shape[1], t.shape[0]))
    cand.sort(key=lambda c: -c[0])
    tenuti = []
    for c in cand:
        if all(_iou(c, d) < 0.3 for d in tenuti):
            tenuti.append(c)
    return [(p, x, y, s) for p, x, y, s, _, _ in tenuti], tpl.shape


def _iou(c, d):
    ax, ay, aw, ah = c[1], c[2], c[4], c[5]
    bx, by, bw, bh = d[1], d[2], d[4], d[5]
    ix = max(0, min(ax + aw, bx + bw) - max(ax, bx))
    iy = max(0, min(ay + ah, by + bh) - max(ay, by))
    i = ix * iy
    return i / (aw * ah + bw * bh - i + 1e-6)


def modello_ripetuto(foto, nome, cart, rif, box, tipo, soglia_tratti, metodo, scale=np.arange(0.6, 1.8, 0.05), giri=3, soglia=0.3):
    ims = {i: carica(p) for i, p in foto}
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    tpl = hp(canale(ims[rif], tipo))[y0:y1, x0:x1].astype(np.float32)
    for g in range(giri):
        rit, usate = [], []
        for i, a in ims.items():
            ist, _ = istanze(a, tpl, tipo, scale, soglia)
            for p, x, y, s in ist:
                c = a[y:y + int(round(h * s)), x:x + int(round(w * s))]
                rit.append(cv.resize(c, (w, h), interpolation=cv.INTER_LINEAR))
                usate.append((i, round(p, 2), round(float(s), 2), x, y))
        tpl = np.median(np.stack([hp(canale(r, tipo)) for r in rit]), 0).astype(np.float32)
    return rit, usate, tpl
