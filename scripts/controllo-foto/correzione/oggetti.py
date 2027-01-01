"""Veicoli e foto appese trovati in locale, senza spesa AI (Daniele, 1/1/2027 sera, «COPRIRE L'OGGETTO INTERO»).

Haiku non elenca tutte le auto (giro 12: 4681811/42749, 42753, 4619893/42819, 42821) né tutte le foto appese
(4681811/42750, 4681646/42666, 42668), quindi non decide da solo. Due rilevatori locali, sulla foto intera e a riquadri
ingranditi:
  - Apple Vision, richiesta VNRecognizeObjectsRequest (framework di macOS, nessun download; è una richiesta non
    documentata da Apple: un aggiornamento del Mac può cambiarla, per questo i test la provano su foto vere).
    Gira in un processo separato per ogni foto (i processi con Apple Vision possono chiudersi da soli: rapporti
    Python-2027-01-01-*.ips del giro delle planimetrie). Se non risponde, va in errore o si chiude: la foto va «da
    guardare», mai approvata (VisionErrore);
  - OWLv2 (owl.py, Google, Apache 2.0), a vocabolario libero: veicoli, cornici, foto alle pareti, foto sul frigorifero.
Veicoli: basta che uno dei due lo veda. Per ogni veicolo: targa trovata dai rilevatori locali (YOLO o OCR) dentro il
veicolo = si copre la targa (togli_targhe); targa non trovata = si copre tutta la parte bassa del veicolo; veicolo
piccolo o lontano = si copre intero. Non si chiede a nessuno se il veicolo è rivolto verso la fotocamera.
Foto appese: se dentro c'è, o potrebbe esserci, una persona fotografata si copre tutta l'immagine nella cornice; i
dipinti, disegni, poster, santini e statue certi (OWLv2 li dà arte con punteggio alto e nessun segno di foto) non si
toccano.
"""
from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
import tempfile

import numpy as np
from PIL import Image

QUI = os.path.dirname(os.path.abspath(__file__))
VEIC_VISION = {"automobile", "motorcycle", "bus", "truck", "train", "van"}
CONF_VISION = 0.2
GRIGLIE_VISION = (1, 2, 3, 4)
VEIC = ["a car", "a motorcycle", "a scooter", "a van", "a truck"]
FOTO = ["a framed photograph", "a photo of a person", "a portrait", "a photograph stuck on a fridge", "a picture frame"]
ARTE = ["a painting", "a poster", "a drawing", "a statue", "a religious icon"]
NOMI = ["a mailbox", "an intercom with name labels", "a door name plate"]
DOMANDE = VEIC + FOTO + ARTE + NOMI
SOGLIA_NOMI = 0.2
SOGLIA_VEIC_OWL = 0.2
SOGLIA_FOTO = 0.14
ARTE_CERTA = 0.3
INDIZIO_VEIC = 0.12              # basta per fare anche i riquadri 2x2 con OWLv2
AUTO_ALTO = 1.6                 # auto: riquadro alto più di 1,6 volte la larghezza = facciata, ringhiera
MOTO_ALTO = 3.0                 # moto e scooter visti da dietro: fino a 3 volte
PICCOLO = 0.006                 # veicolo sotto lo 0,6% della foto (o basso meno del 5%): si copre intero


class OggettiErrore(Exception):
    pass


# ---------------------------------------------------------------- Apple Vision (processo separato)
def _vision_processo(path):
    """Eseguito nel processo figlio: oggetti di Apple Vision su foto intera e griglie ingrandite."""
    import objc
    import Quartz
    import Vision
    from Foundation import NSURL
    im = Image.open(path).convert("RGB")
    W, H = im.size
    out = []
    for n in GRIGLIE_VISION:
        tw, th = (W, H) if n == 1 else (W / n * 1.3, H / n * 1.3)
        for i in range(n):
            for j in range(n):
                x0 = 0 if n == 1 else max(0, min(W - tw, i * W / n - 0.15 * W / n))
                y0 = 0 if n == 1 else max(0, min(H - th, j * H / n - 0.15 * H / n))
                cr = im.crop((int(x0), int(y0), int(x0 + tw), int(y0 + th)))
                k = max(1.0, 1000 / max(cr.size))
                cr = cr.resize((int(cr.width * k), int(cr.height * k)), Image.LANCZOS)
                with objc.autorelease_pool():
                    f = tempfile.mktemp(suffix=".png")
                    cr.save(f)
                    try:
                        src = Quartz.CGImageSourceCreateWithURL(NSURL.fileURLWithPath_(f), None)
                        cg = Quartz.CGImageSourceCreateImageAtIndex(src, 0, None)
                        req = Vision.VNRecognizeObjectsRequest.alloc().init()
                        ok, err = Vision.VNImageRequestHandler.alloc().initWithCGImage_options_(cg, None).performRequests_error_([req], None)
                        if not ok:
                            raise RuntimeError(str(err))
                        for o in req.results() or []:
                            b = o.boundingBox()
                            lab = o.labels()[0]
                            cw, ch = cr.size
                            out.append({"etichetta": str(lab.identifier()), "conf": round(float(lab.confidence()), 3),
                                        "box": [x0 + b.origin.x * cw / k, y0 + (1 - b.origin.y - b.size.height) * ch / k,
                                                b.size.width * cw / k, b.size.height * ch / k]})
                    finally:
                        os.unlink(f)
    print(json.dumps(out))


def oggetti_vision(a):
    """[{"etichetta", "conf", "box": [x, y, w, h]}] da Apple Vision, in un processo separato. Errore → OggettiErrore."""
    with tempfile.TemporaryDirectory() as d:
        f = f"{d}/in.png"
        Image.fromarray(a).save(f)
        try:
            p = subprocess.run([sys.executable, os.path.abspath(__file__), "--vision", f], capture_output=True, text=True, timeout=180)
        except subprocess.TimeoutExpired:
            raise OggettiErrore("Apple Vision (oggetti) non risponde entro 180 s")
        if p.returncode != 0:
            raise OggettiErrore(f"Apple Vision (oggetti) chiuso o in errore (uscita {p.returncode})")
        try:
            return json.loads(p.stdout.strip().splitlines()[-1])
        except (ValueError, IndexError):
            raise OggettiErrore("Apple Vision (oggetti): risposta illeggibile")


# ---------------------------------------------------------------- OWLv2
def oggetti_owl(a):
    """OWLv2 sulla foto intera; se la foto è più grande dei 960 px del modello e la foto intera mostra anche solo un
    indizio di veicolo (punteggio >= 0,12), anche a riquadri 2x2 ingranditi: le auto lontane, larghe 30 px su 1300,
    si trovano solo così (4619893/42819, foto pulita dagli allegati PVP). Le foto di interni restano a una passata."""
    import owl
    im = Image.fromarray(a)
    try:
        r = owl.a_riquadri(im, DOMANDE, 0.1, (1,))
        if max(im.size) > owl.LATO and any(max(x[3].get(q, 0) for q in VEIC) >= INDIZIO_VEIC for x in r):
            r = owl.nms(r + owl.a_riquadri(im, DOMANDE, 0.1, (2,)))
    except Exception as e:      # modello mancante, impronta diversa, errore di onnxruntime
        raise OggettiErrore(f"OWLv2: {e}")
    return [{"domanda": d, "punteggio": round(float(s), 3), "box": [round(float(v), 1) for v in b], "punteggi": t} for d, s, b, t in r]


# ---------------------------------------------------------------- decisione
def _iou(p, q):
    ax, ay, aw, ah = p
    bx, by, bw, bh = q
    ix = max(0, min(ax + aw, bx + bw) - max(ax, bx))
    iy = max(0, min(ay + ah, by + bh) - max(ay, by))
    u = aw * ah + bw * bh - ix * iy
    return ix * iy / u if u else 0


def _contiene(p, q, quota=0.8):
    """Almeno quota di q sta dentro p."""
    ax, ay, aw, ah = p
    bx, by, bw, bh = q
    ix = max(0, min(ax + aw, bx + bw) - max(ax, bx))
    iy = max(0, min(ay + ah, by + bh) - max(ay, by))
    return bw * bh > 0 and ix * iy >= quota * bw * bh


def veicoli(vv, oo, H, W, scartati=None):
    """Veicoli di Apple Vision (conf >= 0,2) e di OWLv2 (punteggio >= 0,2), uniti: [{"box", "da", "tipo", "s"}].
    Prima si uniscono i riquadri dello stesso veicolo (così uno scooter che Apple Vision chiama «automobile» e OWLv2
    «scooter» resta moto), poi i filtri di forma e dimensione. Daniele, 1/1/2027 notte: niente si scarta senza traccia,
    ogni riquadro scartato va in «scartati» con il motivo e, se lì non si copre niente, la foto va «da guardare»."""
    c = []
    for v in vv:
        if v["etichetta"] in VEIC_VISION and v["conf"] >= CONF_VISION:
            c.append({"box": v["box"], "da": "Apple Vision", "tipo": "moto" if v["etichetta"] == "motorcycle" else "auto",
                      "s": v["conf"]})
    for o in oo:
        s = max(o["punteggi"].get(q, 0) for q in VEIC)
        if s >= SOGLIA_VEIC_OWL and o["domanda"] in VEIC:
            c.append({"box": o["box"], "da": "OWLv2", "tipo": "moto" if o["domanda"] in ("a motorcycle", "a scooter") else "auto",
                      "s": s})
    # tipo: moto se uno dei rilevatori lo dice per lo stesso posto (uno scooter che Apple Vision chiama «automobile»)
    for x in c:
        if any(y["tipo"] == "moto" and _iou(x["box"], y["box"]) > 0.4 for y in c):
            x["tipo"] = "moto"

    def confermato(x):
        return any(y["da"] != x["da"] and _iou(x["box"], y["box"]) > 0.3 for y in c)
    # filtri su ogni riquadro (un riquadro sbagliato non si porta via quello buono dello stesso veicolo): un riquadro
    # molto più alto che largo non è un'auto (Apple Vision dà «bus» o «train» a facciate e ringhiere, 4619893/42818
    # ritaglio 2, 4681811/42749 ritaglio 1); moto e scooter visti da dietro sono alti il doppio della larghezza (è la
    # posizione in cui si legge la targa): per loro il limite è 3 volte. Sopra il 10% della foto vale solo se i due
    # rilevatori sono d'accordo
    buoni = []
    for x in c:
        x0, y0, w, h = x["box"]
        motivo = ("prende più di metà della foto" if w * h > 0.5 * H * W else
                  "troppo piccolo" if w < 3 or h < 3 else
                  "più alto che largo" if h > (MOTO_ALTO if x["tipo"] == "moto" else AUTO_ALTO) * w else
                  "oltre il 10% della foto, visto da un solo rilevatore" if w * h > 0.1 * H * W and not confermato(x) else None)
        if motivo:
            if scartati is not None:
                scartati.append({"cosa": "veicolo", "box": x["box"], "perche": motivo, "s": round(x["s"], 3), "da": x["da"]})
        else:
            buoni.append(x)
    out = []
    for x in sorted(buoni, key=lambda x: -x["s"]):
        doppio = next((o for o in out if _iou(o["box"], x["box"]) > 0.4), None)
        if doppio:
            if x["da"] not in doppio["da"]:
                doppio["da"] += " + " + x["da"]
            continue
        out.append(dict(x))
    return out


def appese(oo, H, W, scartati=None):
    """Foto appese (cornici, foto alle pareti e sul frigorifero) da coprire: [{"box", "foto", "arte"}]. Un riquadro che
    OWLv2 dà arte certa (>= 0,3 e almeno il doppio del segno di foto più alto, che resta sotto 0,1) non si tocca; uno
    che prende più di un quinto della foto va in «scartati» (da guardare se lì non si copre niente)."""
    out = []
    for o in oo:
        t = o["punteggi"]
        f = max(t.get(q, 0) for q in FOTO[:4])          # segni di foto (la cornice da sola non lo è)
        fr = t.get("a picture frame", 0)
        ar = max(t.get(q, 0) for q in ARTE)
        x, y, w, h = o["box"]
        if max(f, fr) < SOGLIA_FOTO or max(t.get(q, 0) for q in VEIC) > max(f, fr):
            continue
        if ar >= ARTE_CERTA and ar >= 2 * f and f < 0.1:  # dipinto, poster, santino o statua certi
            continue
        if w * h > 0.2 * H * W:
            if scartati is not None:
                scartati.append({"cosa": "foto appesa", "box": o["box"], "perche": "oltre un quinto della foto",
                                 "s": round(max(f, fr), 3), "da": "OWLv2"})
            continue
        if any(_iou(p["box"], o["box"]) > 0.5 for p in out):
            continue
        out.append({"box": o["box"], "foto": round(f, 3), "cornice": round(fr, 3), "arte": round(ar, 3)})
    return out


def targhette(oo):
    """Cassette delle lettere, citofoni e targhette sulla porta (etichette che possono avere un nome, 4681926/42710):
    si coprono intere. [{"box", "s"}]"""
    out = []
    for o in oo:
        s = max(o["punteggi"].get(q, 0) for q in NOMI)
        if s >= SOGLIA_NOMI and o["domanda"] in NOMI and not any(_iou(p["box"], o["box"]) > 0.5 for p in out):
            out.append({"box": o["box"], "s": round(s, 3)})
    return out


def rileva(a, cache=None, chiave=None):
    """{"veicoli": [...], "appese": [...], "s": secondi}; con cache (cartella) e chiave (id della foto) il risultato
    sull'originale si riusa nei tentativi 2 e 3 (stessa impronta dei pixel). Errore di un rilevatore → OggettiErrore."""
    imp = hashlib.sha1(np.ascontiguousarray(a).tobytes()).hexdigest()
    f = None
    if cache and chiave:
        os.makedirs(cache, exist_ok=True)
        f = os.path.join(cache, chiave.replace("/", "_").replace("#", "_r") + ".json")
        if os.path.exists(f):
            d = json.load(open(f))
            if d.get("impronta") == imp and "scartati" in d:
                return d
    import time
    t = time.time()
    H, W = a.shape[:2]
    vv = oggetti_vision(a)
    oo = oggetti_owl(a)
    sc = []
    d = {"impronta": imp, "veicoli": veicoli(vv, oo, H, W, sc), "appese": appese(oo, H, W, sc), "targhette": targhette(oo),
         "s": round(time.time() - t, 1)}
    d["scartati"] = sc
    if f:
        json.dump(d, open(f, "w"))
    return d


if __name__ == "__main__" and len(sys.argv) == 3 and sys.argv[1] == "--vision":
    _vision_processo(sys.argv[2])
