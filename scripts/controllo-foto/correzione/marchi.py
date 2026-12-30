"""Ricerca e pulizia dei marchi dei portali con i modelli ricavati dall'archivio (modelli_marchi.py), senza OCR.

trova(a)            → copie dei marchi nella foto: [{"modello","punteggio","x","y","scala","w","h"}]
maschera(a, copie)  → maschera dei soli tratti dei marchi trovati
pulisci(a, copie)   → foto pulita (LaMa sui tratti; sottrazione del modello per i marchi semitrasparenti grandi)
residuo(b, copie)   → quanto il marchio si riconosce ancora nello stesso punto dopo la pulizia
"""
from __future__ import annotations

import json
import os

import cv2 as cv
import numpy as np
from PIL import Image

BASE = os.path.expanduser("~/Library/Application Support/AsteControlloFoto")
CART = f"{BASE}/marchi"
LAMA = os.path.expanduser("~/Library/Application Support/AstePulizia/lama/lama_fp32.onnx")
LATO_RICERCA = 1200        # la ricerca lavora su una copia ridotta (lato lungo); la pulizia sulla foto vera
_rete = None
_M = None

# soglie di somiglianza (tarate sulle foto dell'archivio con e senza marchio: vedi taratura.json)
SOGLIE = {"ivg_parma_piacenza": 0.30, "ivg_milano": 0.30, "pbg": 0.28, "ag_logo": 0.30, "ag_www": 0.25}
CANALE = {"ivg_milano": "viola"}
CONTORNI = {"ivg_parma_piacenza": 0.20}
MARGINE = {"ivg_parma_piacenza": 6}
# la sottrazione della goccia PBG lascia la goccia visibile (prova 28/12): si usa LaMa su tutta la goccia
SOTTRAI_GOCCIA = False


def hp(g, s=4.0):
    g = g.astype(np.float32)
    return g - cv.GaussianBlur(g, (0, 0), s)


def canale(a, tipo):
    a = a.astype(np.float32)
    if tipo == "viola":
        return a[..., 2] - (a[..., 0] + a[..., 1]) / 2
    return a.mean(2)


def modelli():
    global _M
    if _M is None:
        _M = {}
        for nome in sorted(os.listdir(CART)):
            d = f"{CART}/{nome}"
            if not os.path.exists(f"{d}/info.json"):
                continue
            m = {"nome": nome, "info": json.load(open(f"{d}/info.json")), "hp": np.load(f"{d}/hp.npy").astype(np.float32),
                 "tratti": np.array(Image.open(f"{d}/tratti.png")) > 0}
            for k in ("alpha", "colore"):
                if os.path.exists(f"{d}/{k}.npy"):
                    m[k] = np.load(f"{d}/{k}.npy")
            if os.path.exists(f"{d}/forma.png"):
                m["forma"] = np.array(Image.open(f"{d}/forma.png")) > 0
            _M[nome] = m
    return _M


def _picchi(r, soglia, dist):
    out = []
    r = r.copy()
    for _ in range(40):
        _, mx, _, (x, y) = cv.minMaxLoc(r)
        if mx < soglia:
            break
        out.append((float(mx), x, y))
        cv.rectangle(r, (x - dist, y - dist), (x + dist, y + dist), -1, -1)
    return out


def _iou(a, b):
    ix = max(0, min(a["x"] + a["w"], b["x"] + b["w"]) - max(a["x"], b["x"]))
    iy = max(0, min(a["y"] + a["h"], b["y"] + b["h"]) - max(a["y"], b["y"]))
    i = ix * iy
    return i / (a["w"] * a["h"] + b["w"] * b["h"] - i + 1e-6)


def _scale(m, W):
    i = m["info"]
    if m["nome"] == "ivg_parma_piacenza":        # stessa misura in proporzione alla larghezza della foto
        s0 = W / i["larghezza_riferimento"]
        return s0 * np.arange(0.88, 1.13, 0.04)
    if m["nome"] == "ivg_milano":
        return np.arange(0.6, 1.9, 0.05) * W / 1024
    if m["nome"] == "pbg":
        return np.arange(0.5, 2.6, 0.05) * W / 640
    lo, hi = i.get("scale", [0.4, 1.6])
    return np.arange(lo, hi, 0.05) * W / 800


def trova(a, soglie=None, solo=None):
    """Copie dei marchi nella foto, nelle coordinate della foto vera."""
    soglie = soglie or SOGLIE
    H, W = a.shape[:2]
    k = min(1.0, LATO_RICERCA / max(H, W))
    ar = cv.resize(a, (int(W * k), int(H * k)), interpolation=cv.INTER_AREA) if k < 1 else a
    out = []
    cache = {}
    for nome, m in modelli().items():
        if solo and nome not in solo:
            continue
        tipo = CANALE.get(nome, "luce")
        if tipo not in cache:
            cache[tipo] = hp(canale(ar, tipo))
        Hr = cache[tipo]
        cand = []
        for s in _scale(m, W):
            sr = s * k
            t = cv.resize(m["hp"], None, fx=sr, fy=sr, interpolation=cv.INTER_AREA if sr < 1 else cv.INTER_LINEAR)
            if t.shape[0] >= Hr.shape[0] or t.shape[1] >= Hr.shape[1] or min(t.shape) < 10:
                continue
            r = cv.matchTemplate(Hr, t, cv.TM_CCOEFF_NORMED)
            r = np.nan_to_num(r, nan=0.0, posinf=0.0, neginf=0.0)
            if nome in CONTORNI:
                # stessa ricerca sui soli contorni (valore assoluto): vale quando il marchio su fondo scuro è pieno e
                # su fondo chiaro è a contorno. Conta solo se molto più alta (scarto tarato sulle foto senza marchio).
                if ("abs", tipo) not in cache:
                    cache[("abs", tipo)] = cv.GaussianBlur(np.abs(Hr), (0, 0), 1.5)
                ta = cv.GaussianBlur(np.abs(t), (0, 0), 1.5)
                ra = np.nan_to_num(cv.matchTemplate(cache[("abs", tipo)], ta, cv.TM_CCOEFF_NORMED), nan=0.0, posinf=0.0, neginf=0.0)
                r = np.maximum(r, ra - CONTORNI[nome])
            # zone quasi piatte (pagina bianca, cielo): la somiglianza normalizzata non vale nulla
            th, tw = t.shape
            mu = cv.boxFilter(Hr, -1, (tw, th), normalize=True, anchor=(0, 0), borderType=cv.BORDER_CONSTANT)
            mu2 = cv.boxFilter(Hr * Hr, -1, (tw, th), normalize=True, anchor=(0, 0), borderType=cv.BORDER_CONSTANT)
            sd = np.sqrt(np.maximum(mu2 - mu * mu, 0))[: r.shape[0], : r.shape[1]]
            r[sd < 0.25 * float(t.std()) + 0.4] = 0
            r[r > 0.995] = 0
            for p, x, y in _picchi(r, soglie[nome] - 0.05, max(4, int(min(t.shape) * 0.5))):
                cand.append({"modello": nome, "punteggio": round(p, 3), "x": int(x / k), "y": int(y / k), "scala": float(s),
                             "w": int(t.shape[1] / k), "h": int(t.shape[0] / k)})
        cand.sort(key=lambda c: -c["punteggio"])
        tenuti = []
        for c in cand:
            if c["punteggio"] >= soglie[nome] and all(_iou(c, d) < 0.25 for d in tenuti):
                tenuti.append(c)
        # i marchi ripetuti: dopo la prima copia sicura si accettano anche copie un po' più deboli
        if tenuti and m["info"].get("ripetuto"):
            for c in cand:
                if c["punteggio"] >= soglie[nome] - 0.05 and all(_iou(c, d) < 0.25 for d in tenuti):
                    tenuti.append(c)
        if len(tenuti) >= 2 and m["info"].get("ripetuto"):
            # sulle posizioni della griglia basta una somiglianza più bassa: il posto è già dato dalle copie certe
            tenuti += _griglia(a, m, tenuti, 0.6 * soglie[nome])
        out += tenuti
    return out


def _griglia(a, m, tenuti, soglia):
    """Marchio ripetuto a griglia: dai passi tra le copie trovate si ricavano le altre posizioni, anche quelle
    tagliate dal bordo, e si tiene ogni posizione in cui la parte visibile somiglia al modello."""
    H, W = a.shape[:2]
    w, h = tenuti[0]["w"], tenuti[0]["h"]
    passi = []
    for i, p in enumerate(tenuti):
        for q in tenuti[i + 1:]:
            d = (q["x"] - p["x"], q["y"] - p["y"])
            if abs(d[0]) > 0.5 * w or abs(d[1]) > 0.5 * h:
                passi += [d, (-d[0], -d[1])]
    if not passi:
        return []
    lum = a.astype(np.float32).mean(2) if a.ndim == 3 else a.astype(np.float32)
    if CANALE.get(m["nome"]) == "viola" and a.ndim == 3:
        lum = a[..., 2].astype(np.float32) - 0.5 * (a[..., 0] + a[..., 1])
    hpI = hp(lum)
    t = cv.resize(m["hp"].astype(np.float32), (w, h), interpolation=cv.INTER_AREA)
    viste = {(c["x"], c["y"]) for c in tenuti}
    coda = [(c["x"], c["y"]) for c in tenuti]
    nuovi = []
    while coda and len(viste) < 60:
        x, y = coda.pop()
        for dx, dy in passi:
            nx, ny = x + dx, y + dy
            if nx <= -w or ny <= -h or nx >= W or ny >= H:
                continue
            if any(abs(nx - vx) < 0.3 * w and abs(ny - vy) < 0.3 * h for vx, vy in viste):
                continue
            viste.add((nx, ny))
            X0, Y0, X1, Y1 = max(0, nx), max(0, ny), min(W, nx + w), min(H, ny + h)
            if (X1 - X0) * (Y1 - Y0) < 0.2 * w * h:
                continue
            # piccolo assestamento di ±4 px sulla parte visibile
            best, bx, by = -1, nx, ny
            for ox in range(-4, 5, 2):
                for oy in range(-4, 5, 2):
                    x0, y0 = nx + ox, ny + oy
                    A0, B0, A1, B1 = max(0, x0), max(0, y0), min(W, x0 + w), min(H, y0 + h)
                    if A1 - A0 < 8 or B1 - B0 < 8:
                        continue
                    pi = hpI[B0:B1, A0:A1].ravel(); pt = t[B0 - y0:B1 - y0, A0 - x0:A1 - x0].ravel()
                    pi = pi - pi.mean(); pt = pt - pt.mean()
                    r = float(pi @ pt / (np.linalg.norm(pi) * np.linalg.norm(pt) + 1e-6))
                    if r > best:
                        best, bx, by = r, x0, y0
            if best >= soglia:
                c = dict(tenuti[0]); c.update(x=int(bx), y=int(by), punteggio=round(best, 3), da_griglia=True)
                nuovi.append(c); coda.append((bx, by))
    return nuovi


def _incolla(shape, mm, c, dil=0):
    """Maschera mm (alla misura del modello) portata nella posizione della copia c."""
    H, W = shape
    w, h = c["w"], c["h"]
    r = cv.resize(mm.astype(np.uint8), (w, h), interpolation=cv.INTER_NEAREST)
    if dil:
        r = cv.dilate(r, cv.getStructuringElement(cv.MORPH_ELLIPSE, (2 * dil + 1, 2 * dil + 1)))
    out = np.zeros((H, W), bool)
    x0, y0 = c["x"], c["y"]
    X0, Y0, X1, Y1 = max(0, x0), max(0, y0), min(W, x0 + w), min(H, y0 + h)
    if X1 > X0 and Y1 > Y0:
        out[Y0:Y1, X0:X1] = r[Y0 - y0:Y1 - y0, X0 - x0:X1 - x0] > 0
    return out


def maschera(shape, copie, larga=False, stretta=False):
    """stretta (Daniele, 30/12 sera): solo i tratti del marchio, allargati di un pixel, senza margine: si usa quando
    la pulizia normale ha cambiato porte, finestre, balconi o scale."""
    H, W = shape
    m = np.zeros((H, W), bool)
    for c in copie:
        mm = modelli()[c["modello"]]
        if stretta:
            m |= _incolla((H, W), mm["tratti"], c, max(1, int(round(c["w"] / mm["hp"].shape[1]))))
            continue
        d = max(2, int(round(c["w"] / mm["hp"].shape[1] * (4 if larga else 2))))
        if larga:
            d += max(2, int(0.004 * max(H, W)))
        # marchi a contorno: LaMa lascia la sagoma piena delle lettere se la maschera non supera l'alone (provato su 4676991/01, 4653733/02)
        d += int(round(MARGINE.get(c["modello"], 0) * c["w"] / mm["hp"].shape[1]))
        m |= _incolla((H, W), mm["tratti"], c, d)
    return m


def _rete_lama():
    global _rete
    if _rete is None:
        _rete = cv.dnn.readNet(LAMA)
    return _rete


def _lama512(img, mk):
    net = _rete_lama()
    h, w = mk.shape
    x = cv.resize(img, (512, 512), interpolation=cv.INTER_AREA).astype(np.float32) / 255
    m = (cv.resize(mk.astype(np.uint8), (512, 512), interpolation=cv.INTER_NEAREST) > 0).astype(np.float32)
    net.setInput(x.transpose(2, 0, 1)[None], "image")
    net.setInput(m[None, None], "mask")
    o = net.forward()[0].transpose(1, 2, 0)
    return cv.resize(np.clip(o, 0, 255).astype(np.uint8), (w, h), interpolation=cv.INTER_CUBIC)


def lama(a, m, finestra=512):
    """LaMa a risoluzione piena: la zona da cancellare si lavora a finestre di 512 px (sovrapposte), così i tratti
    sottili non si perdono rimpicciolendo la foto."""
    out = a.copy()
    H, W = m.shape
    if not m.any():
        return out
    ys, xs = np.where(m)
    if (xs.max() - xs.min()) < finestra * 0.7 and (ys.max() - ys.min()) < finestra * 0.7 and max(H, W) > finestra:
        cx, cy = (xs.max() + xs.min()) // 2, (ys.max() + ys.min()) // 2
        boxes = [(cx - finestra // 2, cy - finestra // 2)]
    else:
        passo = int(finestra * 0.75)
        boxes = [(x, y) for y in range(ys.min() - 32, ys.max() + 1, passo) for x in range(xs.min() - 32, xs.max() + 1, passo)]
    rest = m.copy()
    for x0, y0 in boxes:
        X0 = int(min(max(0, x0), max(0, W - finestra)))
        Y0 = int(min(max(0, y0), max(0, H - finestra)))
        X1, Y1 = min(W, X0 + finestra), min(H, Y0 + finestra)
        mk = rest[Y0:Y1, X0:X1]
        if not mk.any():
            continue
        o = _lama512(out[Y0:Y1, X0:X1], mk)
        f = cv.GaussianBlur(mk.astype(np.float32), (0, 0), 1.2)
        f = np.maximum(f, mk)[..., None]
        out[Y0:Y1, X0:X1] = (out[Y0:Y1, X0:X1] * (1 - f) + o * f).astype(np.uint8)
        # i pixel interni (lontani dal bordo della finestra) sono fatti
        inn = np.zeros_like(mk)
        b = 24
        inn[b if Y0 > 0 else 0:(Y1 - Y0) - (b if Y1 < H else 0), b if X0 > 0 else 0:(X1 - X0) - (b if X1 < W else 0)] = True
        rest[Y0:Y1, X0:X1] &= ~inn
    return out


def _sottrai_alpha(a, c, mm):
    """Sottrazione esatta: J = (I - alpha*C) / (1 - alpha), con trasparenza e colore del modello."""
    H, W = a.shape[:2]
    w, h = c["w"], c["h"]
    A = cv.resize(mm["alpha"], (w, h), interpolation=cv.INTER_LINEAR)
    C = np.asarray(mm["colore"], np.float32)
    x0, y0 = c["x"], c["y"]
    X0, Y0, X1, Y1 = max(0, x0), max(0, y0), min(W, x0 + w), min(H, y0 + h)
    al = A[Y0 - y0:Y1 - y0, X0 - x0:X1 - x0][..., None]
    I = a[Y0:Y1, X0:X1].astype(np.float32)
    J = (I - al * C) / np.maximum(1 - al, 0.15)
    out = a.copy()
    out[Y0:Y1, X0:X1] = np.clip(J, 0, 255).astype(np.uint8)
    return out


def _sottrai_forma(a, c, mm):
    """PBG: la goccia bianca semitrasparente ha trasparenza costante. Si stima foto per foto dal salto di luminosità
    sul bordo (dentro contro fuori) e si sottrae; le lettere poi vanno a LaMa."""
    H, W = a.shape[:2]
    F = _incolla((H, W), mm["forma"], c)
    if F.sum() < 50:
        return a
    k = max(2, int(c["w"] * 0.03))
    ker = cv.getStructuringElement(cv.MORPH_ELLIPSE, (2 * k + 1, 2 * k + 1))
    dentro = F & ~cv.erode(F.astype(np.uint8), ker).astype(bool)
    fuori = cv.dilate(F.astype(np.uint8), ker).astype(bool) & ~F
    T = _incolla((H, W), mm["tratti"], c, 2)
    dentro &= ~T
    I = a.astype(np.float32)
    # per ogni punto del bordo interno il vicino esterno (sfocatura su fuori, normalizzata)
    sig = 2.0 * k
    num = cv.GaussianBlur(I * fuori[..., None], (0, 0), sig)
    den = cv.GaussianBlur(fuori.astype(np.float32), (0, 0), sig)[..., None]
    est = num / np.maximum(den, 1e-3)
    Ii, Ie = I[dentro], est[dentro]
    ok = (255 - Ie).min(1) > 30
    if ok.sum() < 20:
        return a
    al = np.median(((Ii[ok] - Ie[ok]) / (255 - Ie[ok])).mean(1))
    al = float(np.clip(al, 0.02, 0.7))
    out = I.copy()
    out[F] = (I[F] - al * 255) / (1 - al)
    return np.clip(out, 0, 255).astype(np.uint8)


def pulisci(a, copie, larga=False, stretta=False, proteggi=None):
    """Toglie i marchi trovati. Restituisce (foto, cosa è stato fatto).
    stretta: maschera sui soli tratti del marchio; proteggi: pixel che LaMa non deve toccare (linee della casa)."""
    if not copie:
        return a, []
    H, W = a.shape[:2]
    b = a
    fatto = []
    per = {}
    for c in copie:
        per.setdefault(c["modello"], []).append(c)
    m_lama = np.zeros((H, W), bool)
    for nome, cs in per.items():
        mm = modelli()[nome]
        metodo = mm["info"].get("metodo", "lama")
        if metodo == "sottrazione" and "alpha" in mm:
            for c in cs:
                b = _sottrai_alpha(b, c, mm)
            # residui: i tratti più marcati vanno comunque a LaMa
            for c in cs:
                forte = mm["alpha"] > (0.30 if not larga else 0.15)
                m_lama |= _incolla((H, W), forte, c, 2 if not larga else 4)
            fatto.append(f"{_nome(nome)}: sottrazione del modello e LaMa sui residui ({len(cs)})")
        elif metodo == "sottrazione_forma" and not SOTTRAI_GOCCIA:
            for c in cs:
                m_lama |= _incolla((H, W), mm["forma"], c, max(3, int(c["w"] * (0.02 if not larga else 0.04))))
            fatto.append(f"{_nome(nome)}: LaMa su tutta la goccia ({len(cs)})")
        elif metodo == "sottrazione_forma":
            for c in cs:
                b = _sottrai_forma(b, c, mm)
            m_lama |= maschera((H, W), cs, larga)
            # bordo della goccia: sottile anello a LaMa
            for c in cs:
                F = _incolla((H, W), mm["forma"], c)
                k = max(2, int(c["w"] * (0.012 if not larga else 0.025)))
                ker = cv.getStructuringElement(cv.MORPH_ELLIPSE, (2 * k + 1, 2 * k + 1))
                m_lama |= cv.dilate(F.astype(np.uint8), ker).astype(bool) & ~cv.erode(F.astype(np.uint8), ker).astype(bool)
            fatto.append(f"{_nome(nome)}: sottrazione della goccia e LaMa sulle lettere ({len(cs)})")
        else:
            m_lama |= maschera((H, W), cs, larga, stretta)
            fatto.append(f"{_nome(nome)}: LaMa sui tratti ({len(cs)})" + (", tentativo stretto" if stretta else ""))
    if proteggi is not None:
        m_lama &= ~proteggi
    b = lama(b, m_lama)
    return b, fatto


def residuo(b, copie):
    """Somiglianza col modello nello stesso punto, dopo la pulizia (0 = sparito)."""
    out = 0.0
    for c in copie:
        mm = modelli()[c["modello"]]
        tipo = CANALE.get(c["modello"], "luce")
        H, W = b.shape[:2]
        pad = max(6, int(c["w"] * 0.05))
        x0, y0 = max(0, c["x"] - pad), max(0, c["y"] - pad)
        x1, y1 = min(W, c["x"] + c["w"] + pad), min(H, c["y"] + c["h"] + pad)
        reg = hp(canale(b[y0:y1, x0:x1], tipo))
        t = cv.resize(mm["hp"], (c["w"], c["h"]), interpolation=cv.INTER_AREA)
        if t.shape[0] > reg.shape[0] or t.shape[1] > reg.shape[1]:
            t = t[:reg.shape[0], :reg.shape[1]]
        r = cv.matchTemplate(reg.astype(np.float32), t.astype(np.float32), cv.TM_CCOEFF_NORMED)
        out = max(out, float(r.max()))
    return out


NOMI = {"ivg_parma_piacenza": "IVG Parma e Piacenza", "ivg_milano": "IVG Milano", "pbg": "PBG",
        "ag_logo": "logo Aste Giudiziarie", "ag_www": "scritta www.astegiudiziarie.it"}


def _nome(n):
    return NOMI.get(n, n)
