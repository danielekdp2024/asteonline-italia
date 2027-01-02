"""OWLv2 in locale (Daniele, 1/1/2027 sera): rilevatore a vocabolario libero per foto appese, cornici, foto sul frigorifero
e veicoli. Modello Google owlv2-base-patch16-ensemble (licenza Apache 2.0, uso commerciale permesso), versione ONNX
quantizzata di Xenova su huggingface.co, pagina alla versione 3e255bc9bf304b3358a8c1945c0a9514eefe7f10, file in
~/Library/Application Support/AsteControlloFoto/modelli/owlv2 (impronte in SHA256.txt, controllate a ogni avvio).
Gira solo con onnxruntime sulla CPU, senza rete: nessuna foto esce dal Mac. Il tokenizer BPE di CLIP è scritto qui sotto
(in pochi righe, dal tokenizer.json scaricato) per non aggiungere librerie.
"""
from __future__ import annotations

import functools
import hashlib
import json
import os
import re

import numpy as np
from PIL import Image

CARTELLA = os.path.expanduser("~/Library/Application Support/AsteControlloFoto/modelli/owlv2")
IMPRONTA = "af8d6a041e4114b06eafabb03047350c7b8f136670a3f8afc7e73c5a74c2b24b"
LATO = 960
MEDIA = np.array([0.48145466, 0.4578275, 0.40821073], np.float32)
DEV = np.array([0.26862954, 0.26130258, 0.27577711], np.float32)


@functools.lru_cache(1)
def _bpe():
    t = json.load(open(f"{CARTELLA}/tokenizer.json"))
    voc = t["model"]["vocab"]
    merges = t["model"]["merges"]
    ranks = {tuple(m.split(" ") if isinstance(m, str) else m): i for i, m in enumerate(merges)}
    bs = list(range(ord("!"), ord("~") + 1)) + list(range(ord("¡"), ord("¬") + 1)) + list(range(ord("®"), ord("ÿ") + 1))
    cs, n = bs[:], 0
    for b in range(256):
        if b not in bs:
            bs.append(b); cs.append(256 + n); n += 1
    return voc, ranks, dict(zip(bs, map(chr, cs)))


def _parola(w):
    voc, ranks, b2u = _bpe()
    s = list("".join(b2u[b] for b in w.encode()))
    s[-1] += "</w>"
    while len(s) > 1:
        cop = [(ranks.get((s[i], s[i + 1]), 1e12), i) for i in range(len(s) - 1)]
        r, i = min(cop)
        if r == 1e12:
            break
        s = s[:i] + [s[i] + s[i + 1]] + s[i + 2:]
    return [voc[x] for x in s]


def token(testo, n=16):
    voc, _, _ = _bpe()
    ids = [voc["<|startoftext|>"]]
    for w in re.findall(r"[a-z]+|[0-9]|[^\sa-z0-9]+", testo.lower()):
        ids += _parola(w)
    ids = (ids + [voc["<|endoftext|>"]])[:n]
    m = [1] * len(ids) + [0] * (n - len(ids))
    return ids + [voc["<|endoftext|>"]] * (n - len(ids)), m


@functools.lru_cache(1)
def _sessione():
    import onnxruntime as ort
    p = f"{CARTELLA}/model_quantized.onnx"
    h = hashlib.sha256(open(p, "rb").read()).hexdigest()
    if h != IMPRONTA:
        raise RuntimeError(f"OWLv2: impronta del modello diversa ({h})")
    o = ort.SessionOptions()
    # OWL_THREADS: fili per processo quando si correggono più foto in parallelo (misura dei tempi, 1/1/2027)
    o.intra_op_num_threads = int(os.environ.get("OWL_THREADS") or os.cpu_count() or 4)
    return ort.InferenceSession(p, o, providers=["CPUExecutionProvider"])


def _pixel(im):
    """Come Owlv2ImageProcessor: riscala, riempie a quadrato in basso e a destra con 0,5, porta a 960, normalizza."""
    a = np.asarray(im.convert("RGB"), np.float32) / 255.0
    h, w = a.shape[:2]
    L = max(h, w)
    q = np.full((L, L, 3), 0.5, np.float32)
    q[:h, :w] = a
    q = np.asarray(Image.fromarray((q * 255).round().astype(np.uint8)).resize((LATO, LATO), Image.BICUBIC), np.float32) / 255.0
    q = (q - MEDIA) / DEV
    return q.transpose(2, 0, 1)[None], L


def rileva(im, domande, soglia=0.1):
    """[(domanda migliore, punteggio, (x, y, w, h) in pixel di im, {domanda: punteggio})] con punteggio >= soglia."""
    ids, m = zip(*[token(d) for d in domande])
    px, L = _pixel(im)
    lo, bx = _sessione().run(["logits", "pred_boxes"], {"input_ids": np.array(ids, np.int64),
                                                         "attention_mask": np.array(m, np.int64), "pixel_values": px})[:2]
    p = 1 / (1 + np.exp(-lo[0]))
    W, H = im.size
    out = []
    for k in np.where(p.max(1) >= soglia)[0]:
        j = int(p[k].argmax())
        cx, cy, w, h = bx[0, k] * L
        x0, y0 = max(0.0, cx - w / 2), max(0.0, cy - h / 2)
        x1, y1 = min(W, cx + w / 2), min(H, cy + h / 2)
        if x1 - x0 > 1 and y1 - y0 > 1:
            out.append((domande[j], float(p[k, j]), (x0, y0, x1 - x0, y1 - y0),
                        {d: round(float(p[k, q]), 3) for q, d in enumerate(domande)}))
    return nms(out)


def iou(a, b):
    ax, ay, aw, ah = a; bx, by, bw, bh = b
    ix = max(0, min(ax + aw, bx + bw) - max(ax, bx)); iy = max(0, min(ay + ah, by + bh) - max(ay, by))
    i = ix * iy
    return i / (aw * ah + bw * bh - i + 1e-9)


def nms(r, t=0.5):
    """Toglie i riquadri doppi; a parità di posto resta quello col punteggio più alto."""
    tenuti = []
    for x in sorted(r, key=lambda x: -x[1]):
        if all(iou(x[2], y[2]) < t for y in tenuti):
            tenuti.append(x)
    return tenuti


def a_riquadri(im, domande, soglia=0.1, griglie=(1, 2)):
    """Foto intera e riquadri sovrapposti (griglia 2x2 con margine del 15%): il modello lavora a 960 px, i riquadri
    ingranditi trovano le cose piccole."""
    W, H = im.size
    out = []
    for n in griglie:
        tw, th = (W, H) if n == 1 else (W / n * 1.3, H / n * 1.3)
        for i in range(n):
            for j in range(n):
                x0 = 0 if n == 1 else max(0, min(W - tw, i * W / n - 0.15 * W / n))
                y0 = 0 if n == 1 else max(0, min(H - th, j * H / n - 0.15 * H / n))
                cr = im.crop((int(x0), int(y0), int(x0 + tw), int(y0 + th)))
                for d, s, (x, y, w, h), tutti in rileva(cr, domande, soglia):
                    out.append((d, s, (x0 + x, y0 + y, w, h), tutti))
    return nms(out)
