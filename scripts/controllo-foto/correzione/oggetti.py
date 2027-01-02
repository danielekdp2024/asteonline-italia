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
Veicoli (Daniele, 1/1/2027 ore 22:23, «SOLO LA TARGA LEGGIBILE»): servono solo a cercare la targa. Il veicolo non
si copre mai; correzione_v4.togli_targhe ingrandisce ogni veicolo vicino e copre solo la targa leggibile (larga almeno
30 px, o alta almeno 10 px per moto e scooter). Nessun avviso per i veicoli senza targa leggibile.
Foto appese (Daniele, 2/1/2027 ore 09:12, «SI COPRONO SOLO VISI E TARGHE»): non si coprono più; servono solo a sapere
dove cercare un viso (correzione_v4.togli_oggetti ingrandisce ogni foto appesa e copre il solo viso trovato da Apple
Vision, se largo almeno 15 px). Le cassette e i citofoni (targhette) non si coprono più. Le regole qui sotto dicono
ancora quali cornici si guardano. Prima del 2/1 si copriva tutta l'immagine nella cornice se dentro c'era, o poteva
esserci, una persona fotografata. Restano: dipinti, disegni, poster, santini e statue certi (arte con punteggio alto e nessun segno di foto), manifesti
grandi, strisce lunghe e strette (stipiti, specchi), la foto intera, le strutture (porte, finestre, tende, ante,
basculanti, cancelli, ringhiere, grondaie) e le persone vere che OWLv2 scambia per foto. Un ritratto oltre un quinto
della foto, se non coperto, va «da guardare». Cassette delle lettere e citofoni: coperti solo con un'etichetta chiara
che può portare un nome (targhette).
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
# Daniele, 1/1/2027 ore 22:23: il veicolo non si copre più; i veicoli servono solo a cercare la targa ingrandita
# (correzione_v4.togli_targhe). Basta la foto intera e la griglia 2x2 (le auto lontane hanno targhe illeggibili).
GRIGLIE_VISION = (1, 2)
VEIC = ["a car", "a motorcycle", "a scooter", "a van", "a truck"]
FOTO = ["a framed photograph", "a photo of a person", "a portrait", "a photograph stuck on a fridge", "a picture frame",
        "a black and white photograph", "a family photo"]
SEGNI_FOTO = [q for q in FOTO if q != "a picture frame"]     # segni che dentro c'è una fotografia (la cornice no)
ARTE = ["a painting", "a poster", "a drawing", "a statue", "a religious icon", "a landscape painting", "a vintage poster"]
# mai coperti (Daniele, 1/1/2027 ore 22:23): se OWLv2 dà a un riquadro più struttura che foto, non è una foto appesa
STRUTTURE = ["a door", "a window", "a curtain", "a wardrobe", "a garage door", "a gate", "a railing", "a drainpipe"]
NOMI = ["a mailbox", "an intercom with name labels"]       # «a door name plate» prendeva le porte intere (42750)
DOMANDE = VEIC + FOTO + ARTE + STRUTTURE + NOMI
VERSIONE = "2027-01-01-2223"        # cambia domande o rilevatori: la cache dei risultati grezzi si rifà
SOGLIA_NOMI = 0.3
CASSETTA_MIN = 40                # lato minimo (px) di cassetta o citofono: più piccoli, un nome non si legge
ARTE_SICURA = 0.45               # quadro certo: arte >= 0,45 e segno di foto <= 0,3 (42750 quadro a destra: 0,49 / 0,29)
MANIFESTO = 0.03                 # riquadro oltre il 3% della foto con più arte che foto: quadro o manifesto (38900)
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
    """OWLv2 sulla foto intera, una passata. Dal 1/1/2027 ore 22:23 niente più riquadri 2x2 per le auto lontane: il
    veicolo non si copre e le loro targhe sono sotto la larghezza leggibile."""
    import owl
    im = Image.fromarray(a)
    try:
        r = owl.a_riquadri(im, DOMANDE, 0.1, (1,))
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
        if not motivo:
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


def _punti(t, qq):
    return max(t.get(q, 0) for q in qq)


def appese(oo, H, W, scartati=None, con_veicoli=False):
    """Foto appese (alle pareti, in cornice, sul frigorifero) da coprire intere: [{"box", "foto", "cornice", "arte"}].
    Daniele, 1/1/2027 ore 22:23: si copre tutta l'immagine solo se c'è, o potrebbe esserci, una persona fotografata;
    quadri e manifesti in cui di sicuro non ci sono persone restano; porte, finestre, tende, ante... mai.
    OWLv2 non separa bene una piccola foto di gruppo da un quadro (42666, foto accanto alla porta: quadro 0,39, foto 0,28),
    quindi nel dubbio si copre; si lascia solo:
      - più struttura (porta, finestra, tenda, anta, garage, cancello, ringhiera, grondaia) o veicolo che foto;
      - quadro certo: arte >= 0,45 e segno di foto <= 0,3 (42750, quadro a destra);
      - riquadro grande (oltre il 3% della foto) con più arte che foto: quadro o manifesto (38900, manifesto a destra).
    Un ritratto oltre un quinto della foto va in «scartati»: da guardare se lì non si copre niente. Non contano: un
    riquadro oltre metà della foto (è la foto stessa: «a black and white photograph», 42819, 42821); un riquadro col
    lato sotto il 2% del lato lungo della foto (un passante lontano, 42819); la «foto sul frigorifero» in una foto con
    veicoli (strada: OWLv2 la dà a cassette e paraurti, 42753 ritaglio 2)."""
    out = []
    for o in oo:
        t = o["punteggi"]
        f = _punti(t, [q for q in SEGNI_FOTO if not (con_veicoli and q == "a photograph stuck on a fridge")])
        fr = t.get("a picture frame", 0)
        ar = _punti(t, ARTE)
        x, y, w, h = o["box"]
        if max(f, fr) < SOGLIA_FOTO or w * h > 0.5 * H * W or min(w, h) < 0.02 * max(H, W):
            continue
        if max(w, h) > 4 * min(w, h):      # striscia lunga e stretta: stipite, specchio, anta (4619893/42814 ritaglio 1)
            continue
        if _punti(t, STRUTTURE) > max(f, fr) or _punti(t, VEIC) > max(f, fr):
            continue
        if ar >= ARTE_SICURA and f <= 0.3:
            continue
        if w * h > MANIFESTO * H * W and ar >= f:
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


def etichetta(a, box):
    """Dentro la cassetta o il citofono c'è un'etichetta (rettangolo chiaro e pieno, più largo che alto)? [w, h] o None."""
    import cv2 as cv
    H, W = a.shape[:2]
    x, y, w, h = (int(v) for v in box)
    cr = a[max(0, y):min(H, y + h), max(0, x):min(W, x + w)]
    if cr.shape[0] < 8 or cr.shape[1] < 8:
        return None
    hsv = cv.cvtColor(np.ascontiguousarray(cr), cv.COLOR_RGB2HSV)
    v, s = hsv[..., 2].astype(int), hsv[..., 1].astype(int)
    chiaro = ((v > max(150, np.median(v) + 50)) & (s < 70)).astype(np.uint8)
    n, _, st, _ = cv.connectedComponentsWithStats(chiaro, 8)
    A = cr.shape[0] * cr.shape[1]
    for k in range(1, n):
        bx, by, bw, bh, ar = st[k]
        if 0.004 * A <= ar <= 0.25 * A and bw >= 4 and bh >= 2 and 1.3 <= bw / bh <= 8 and ar >= 0.6 * bw * bh:
            return [int(bw), int(bh)]
    return None


def targhette(oo, a=None):
    """Cassette delle lettere e citofoni (4681926/42710): si coprono interi solo se c'è un'etichetta che può contenere un
    nome (Daniele, 1/1/2027 ore 22:23) e se non sono così piccoli che un nome non si leggerebbe (lato >= 40 px).
    Più struttura o veicolo che cassetta: niente. [{"box", "s", "etichetta"}]"""
    out = []
    for o in oo:
        t = o["punteggi"]
        s = _punti(t, NOMI)
        x, y, w, h = o["box"]
        if s < SOGLIA_NOMI or o["domanda"] not in NOMI or min(w, h) < CASSETTA_MIN:
            continue
        if _punti(t, STRUTTURE) > s or _punti(t, VEIC) > s or any(_iou(p["box"], o["box"]) > 0.5 for p in out):
            continue
        et = etichetta(a, o["box"]) if a is not None else None
        if et:
            out.append({"box": o["box"], "s": round(s, 3), "etichetta": et})
    return out


def rileva(a, cache=None, chiave=None):
    """{"veicoli", "appese", "targhette", "scartati", "s"}. Con cache (cartella) e chiave (id della foto) si salvano le
    risposte grezze di Apple Vision e OWLv2 sull'originale (stessi pixel, stesse domande): i tentativi 2 e 3 e le prove
    le riusano e rifanno solo le decisioni. Errore di un rilevatore → OggettiErrore."""
    import time
    imp = hashlib.sha1(np.ascontiguousarray(a).tobytes() + VERSIONE.encode()).hexdigest()
    f = None
    g = None
    if cache and chiave:
        os.makedirs(cache, exist_ok=True)
        f = os.path.join(cache, chiave.replace("/", "_").replace("#", "_r") + ".json")
        if os.path.exists(f):
            d = json.load(open(f))
            if d.get("impronta") == imp and "grezzi" in d:
                g = d["grezzi"]
    t = time.time()
    if g is None:
        g = {"vision": oggetti_vision(a), "owl": oggetti_owl(a), "s": None}
        g["s"] = round(time.time() - t, 1)
        if f:
            json.dump({"impronta": imp, "grezzi": g}, open(f, "w"), default=float)
    H, W = a.shape[:2]
    sc = []
    vv = veicoli(g["vision"], g["owl"], H, W)
    return {"veicoli": vv, "appese": appese(g["owl"], H, W, sc, con_veicoli=bool(vv)),
            "targhette": targhette(g["owl"], a), "scartati": sc, "s": g["s"]}


if __name__ == "__main__" and len(sys.argv) == 3 and sys.argv[1] == "--vision":
    _vision_processo(sys.argv[2])
