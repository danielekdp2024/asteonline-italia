"""Pulizia delle foto e delle planimetrie dei portali prima della pubblicazione (metodi approvati da Daniele il 21/12/2026).

Regola generale: nessuna foto né planimetria dei portali va online o nella Scheda Analisi con filigrane, loghi o
scritte del portale. Gli originali restano intatti nell'archivio interno: qui si producono solo copie pulite.

- Fallco (foto):
  * logo opaco «FALLCO ASTE» in alto a sinistra (x 5-105, y 5-73 px) e «È vietata la riproduzione…» nelle ultime
    ~20 righe: TAGLIO delle prime 76 righe e delle ultime 22;
  * «www.fallcoaste.it» al centro, bianco semitrasparente (opacità max 47%), sempre 440x90 px: SOTTRAZIONE ESATTA con
    la trasparenza stimata come mediana su 860 foto (modello/fallco_scritta_alpha.npy), allineata al pixel;
  * controllo automatico: se la scritta si vede ancora (traccia > 0,08) la foto è SCARTATA (fondi scuri o lisci dove
    il JPEG ha perso l'informazione; watermark di misura diversa). Le scartate restano fuori (niente LaMa fino al 7/1).
  * foto senza logo: non hanno watermark, restano invariate.
- astalegale (foto): la riga bianca «Astalegale.net - è vietata qualsiasi riproduzione…» a circa il 90% dell'altezza
  si toglie tagliando la foto subito sopra. Foto senza la riga (es. solo marchio della fotocamera): invariate.
- astalegale (planimetrie PDF): via gli oggetti filigrana «ASTALEGALE.NET» e scritta in fondo; oscurati i dati personali
  (codice fiscale del richiedente dal testo del PDF; riquadro del tecnico e fascia con firma col riconoscimento del
  testo di macOS, in locale); pagine salvate come immagine, così sotto i riquadri non resta testo.
"""
from __future__ import annotations

import math
import os
import re
import tempfile

import cv2
import numpy as np
from PIL import Image

QUI = os.path.dirname(os.path.abspath(__file__))
SOGLIA_TRACCIA = 0.08
FALLCO_TOP, FALLCO_BOT = 76, 22
LARGHEZZA_MIN = 440          # la scritta centrale è larga 440 px: sotto non si può pulire
PAGINA_DOCUMENTO = 0.35      # quota di pixel quasi bianchi oltre la quale è una pagina di documento, non una foto

# ---------------------------------------------------------------- Fallco
_ALPHA = None
_TPL = None


def _modello():
    global _ALPHA, _TPL
    if _ALPHA is None:
        a = np.nan_to_num(np.load(os.path.join(QUI, "modello", "fallco_scritta_alpha.npy")).astype(np.float32))
        a = a.clip(0, 0.92)
        a[a < 0.015] = 0
        g = a.mean(-1)
        _ALPHA, _TPL = a, g - cv2.GaussianBlur(g, (0, 0), 3)
    return _ALPHA, _TPL


def _hp(a):
    g = cv2.cvtColor(a, cv2.COLOR_RGB2GRAY).astype(np.float32)
    return g - cv2.GaussianBlur(g, (0, 0), 3)


def ha_logo_fallco(a) -> bool:
    t = a[:80, :110].astype(int)
    return int(((t[..., 0] > 190) & (t[..., 1] < 60) & (t[..., 2] < 60)).sum()) > 300


def pagina_documento(a) -> bool:
    return float((a > 240).all(-1).mean()) > PAGINA_DOCUMENTO


def disegno(a) -> bool:
    """Planimetria, mappa o pagina di documento invece di una foto: quasi tutta bianca, pochissimo colore, pochi grigi.
    Stesse soglie di eDisegno in src/sito/foto.ts (provate il 21/12 su 160 planimetrie online e 148 foto a caso)."""
    im = Image.fromarray(np.ascontiguousarray(a)).convert("RGB").resize((256, 256))
    v = np.asarray(im).astype(float)
    g = v.mean(2)
    s = v.max(2) - v.min(2)
    return bool((g > 225).mean() > 0.55 and (s > 40).mean() < 0.12 and ((g >= 100) & (g <= 225)).mean() < 0.3)


def _allinea(a, R=8):
    _, tpl = _modello()
    h, w, _ = a.shape
    hh, ww = tpl.shape
    y0, x0 = h // 2 - hh // 2, w // 2 - ww // 2
    H = _hp(a)
    best = (-1e18, y0, x0)
    for dy in range(-R, R + 1):
        for dx in range(-R, R + 1):
            yy, xx = y0 + dy, x0 + dx
            if yy < 0 or xx < 0 or yy + hh > h or xx + ww > w:
                continue
            s = float((H[yy:yy + hh, xx:xx + ww] * tpl).sum())
            if s > best[0]:
                best = (s, yy, xx)
    return best[1], best[2]


def _traccia(a, y, x) -> float:
    _, tpl = _modello()
    hh, ww = tpl.shape
    H = _hp(a)[y:y + hh, x:x + ww]
    return float((H * tpl).sum() / (math.sqrt(float((H * H).sum()) * float((tpl * tpl).sum())) + 1e-6))


def pulisci_fallco(a):
    """(immagine pulita o None, esito, dettaglio). esito: pulita | invariata | scartata."""
    h, w, _ = a.shape
    if pagina_documento(a):
        return None, "scartata", "pagina di documento"
    if not ha_logo_fallco(a):
        return a, "invariata", "senza watermark"
    if w < LARGHEZZA_MIN or h < 90 + FALLCO_TOP + FALLCO_BOT + 40:
        return None, "scartata", "troppo piccola per pulirla"
    alpha, tpl = _modello()
    hh, ww = tpl.shape
    y, x = _allinea(a)
    prima = _traccia(a, y, x)
    J = a[y:y + hh, x:x + ww].astype(np.float32)
    I = (J - alpha * 255) / (1 - alpha)
    out = a.copy()
    out[y:y + hh, x:x + ww] = np.clip(I + 0.5, 0, 255).astype(np.uint8)
    dopo = _traccia(out, y, x)
    det = "traccia %.2f -> %.3f" % (prima, dopo)
    if dopo > SOGLIA_TRACCIA:
        return None, "scartata", "ombra residua della scritta (" + det + ")"
    if dopo < -0.1:
        return None, "scartata", "scritta non trovata dove atteso (" + det + ")"
    return out[FALLCO_TOP:h - FALLCO_BOT], "pulita", det


# ---------------------------------------------------------------- astalegale foto
def _riga_astalegale(a):
    g = cv2.cvtColor(a, cv2.COLOR_RGB2GRAY).astype(float)
    h, w = g.shape
    hp = g - cv2.GaussianBlur(g, (0, 0), 4)
    band = np.abs(hp[:, :int(w * 0.6)]).mean(1)
    rif = band[int(h * 0.5):int(h * 0.85)].mean()
    bianco = (g[:, :int(w * 0.6)] > 225).mean(1)
    righe = [y for y in range(int(h * 0.85), h) if band[y] > rif * 1.8 and bianco[y] > 0.04]
    return (min(righe), max(righe)) if righe else None


def pulisci_astalegale_foto(a):
    h = a.shape[0]
    if a.shape[1] < 400:
        return a, "invariata", "piccola, solo marchio della fotocamera"
    r = _riga_astalegale(a)
    if not r:
        return a, "invariata", "senza scritta"
    taglio = max(r[0] - max(3, h // 150), int(h * 0.8))
    return a[:taglio], "pulita", "tagliata sopra la scritta (%d px su %d)" % (h - taglio, h)


# ---------------------------------------------------------------- astalegale planimetrie
CF = re.compile(r"[A-Z]{6}[0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z0-9]")
DPI = 200
# dopo queste parole, sulla stessa riga, c'è il nome di una persona: si oscura fino a fine riga
PAROLE_PERSONA = re.compile(r"richiedente|direttore|firmat[oa]|intestat[oa]|\b(geom|arch|ing|dott|sig(ra)?)\.", re.I)


def _togli_filigrana(src, dst):
    import ctypes
    import pypdfium2 as pdfium
    import pypdfium2.raw as R

    def testo(o, tp):
        n = R.FPDFTextObj_GetText(o.raw, tp.raw, None, 0)
        buf = ctypes.create_string_buffer(max(n, 1) * 2)
        R.FPDFTextObj_GetText(o.raw, tp.raw, ctypes.cast(buf, ctypes.POINTER(R.FPDF_WCHAR)), n)
        return buf.raw.decode("utf-16-le", errors="ignore").rstrip("\x00")

    d = pdfium.PdfDocument(src)
    tolti = 0
    for i in range(len(d)):
        p = d[i]
        W, H = p.get_size()
        tp = p.get_textpage()
        via = []
        for o in list(p.get_objects(max_depth=1)):
            l, b, r, t = o.get_bounds()
            if (o.type == R.FPDF_PAGEOBJ_IMAGE and abs((r - l) - 261) < 4 and abs((t - b) - 41) < 4
                    and abs((l + r) / 2 - W / 2) < 15 and abs((b + t) / 2 - H / 2) < 30):
                via.append(o)
            elif o.type == R.FPDF_PAGEOBJ_TEXT and t < 20 and testo(o, tp).lower().startswith("astalegale.net"):
                via.append(o)
        for o in via:
            p.remove_obj(o)
            tolti += 1
        p.gen_content()
    d.save(dst)
    return tolti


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


# Controllo delle scritte nelle foto (Daniele 21/12: niente marchi o scritte di portali, niente nomi di persone).
# Fallco ripubblica foto di altri siti (GiustiziaIVG, IVG Modena, i-asta…) con i LORO marchi; le perizie hanno
# didascalie che possono contenere il nome del tecnico. Vision legge anche le scritte trasparenti e storte.
SCRITTE_PORTALI = re.compile(
    r"www|https?|\.\s?(it|com|net|eu|org)\b|giusti|stizia|i\.?\s?v\.?\s?g\b|ivg|ast[ae]|fallco|legale|tribunal|"
    r"vendite\s*pubbl|pvp|copyright|©|riproduzione|vietat|associat\w*\s*nazional|is\.?\s?ve\.?\s?g|istituto\s*vendit", re.I)
SCRITTE_PERSONE = re.compile(
    r"architett|geometra|ingegner|perit|\bctu\b|allegat|consulente|custode|delegat|avv\.|notai|"
    r"\b(geom|arch|ing|dott|sig(ra)?|avv)\b\.?\s+[A-Z]", re.I)

# immagini «FOTO NON DISPONIBILE» e simili dei portali: non sono foto dell'immobile (campione del 21/12, n. 15)
SCRITTE_SEGNAPOSTO = re.compile(
    r"non\s*disponibil|foto\s*non|immagine\s*non|no\s*image|not\s*available|nessuna\s*(foto|immagine)|coming\s*soon", re.I)


# «Firmato Da: <nome> Emesso Da: ARUBAPEC…»: la firma digitale stampata sul bordo delle pagine di perizia, minuscola e
# verticale. Si legge solo ingrandendo (campione del 21/12).
FIRMA_DIGITALE = re.compile(r"firmat\w*\s*da|emess\w*\s*da|arubapec|serial\s*#", re.I)


def _testi(im):
    """Le scritte della foto: lettura normale, poi tutta la foto ingrandita due volte e girata di 90° e 270° (scritte
    minuscole, verticali o trasparenti: firme digitali sui bordi, sigilli IVG). Si ferma appena serve."""
    for t, _, _ in _ocr(im):
        yield t
    g = im.convert("RGB")
    if max(g.size) < 2000:
        g = g.resize((g.size[0] * 2, g.size[1] * 2))
    for rot in (0, 90, 270):
        for t, _, _ in _ocr(g.rotate(rot, expand=True) if rot else g):
            yield t


def scritte_vietate(im) -> str | None:
    """Motivo per cui la foto NON può andare online per le scritte che contiene, oppure None.
    Il motivo non riporta mai il testo letto (potrebbe contenere nomi)."""
    for testo in _testi(im):
        if FIRMA_DIGITALE.search(testo):
            return "firma digitale con il nome di una persona"
        if SCRITTE_SEGNAPOSTO.search(testo):
            return "immagine segnaposto (foto non disponibile)"
        if SCRITTE_PORTALI.search(testo):
            return "marchio o scritta di un sito"
        if SCRITTE_PERSONE.search(testo) or PAROLE_PERSONA.search(testo):
            return "scritta con possibili dati di persone"
    return None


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


def pulisci_planimetria(src_pdf, dst_pdf):
    """Scrive dst_pdf (pagine come immagini). Ritorna (esito, dettaglio, [immagini PIL delle pagine])."""
    import pypdfium2 as pdfium
    from PIL import ImageDraw

    tmp = tempfile.mktemp(suffix=".pdf")
    tolti = _togli_filigrana(src_pdf, tmp)
    try:
        d = pdfium.PdfDocument(tmp)
        pagine, note = [], []
        for i in range(len(d)):
            im = d[i].render(scale=DPI / 72).to_pil().convert("RGB")
            z, n = _zone_ocr(im)
            zt, k = _zone_testo(d[i], DPI / 72)
            if k:
                z += zt
                n.append("codice fiscale")
            dr = ImageDraw.Draw(im)
            for q in z:
                dr.polygon([(int(x), int(y)) for x, y in q], fill="black")
            pagine.append(im)
            note += n
        pagine[0].save(dst_pdf, save_all=True, append_images=pagine[1:], resolution=DPI)
        d.close()
    finally:
        os.unlink(tmp)
    det = "%d oggetti astalegale tolti; oscurati: %s" % (tolti, ", ".join(sorted(set(note))) or "nessun dato personale trovato")
    return "pulita", det, pagine
