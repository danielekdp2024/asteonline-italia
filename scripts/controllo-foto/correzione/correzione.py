"""Correzione automatica delle foto prima della pubblicazione (regole di Daniele, 28/12/2026).

Le foto non si scartano: si correggono. Haiku serve solo a scegliere quali foto guardare; a decidere che cosa
toccare è la maschera trovata sulla foto dagli strumenti locali (Apple Vision, OCR di macOS).

Regole:
- solo il volto visibile: sfocatura forte con alone grigio sul volto;
- corpo ben visibile (anche di spalle o parziale): si cancella la persona e si ricostruisce lo sfondo con LaMa;
  se la persona è troppo grande o LaMa non ci riesce, si sfoca tutta la figura;
- filigrane e marchi: se stanno sul bordo si taglia la fascia, altrimenti si cancellano con LaMa;
- targhe leggibili: si sfoca la targa;
- volti in foto vere incorniciate o in TV: si sfoca il volto. Quadri, immagini sacre e poster restano (decide
  Haiku sul solo ritaglio del volto, nella fase «volti»);
- nessuna persona, sagoma minuscola o persona già coperta dal perito: la foto non si tocca.
Dopo la correzione la foto si ricontrolla con gli stessi strumenti. Se si vede ancora qualcosa si riprova una volta,
più forte, e poi la foto si ferma per il rapporto.

Uso:
  correzione.py analizza <lista.json> <cartella>   → <cartella>/analisi.jsonl e i ritagli dei volti da classificare
  correzione.py applica  <lista.json> <cartella>   → <cartella>/esiti.jsonl, <cartella>/dopo/*.jpg
(lista.json: [{"id","path","gruppo": persone|targhe|marchi, ...}]; tra le due fasi gira volti_haiku.mts)
"""
from __future__ import annotations

import json
import math
import os
import re
import subprocess
import sys
import tempfile
import time

import cv2 as cv
import numpy as np
from PIL import Image, ImageOps

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # metodi.py: copia di pulizia/metodi.py (PR 118)
import metodi  # noqa: E402  (OCR di macOS e regole delle scritte, già approvate il 21/12)

BASE = os.path.expanduser("~/Library/Application Support/AsteControlloFoto")
PERSONE = f"{BASE}/persone"
LAMA = os.path.expanduser("~/Library/Application Support/AstePulizia/lama/lama_fp32.onnx")
_rete = None

# soglie
CORPO_ALTEZZA = 0.12     # persona «ben visibile» se alta almeno il 12% della foto…
CORPO_AREA = 0.008       # …o se copre almeno lo 0,8% della foto
RUMORE = 0.0006          # macchie più piccole: ignorate
LAMA_MAX = 0.20          # oltre il 20% della foto LaMa non ricostruisce bene: si sfoca la figura
VOLTO_MIN = 0.018        # volti più piccoli dell'1,8% del lato corto: non riconoscibili


def carica(p):
    im = Image.open(p)
    im = ImageOps.exif_transpose(im)
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA")
        fondo = Image.new("RGBA", im.size, (255, 255, 255, 255))
        im = Image.alpha_composite(fondo, im)
    return np.array(im.convert("RGB"))


class VisionErrore(Exception):
    pass


def vision(a):
    """Volti, corpi e maschera delle persone (unione delle istanze e delle segmentazioni attorno ai corpi)."""
    H, W = a.shape[:2]
    with tempfile.TemporaryDirectory() as d:
        r = None
        for est in ("png", "jpg"):           # se Vision va in crash sul PNG si riprova una volta in JPEG
            f = f"{d}/in.{est}"
            Image.fromarray(a).save(f, quality=95)
            try:
                p = subprocess.run([PERSONE, f, d], capture_output=True, text=True, timeout=120)
                r = json.loads(p.stdout)
                break
            except subprocess.TimeoutExpired:
                err = "Apple Vision non risponde entro 120 s"
            except ValueError:
                err = f"Apple Vision in crash (uscita {p.returncode})"
        if r is None:
            raise VisionErrore(err + " anche al secondo tentativo")
        ist = np.zeros((H, W), bool)
        for p in r.get("persone", []):
            m = np.array(Image.open(p["file"]).convert("L").resize((W, H)))
            ist |= m > 127
        seg = np.zeros((H, W), bool)
        for p in r.get("ritagli", []):
            m = np.array(Image.open(p["file"]).convert("L").resize((p["w"], p["h"])))
            (ist if p.get("istanza") else seg)[p["y"]:p["y"] + p["h"], p["x"]:p["x"] + p["w"]] |= m > 127
    return r.get("volti", []), r.get("corpi", []), ist, seg


def componenti(ist, seg, corpi):
    """Le singole persone: macchie della maschera. Quelle della sola segmentazione valgono se toccano un corpo sicuro."""
    H, W = ist.shape
    tutto = (ist | seg).astype(np.uint8)
    n, lab, st, _ = cv.connectedComponentsWithStats(tutto, 8)
    out = []
    for i in range(1, n):
        x, y, w, h, area = st[i]
        if area < RUMORE * W * H:
            continue
        m = lab == i
        da_istanza = (m & ist).sum() > 0.3 * area
        corpo = any(c["conf"] >= 0.5 and _sovrappone((x, y, w, h), c["box"]) for c in corpi)
        if not (da_istanza or corpo):
            continue
        grande = h >= CORPO_ALTEZZA * H or area >= CORPO_AREA * W * H
        out.append({"mask": m, "box": (int(x), int(y), int(w), int(h)), "area": area / (W * H), "grande": bool(grande)})
    return out


def _sovrappone(a, b):
    ax, ay, aw, ah = a
    bx, by, bw, bh = b
    ix = max(0, min(ax + aw, bx + bw) - max(ax, bx))
    iy = max(0, min(ay + ah, by + bh) - max(ay, by))
    return ix * iy > 0.25 * min(aw * ah, bw * bh)


def dilata(m, px):
    k = cv.getStructuringElement(cv.MORPH_ELLIPSE, (2 * px + 1, 2 * px + 1))
    return cv.dilate(m.astype(np.uint8), k) > 0


def sfuma(m, px):
    f = cv.GaussianBlur(m.astype(np.float32), (0, 0), max(1, px))
    return np.clip(np.maximum(f, m), 0, 1)[..., None]


def lama(a, m):
    """Cancella la zona m e ricostruisce lo sfondo con LaMa (in locale), lavorando su un riquadro attorno alla zona."""
    global _rete
    if _rete is None:
        _rete = cv.dnn.readNet(LAMA)
    H, W = m.shape
    ys, xs = np.where(m)
    x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    lato = max(x1 - x0, y1 - y0)
    pad = int(lato * 0.6) + 16
    X0, X1 = max(0, x0 - pad), min(W, x1 + pad)
    Y0, Y1 = max(0, y0 - pad), min(H, y1 + pad)
    crop = a[Y0:Y1, X0:X1]
    mc = m[Y0:Y1, X0:X1]
    img = cv.resize(crop, (512, 512), interpolation=cv.INTER_AREA).astype(np.float32) / 255
    mk = (cv.resize(mc.astype(np.uint8), (512, 512), interpolation=cv.INTER_NEAREST) > 0).astype(np.float32)
    mk = cv.dilate(mk, np.ones((3, 3), np.uint8))
    _rete.setInput(img.transpose(2, 0, 1)[None], "image")
    _rete.setInput(mk[None, None], "mask")
    o = _rete.forward()[0].transpose(1, 2, 0)
    o = cv.resize(np.clip(o, 0, 255).astype(np.uint8), (X1 - X0, Y1 - Y0), interpolation=cv.INTER_CUBIC)
    f = sfuma(mc, max(2, lato // 80))
    out = a.copy()
    out[Y0:Y1, X0:X1] = (crop * (1 - f) + o * f).astype(np.uint8)
    return out


def sfoca(a, m, forza=0.035, grigio=0.0):
    """Sfocatura forte (e alone grigio facoltativo) dentro la zona m, con bordo sfumato."""
    H, W = m.shape
    if not m.any():           # zona vuota (riquadro fuori dalla foto, prova del 30/12 sera): niente da sfocare
        return a
    s = max(6, forza * max(H, W))
    ys, xs = np.where(m)
    pad = int(3 * s)
    X0, X1 = max(0, xs.min() - pad), min(W, xs.max() + pad)
    Y0, Y1 = max(0, ys.min() - pad), min(H, ys.max() + pad)
    crop = a[Y0:Y1, X0:X1].astype(np.float32)
    b = cv.GaussianBlur(crop, (0, 0), s)
    b = cv.GaussianBlur(b, (0, 0), s)
    if grigio:
        b = b * (1 - grigio) + 128 * grigio
    f = sfuma(m[Y0:Y1, X0:X1], max(2, s / 4))
    out = a.copy()
    out[Y0:Y1, X0:X1] = (crop * (1 - f) + b * f).astype(np.uint8)
    return out


def ellisse(shape, box, k=1.45):
    H, W = shape
    x, y, w, h = box
    m = np.zeros((H, W), np.uint8)
    cv.ellipse(m, (int(x + w / 2), int(y + h / 2)), (int(w * k / 2), int(h * k * 1.15 / 2)), 0, 0, 360, 1, -1)
    return m > 0


# ---------------------------------------------------------------- scritte (targhe e marchi)
TARGA = re.compile(r"^(?=.*\d)(?=.*[A-Z])[A-Z0-9]{5,8}$")
TARGA_IT = re.compile(r"[A-Z]{2}\d{3}[A-Z]{2}")


def righe_ocr(a, ingrandisci=False):
    """Scritte con il loro poligono nella foto, anche ruotate di 90° e 270°."""
    im = Image.fromarray(a)
    k = 1
    if ingrandisci and max(im.size) < 2400:
        k = 2
        im = im.resize((im.size[0] * 2, im.size[1] * 2), Image.LANCZOS)
    W, H = im.size
    out = []
    for rot in (0, 90, 270):
        for t, p, _ in metodi._ocr(im.rotate(rot, expand=True) if rot else im):
            q = metodi._indietro(p, rot, W, H)
            out.append((t, [(x / k, y / k) for x, y in q]))
    return out


def poli_mask(shape, polys, d):
    m = np.zeros(shape, np.uint8)
    for p in polys:
        cv.fillPoly(m, [np.array(p, np.int32)], 1)
    return dilata(m > 0, d)


def targhe(a):
    out = []
    for t, p in righe_ocr(a, True):
        s = re.sub(r"[\s\-·.]", "", t.upper())
        if TARGA_IT.search(s) or (TARGA.match(s) and len(t) <= 12):
            out.append(p)
    return out


def marchi(a):
    out = []
    for t, p in righe_ocr(a, True):
        if metodi.SCRITTE_PORTALI.search(t) or re.search(r"istitut|vendit\w*\s*giud|giudiziar", t, re.I):
            out.append(p)
    return out


def togli_scritte(a, polys):
    """Fascia sul bordo (in alto o in basso, entro il 12%) → taglio; altrimenti LaMa sulle scritte."""
    H, W = a.shape[:2]
    ys = [y for p in polys for _, y in p]
    if ys and min(ys) > 0.88 * H:
        return a[: int(min(ys)) - 4], "tagliata la fascia in basso con la scritta"
    if ys and max(ys) < 0.12 * H:
        return a[int(max(ys)) + 4:], "tagliata la fascia in alto con la scritta"
    m = poli_mask((H, W), polys, max(4, int(0.006 * max(H, W))))
    return lama(a, m), "scritta cancellata e sfondo ricostruito (LaMa)"


# ---------------------------------------------------------------- fasi
def analizza(lista, cart):
    os.makedirs(f"{cart}/volti", exist_ok=True)
    with open(f"{cart}/analisi.jsonl", "w") as fo:
        for x in lista:
            t = time.time()
            a = carica(x["path"])
            H, W = a.shape[:2]
            try:
                volti, corpi, ist, seg = vision(a)
            except VisionErrore as e:
                fo.write(json.dumps({"id": x["id"], "errore": str(e), "s": round(time.time() - t, 2)}) + "\n")
                fo.flush()
                print(x["id"], "ERRORE", e, flush=True)
                continue
            comp = componenti(ist, seg, corpi)
            grandi = [c for c in comp if c["grande"]]
            copertura = np.zeros((H, W), bool)
            for c in grandi:
                copertura |= dilata(c["mask"], int(0.02 * max(H, W)))
            candidati = []
            for j, v in enumerate(volti):
                bx, by, bw, bh = v["box"]
                if min(bw, bh) < VOLTO_MIN * min(H, W):
                    continue
                cx, cy = int(bx + bw / 2), int(by + bh / 2)
                if 0 <= cy < H and 0 <= cx < W and copertura[cy, cx]:
                    continue
                f = f"{cart}/volti/{x['id'].replace('/', '_')}_{j}.jpg"
                p = int(max(bw, bh) * 0.8)
                Image.fromarray(a[max(0, int(by) - p):int(by + bh) + p, max(0, int(bx) - p):int(bx + bw) + p]).save(f, quality=90)
                candidati.append({"j": j, "box": v["box"], "file": f})
            fo.write(json.dumps({"id": x["id"], "volti": volti, "corpi": corpi,
                                 "persone": [{"box": c["box"], "area": round(c["area"], 4), "grande": c["grande"]} for c in comp],
                                 "volti_da_classificare": candidati, "s": round(time.time() - t, 2)}) + "\n")
            fo.flush()
            print(x["id"], len(comp), len(grandi), len(candidati), flush=True)


def correggi_persone(a, an, classi):
    H, W = a.shape[:2]
    fatto, motivi, ripieghi = a, [], 0
    volti, corpi, ist, seg = vision(a)
    comp = [c for c in componenti(ist, seg, corpi) if c["grande"]]
    piccole = len(componenti(ist, seg, corpi)) - len(comp)
    for c in comp:
        m = dilata(c["mask"], max(6, int(0.015 * max(H, W))))
        x, y, w, h = c["box"]
        if m.mean() > LAMA_MAX or h > 0.75 * H:
            fatto = sfoca(fatto, m, 0.03)
            motivi.append("persona molto grande: sfocata tutta la figura")
            ripieghi += 1
            continue
        prova = lama(fatto, m)
        # ricontrollo: c'è ancora una persona lì?
        v2, c2, i2, s2 = vision(prova)
        resta = [k for k in componenti(i2, s2, c2) if k["grande"] and (k["mask"] & m).sum() > 0.25 * k["mask"].sum()]
        if resta:
            m2 = dilata(m | resta[0]["mask"], max(10, int(0.03 * max(H, W))))
            prova = lama(fatto, m2)
            v2, c2, i2, s2 = vision(prova)
            resta = [k for k in componenti(i2, s2, c2) if k["grande"] and (k["mask"] & m2).sum() > 0.25 * k["mask"].sum()]
            if resta:
                fatto = sfoca(fatto, m2, 0.03)
                motivi.append("LaMa non ha tolto la persona: sfocata tutta la figura")
                ripieghi += 1
                continue
        fatto = prova
        motivi.append("persona cancellata e sfondo ricostruito (LaMa)")
    # volti fuori dalle persone cancellate: foto vere → sfocate; quadri, immagini sacre, poster → restano
    for v in an.get("volti_da_classificare", []):
        k = classi.get(v["file"], "foto_vera")
        if k != "foto_vera":
            motivi.append(f"volto lasciato: {k.replace('_', ' ')}")
            continue
        m = ellisse((H, W), v["box"])
        fatto = sfoca(fatto, m, 0.02, 0.35)
        motivi.append("volto sfocato con alone grigio")
    return fatto, motivi, ripieghi, piccole


def volti_ancora(b, an, classi):
    """Volti ancora riconosciuti dove li avevamo sfocati."""
    volti, _, _, _ = vision(b)
    zone = [v["box"] for v in an.get("volti_da_classificare", []) if classi.get(v["file"], "foto_vera") == "foto_vera"]
    return [v for v in volti if v["conf"] > 0.5 and any(_sovrappone(v["box"], z) for z in zone)]


def applica(lista, cart):
    os.makedirs(f"{cart}/dopo", exist_ok=True)
    os.makedirs(f"{cart}/prima", exist_ok=True)
    AN = {}
    for l in open(f"{cart}/analisi.jsonl"):
        d = json.loads(l)
        AN[d["id"]] = d
    classi = {}
    if os.path.exists(f"{cart}/volti.jsonl"):
        for l in open(f"{cart}/volti.jsonl"):
            d = json.loads(l)
            classi[d["file"]] = d["tipo"]
    with open(f"{cart}/esiti.jsonl", "w") as fo:
        for x in lista:
            t = time.time()
            nome = x["id"].replace("/", "_")
            a = carica(x["path"])
            Image.fromarray(a).save(f"{cart}/prima/{nome}.jpg", quality=92)
            an = AN.get(x["id"], {})
            esito, motivi, ripieghi = "intatta", [], 0
            b = a
            g = x["gruppo"]
            if g == "persone" and an.get("errore"):
                esito, motivi = "fermata", [an["errore"] + ": va guardata a mano"]
            elif g == "persone":
                try:
                    b, motivi, ripieghi, piccole = correggi_persone(a, an, classi)
                except VisionErrore as e:
                    b, motivi, ripieghi, piccole = a, [], 0, 0
                    esito, motivi = "fermata", [str(e) + ": va guardata a mano"]
                if esito == "fermata":
                    pass
                elif not motivi:
                    if piccole:
                        motivi = ["solo sagome minuscole: non si tocca"]
                    else:
                        esito = "fermata"
                        motivi = ["Haiku vede una persona ma Apple Vision non la trova: va guardata a mano"]
                else:
                    esito = "corretta"
                    rest = volti_ancora(b, an, classi)
                    if rest:
                        H, W = b.shape[:2]
                        for v in rest:
                            b = sfoca(b, ellisse((H, W), v["box"], 1.8), 0.035, 0.6)
                        if volti_ancora(b, an, classi):
                            esito = "fermata"
                            motivi.append("il volto si riconosce ancora dopo due tentativi")
                        else:
                            motivi.append("secondo tentativo sul volto, più forte")
            elif g == "targhe":
                p = targhe(a)
                if not p:
                    esito = "fermata"
                    motivi = ["Haiku vede una targa ma il controllo locale non la trova: va guardata a mano"]
                else:
                    H, W = a.shape[:2]
                    m = poli_mask((H, W), p, max(4, int(0.004 * max(H, W))))
                    b = sfoca(a, m, 0.01)
                    esito, motivi = "corretta", [f"targa sfocata ({len(p)})"]
                    if targhe(b):
                        b = sfoca(a, dilata(m, int(0.006 * max(H, W))), 0.02)
                        motivi.append("secondo tentativo, più forte")
                        if targhe(b):
                            esito = "fermata"
                            motivi.append("la targa si legge ancora")
            elif g == "marchi":
                p = marchi(a)
                if not p:
                    esito = "fermata"
                    motivi = ["Haiku vede un marchio ma il controllo locale non trova la scritta: va guardata a mano"]
                else:
                    b, cosa = togli_scritte(a, p)
                    esito, motivi = "corretta", [cosa]
                    rest = marchi(b)
                    if rest:
                        b, cosa = togli_scritte(b, rest)
                        motivi.append("secondo tentativo: " + cosa)
                        if marchi(b):
                            esito = "fermata"
                            motivi.append("la scritta si legge ancora")
            if b is not a:
                Image.fromarray(b).save(f"{cart}/dopo/{nome}.jpg", quality=92)
            r = {**{k: x[k] for k in x if k != "path"}, "esito": esito, "motivi": motivi, "ripieghi": ripieghi,
                 "s": round(time.time() - t + an.get("s", 0), 1)}
            fo.write(json.dumps(r, ensure_ascii=False) + "\n")
            fo.flush()
            print(x["id"], g, esito, "; ".join(motivi), r["s"], flush=True)


if __name__ == "__main__":
    fase, lista, cart = sys.argv[1:4]
    L = json.load(open(lista))
    if len(sys.argv) > 4:
        L = [x for x in L if x["id"] in sys.argv[4].split(",")]
    (analizza if fase == "analizza" else applica)(L, cart)
