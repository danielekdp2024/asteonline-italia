"""Planimetrie dagli atti del PVP, solo per la Scheda Analisi (Daniele, 21/12, punto 5).

Per ogni file (PDF o immagine) degli atti che dal nome è una planimetria (planimetrie_pvp_tutte.sembra_planimetria):
  1. ogni pagina diventa un'immagine (PDF a 200 dpi; immagini al massimo 2400 px);
  2. restano solo le pagine che sono disegni: le pagine di testo (visure, perizie) e le pagine di foto escono.
     Si guardano TUTTE le pagine, non solo le prime 6 (31/12: in un «Foto e plan.» la pianta era la quindicesima);
  3. una pagina con marchi o scritte di portali (es. Aste Giudiziarie) esce;
  4. si oscurano nomi, codici fiscali, riquadro del tecnico, richiedente, ditta, timbri e firme;
  5. CONTROLLO: si rilegge la pagina oscurata; se si legge ancora qualcosa che può essere un dato di persona,
     la pagina esce. Nel dubbio fuori: «se il controllo non è sicuro, la planimetria resta fuori».
L'originale non si tocca mai. Escono le pagine leggere planimetria-N_sK.jpg (1100 px, qualità 55), le stesse della
Scheda per astalegale (servizio/planimetrie.py), in pulite/pvp/<sigla provincia>/<asta>/.
"""
import math
import re

import numpy as np
from PIL import Image, ImageDraw

import metodi

DPI = metodi.DPI
MAX_LATO = 2400
MAX_PAGINE = 12          # pagine TENUTE per file (prima erano 6, e contavano anche le foto)
MAX_VISTE = 80           # pagine guardate per file: oltre è un fascicolo, non una planimetria
FOTO = 0.30              # quota di mezzi toni oltre la quale la pagina è una foto, non un disegno
# dopo queste parole, sulla stessa riga, c'è un nome (oltre a metodi.PAROLE_PERSONA)
PAROLE_NOME = re.compile(
    r"firmat\w*\s*da|richiedent|compilat|dichiarant|propriet|ditta\b|intestat|tecnico|progettist|redatt|sottoscritt|"
    r"iscritt\w*\s+all|\b(geom|arch|ing|dott|sig(ra)?|avv|p\.?\s?i)\b\.?\s+[A-Z]", re.I)
# vicino a queste parole ci sono firma o timbro: si oscura un riquadro ampio attorno
PAROLE_FIRMA = re.compile(r"\bfirma\b|timbro|il\s+tecnico|in\s+fede|ordine\s+degli|collegio\s+dei", re.I)
# marchi di portali su una planimetria (non «catastale», che contiene «asta»)
MARCHI = re.compile(r"aste\s*giudiziarie|astegiudiziarie|www\.|https?:|\b[a-z0-9-]{4,}\.(it|com|net)\b|fallco|astalegale|\bivg\b", re.I)
# pagine di testo allegate alla planimetria
TESTO = re.compile(r"visura|situazione\s+degli\s+atti|dati\s+derivanti|dati\s+di\s+classamento|relazione\s+tecnica|"
                   r"perizia\s+di\s+stima|elenco\s+subalterni", re.I)
# dopo l'oscuramento non deve restare nulla di questo
# moduli catastali vecchi (Ministero delle Finanze, mod. EP, Ufficio Tecnico Erariale): in basso ci sono sempre
# ufficio, tecnico e firme a mano, spesso sbiaditi e illeggibili per l'OCR → si oscura sempre la fascia in basso
MODULO_VECCHIO = re.compile(r"ministero\s+delle\s+finanze|mod\.?\s*ep\s*/?\s*\d|ufficio\s+tecnico\s+erariale|"
                            r"catasto\s+edilizio\s+urbano|dipartimento\s+del\s+territorio", re.I)
UFFICIO = re.compile(r"riservato\s+all.?\s?ufficio|firma\s+e\s+timbro", re.I)
RESTO_PERSONA = re.compile(
    r"firmat\w*\s*da|emesso\s*da|richiedent\w*\s*:?\s*[A-Z]{2,}|compilat\w*\s+(da|dal)\s*:?\s*[A-Z]{2,}|\b(geom|arch|ing|dott|avv)\b\.?\s+[A-Z][a-z]+|"
    r"sig(ra)?\.?\s+[A-Z][a-z]+", re.I)


def pagine_di(percorso):
    """Le pagine del file come immagini RGB (PDF o immagine)."""
    if percorso.lower().endswith(".pdf"):
        import pypdfium2 as pdfium
        d = pdfium.PdfDocument(percorso)
        try:
            for i in range(len(d)):
                yield i, d[i].render(scale=DPI / 72).to_pil().convert("RGB"), d[i]
        finally:
            d.close()
    else:
        im = Image.open(percorso)
        im.load()
        im = im.convert("RGB")
        if max(im.size) > MAX_LATO:
            im.thumbnail((MAX_LATO, MAX_LATO))
        yield 0, im, None


def e_foto(im) -> bool:
    """Pagina di foto invece di un disegno: un disegno è nero su bianco, una foto è piena di mezzi toni."""
    g = im.convert("L")
    g.thumbnail((600, 600))
    a = np.asarray(g)
    return float(((a > 60) & (a < 200)).mean()) > FOTO


def _righe_di(im, dx=0, dy=0, k=1.0):
    W, H = im.size
    out = []
    for rot in (0, 90, 270):
        for t, p, pz in metodi._ocr(im.rotate(rot, expand=True)):
            q = [(x / k + dx, y / k + dy) for x, y in metodi._indietro(p, rot, W, H)]

            def pz2(i, j, pz=pz, rot=rot):
                r = pz(i, j)
                return [(x / k + dx, y / k + dy) for x, y in metodi._indietro(r, rot, W, H)] if r else None
            out.append((t, q, pz2, 0))
    return out


def _righe(im):
    """Righe lette in tutte e tre le rotazioni, con i poligoni riportati sull'immagine dritta. In più i quattro
    margini letti ingranditi due volte: lì stanno le scritte minuscole («Firmato Da: …» della firma digitale)."""
    W, H = im.size
    out = _righe_di(im)
    mx, my = int(W * 0.07), int(H * 0.06)
    for box in ((0, 0, mx, H), (W - mx, 0, W, H), (0, 0, W, my), (0, H - my, W, H)):
        pezzo = im.crop(box)
        pezzo = pezzo.resize((pezzo.size[0] * 2, pezzo.size[1] * 2))
        out += _righe_di(pezzo, box[0], box[1], 2.0)
    return out


def e_testo(im, righe) -> bool:
    """Pagina di testo (visura, perizia) invece di un disegno: tante righe lunghe e poco disegno."""
    if any(TESTO.search(t) for t, *_ in righe):
        return True
    lunghe = sum(1 for t, *_ in righe if len(t) > 40)
    # le righe vengono da tre rotazioni (ogni pagina si legge tre volte): un modulo catastale vecchio ne ha ~30
    return lunghe >= 45 or sum(len(t) for t, *_ in righe) > 6000


def _cerchi(im):
    """Timbri tondi: cerchi con raggio da timbro (a 200 dpi, 1,5–4 cm di diametro)."""
    import cv2
    g = np.asarray(im.convert("L"))
    s = 1.0
    if max(g.shape) > 1800:
        s = 1800 / max(g.shape)
        g = cv2.resize(g, None, fx=s, fy=s)
    g = cv2.medianBlur(g, 5)
    r0, r1 = int(60 * s * DPI / 200), int(170 * s * DPI / 200)
    c = cv2.HoughCircles(g, cv2.HOUGH_GRADIENT, dp=1.5, minDist=r1, param1=120, param2=60, minRadius=r0, maxRadius=r1)
    if c is None:
        return []
    return [(x / s, y / s, r / s) for x, y, r in c[0][:6]]


def zone(im, righe, pagina_pdf):
    W, H = im.size
    z, note = metodi._zone_ocr(im)
    if pagina_pdf is not None:
        zt, k = metodi._zone_testo(pagina_pdf, DPI / 72)
        if k:
            z += zt
            note.append("codice fiscale")
    fasce = [min(y for _, y in p) for t, p, *_ in righe if UFFICIO.search(t) and min(y for _, y in p) > 0.6 * H]
    if any(MODULO_VECCHIO.search(t) for t, *_ in righe):
        fasce.append(int(0.78 * H) + 60)
    if fasce:
        y0 = min(fasce) - 60
        z.append([(0, y0), (W, y0), (W, H), (0, H)])
        note.append("riquadro dell'ufficio con firme")
    for t, p, pz, r in righe:
        m = PAROLE_NOME.search(t)
        if m:
            q = pz(m.start(), len(t))
            z.append(metodi._allarga(q if q else p, 10))
            note.append("nome")
        if PAROLE_FIRMA.search(t):
            xs = [x for x, _ in p]
            ys = [y for _, y in p]
            h = max(ys) - min(ys)
            lw = max(xs) - min(xs)
            # firma e timbro stanno sotto o accanto all'etichetta
            x0, x1, y0, y1 = min(xs) - 3 * h, max(xs) + max(lw, 18 * h), min(ys) - 8 * h, max(ys) + 6 * h
            z.append([(x0, y0), (x1, y0), (x1, y1), (x0, y1)])
            note.append("firma o timbro")
    return z, note


def controllo(im) -> str | None:
    """Rilegge la pagina oscurata: motivo per cui NON è sicura, oppure None."""
    for t, *_ in _righe(im):
        s = t.upper().replace(" ", "")
        if metodi.CF.search(s):
            return "codice fiscale ancora leggibile"
        if RESTO_PERSONA.search(t) or metodi.SCRITTE_PERSONE.search(t) and re.search(r"[A-Z][a-z]+\s+[A-Z][a-z]+", t):
            return "possibile nome ancora leggibile"
        if MARCHI.search(t):
            return "marchio o scritta di un portale"
    return None


def pulisci(percorso, solo_pagine=None):
    """(esito, dettaglio, [immagini PIL delle pagine tenute]). esito: pulita | scartata.
    solo_pagine: numeri di pagina da guardare, da 1 (per cercare la pianta dentro una perizia senza leggerla tutta)."""
    tenute, motivi, note = [], [], []
    foto = 0
    for i, im, pag in pagine_di(percorso):
        if len(tenute) >= MAX_PAGINE or i >= MAX_VISTE:
            break
        if solo_pagine is not None and i + 1 not in solo_pagine:
            continue
        if e_foto(im):                             # prima di leggere: una foto non si legge e non si tiene
            foto += 1
            continue
        righe = _righe(im)
        if e_testo(im, righe):
            motivi.append(f"p{i + 1}: pagina di testo")
            continue
        if any(MARCHI.search(t) for t, *_ in righe):
            motivi.append(f"p{i + 1}: marchio di un portale")
            continue
        z, n = zone(im, righe, pag)
        dr = ImageDraw.Draw(im)
        for q in z:
            dr.polygon([(int(x), int(y)) for x, y in q], fill="black")
        nero = float((np.asarray(im.convert("L")) < 20).mean())
        if nero > 0.35:
            motivi.append(f"p{i + 1}: troppo oscurata")
            continue
        perche = controllo(im)
        if perche:
            motivi.append(f"p{i + 1}: {perche}")
            continue
        tenute.append(im)
        note += n
    if foto:
        motivi.append("%d pagine di foto" % foto)
    if not tenute:
        return "scartata", "; ".join(motivi)[:400] or "nessuna pagina", []
    det = "pagine tenute %d; oscurati: %s" % (len(tenute), ", ".join(sorted(set(note))) or "niente")
    if motivi:
        det += "; fuori: " + "; ".join(motivi)
    return "pulita", det[:400], tenute


def leggera(im):
    """La pagina come la vuole la Scheda: 1100 px di larghezza, qualità 55."""
    s = im.copy()
    if s.size[0] > 1100:
        s = s.resize((1100, round(s.size[1] * 1100 / s.size[0])))
    return s
