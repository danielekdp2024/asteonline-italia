"""Correzione automatica delle foto, versione 4 (regole di Daniele del 28/12/2026, sera, con la nuova regola sulle persone).

Percorso di ogni foto:
  arrivo («da controllare») → controllo Haiku (controllo_v3.mts) → correzione → ricontrollo Haiku + ricerca dei modelli
  dei marchi → «approvata», oppure secondo tentativo più largo → ricontrollo → stessa foto pulita dagli allegati PVP
  (perizia) → «da guardare». Le immagini Google, le mappe, le planimetrie e le foto vuote non vanno in galleria.
Le foto uguali (stessa impronta) si correggono una volta e il risultato si riusa.

REGOLA IN VIGORE (Daniele, 2/1/2027 ore 09:12, «SI COPRONO SOLO VISI E TARGHE»; supera le voci più vecchie qui sotto
dove sono in contrasto): si coprono solo i visi delle persone e le targhe leggibili; tutto il resto resta com'è, e una
copertura inutile è un errore.
  - non si coprono più foto appese intere, quadri, specchi, mobili, elettrodomestici, TV, porte, finestre, oggetti,
    cassette, citofoni, nomi e cartelli di agenzia, né i rettangoli e cerchi neri del perito (togli_cartelli e togli_nomi
    non si chiamano più; togli_oggetti cerca solo i visi nelle foto appese). La pulizia dei marchi dei portali resta;
  - visi: si copre solo il viso con un margine piccolo (ovale sul riquadro di Apple Vision o sulla testa presa dalla
    sagoma), mai la foto o la cornice. Visi più stretti di 15 px (rilevatori.LARGHEZZA_VISO, misurata il 2/1) non si
    toccano; il riquadro di Haiku, più largo del viso, conta da solo solo da 30 px (VISO_SICURO). Foto appese trovate
    da OWLv2: dentro si ingrandisce e si cerca il viso con Vision. Persona o oggetto in dubbio (sicuro: false): si copre
    solo se una sagoma di persona lo conferma (4681646/42665 ritaglio 2: bottiglie);
  - targhe: come prima, solo la targa leggibile. Sul DOPO contano solo le targhe nuove vicine a una targa coperta o già
    trovate sull'originale, e si riportano al tentativo dopo solo quelle a forma di targa d'auto (4681811/42759: foglio
    giallo sullo scooter). Targa data leggibile da un controllo ma non trovata dai rilevatori: «da guardare» solo se il
    riquadro di Haiku è largo almeno 60 px (TARGA_SICURA; 4681646/42664 e 42665 ritaglio 1: targhe bianche piccole);
  - «da guardare»: viso sopra la soglia o targa leggibile non coperti, coperture oltre un quarto della foto, errore dei
    rilevatori, immagini Google e mappe, pagine non ritagliate, cognome leggibile su citofono, porta o cassetta (non si
    copre; i soli nomi di battesimo non contano). Tolte le regole «stessa pagina» e «stessa scena», gli avvisi sui
    ritratti scartati e sui cartelli non coperti.

Correzioni (storia delle regole):
  - pagina con più foto o testo: si ritagliano le foto; ogni ritaglio rifà il percorso da capo;
  - marchi: modelli dell'archivio trovati per somiglianza a scale diverse, maschera dei soli tratti (marchi.py);
    marchi senza modello (scritte sovrimpresse «altro»): tratti trovati nel riquadro indicato da Haiku;
  - persone (scelta di Daniele del 30/12, dopo la prova difficile): il viso di una persona vera o di una foto di
    famiglia (anche appesa al muro) si sfoca se almeno uno tra primo controllo, ricontrollo e ritaglio ingrandito
    dice «riconoscibile», o se il controllo è in dubbio su quel viso (sicuro: false). Il ritaglio ingrandito non annulla
    più gli altri (4659004/1773, 4637499/16468: visi sfocati sul ritaglio, lasciati com'erano). Il corpo resta; niente
    LaMa sulle persone. Se dopo tre tentativi il viso si vede ancora: «da guardare». Giacche, cuscini, ombre, statue,
    TV, quadri, poster e persone di spalle (viso non riconoscibile, controllo sicuro) restano come sono;
  - ricontrollo dei marchi: la zona dove c'era la scritta si ritaglia PRIMA e DOPO, ingrandita, e Haiku dice se si
    legge ancora una parte della scritta o si riconosce il logo (zoom_v4.mts); se sì, la foto non è approvata. Aloni e
    macchie senza lettere vanno bene (Daniele, 30/12: 4647431/7892 e 4672254/33208 sì, 4658261/32206 no);
  - rilevatori locali (rilevatori.py, gratis, sempre la stessa risposta), su ogni foto prima della correzione e sul
    DOPO (Daniele, 30/12, dopo la prova da 36: Haiku non è l'unico a decidere): visi con Apple Vision, targhe con
    l'OCR, scritta Fallco «È vietata la riproduzione in qualsiasi forma» con l'OCR. Quello che trovano si corregge anche
    se Haiku non l'ha segnalato; se sul DOPO trovano ancora qualcosa, la foto va «da guardare»;
  - visi (30/12 sera): si sfoca ogni persona vera con il viso visibile, anche piccolo o dato «non riconoscibile»;
    restano come sono solo le persone di spalle o con il viso già coperto, e quadri, statue e TV quando il controllo ne
    è sicuro. La sfocatura copre il viso trovato da Apple Vision o, se manca, un riquadro ragionevole attorno alla
    testa. Viso già sfocato, ricontrollo solo in dubbio e Vision che non trova più un viso: si approva (4640301/16421);
  - visi senza Apple Vision (Daniele, 31/12, 4664139/8714: il riquadro di Haiku era sopra la testa, sul muro): la testa
    si prende dalla sagoma della persona trovata da Vision in una zona ampia; vale solo se tocca il riquadro di Haiku
    (allargato di più al secondo tentativo), altrimenti «viso non verificato» e la foto non si approva in quel
    tentativo. Ogni viso coperto così si ricontrolla con Haiku sul ritaglio ingrandito PRIMA/DOPO («si vede ancora il
    viso?»); in dubbio la foto non è approvata;
  - logo Fallco (31/12, 4662563/23369: restavano un blocco rosso e uno blu): modello del logo intero (martelletto, base e
    fascia rossa, modelli/fallco_logo.png), LaMa su tutta la forma; se nella forma restano pixel rossi o blu del logo la
    foto non si approva. Con un segno Fallco (logo, «È vietata la riproduzione», marchio Fallco) la scritta
    «www.fallcoaste.it» si cerca col suo modello sulla riga indicata qualunque portale dica Haiku (4658261/32206, giro 4);
  - targhe (Daniele, 1/1/2027 ore 22:23, «SOLO LA TARGA LEGGIBILE», supera la regola del 30/12 su 4656992/186): si copre
    solo la targa, e solo se si legge per intero nella foto che andrebbe online: larga almeno 30 px (auto) o alta
    almeno 10 px (moto e scooter, targa quasi quadrata), soglia misurata su 25 targhe vere. Il veicolo non si copre
    mai (niente parte bassa, veicolo intero o fascia del paraurti). Ogni veicolo abbastanza vicino si ingrandisce e
    si cerca la targa (YOLO e OCR); se Haiku la dà leggibile ma il punto esatto non si trova, la foto va «da
    guardare». Targa non leggibile, lontana o non visibile: nessun intervento (42753 ritaglio 2: la targa del SUV
    bianco resta scoperta). Targa già coperta dal perito (striscia nera): la foto resta com'è (4681666 foto 1);
  - visi già coperti dal perito (4681618 foto 4), riflessi senza viso riconoscibile (4681812 foto 9) e statuette
    (4619893 foto 6): non si toccano. Foto appese solo se c'è o può esserci una persona (oggetti.py). Porte,
    finestre, tende, ante, basculanti, grondaie, ringhiere e cancelli mai; cassette e citofoni solo con etichetta;
  - nomi: OCR del Mac per trovare la scritta indicata da Haiku, sfocatura; se non la trova, sfocatura del riquadro.

Uso (le fasi Haiku girano in mezzo, vedi prova_v3.sh):
  correzione_v4.py prepara  <cartella>        lista.json + controllo_prima.jsonl → passo0.jsonl, ritagli/, lista_ritagli.json
  correzione_v4.py raddrizza <cartella>       ritagli girati secondo verso_ritagli.jsonl (verso_v3.mts) → raddrizzati.json
  correzione_v4.py correggi <cartella> <n> [id,id]   tentativo n (1, 2 o 3) → dopo<n>/, passo<n>.jsonl, lista_dopo<n>.json
  correzione_v4.py esiti    <cartella>        → esiti.jsonl (approvate, da guardare, escluse) e perizia.json
  correzione_v4.py zoom     <cartella> <fase>  ritagli ingranditi da verificare → lista_zoom_<fase>.json
  correzione_v4.py applica  <cartella> <fase>  risultati di zoom_<fase>.jsonl dentro il controllo della fase
    fase: prima (controllo_prima + controllo_ritagli), 1, 2 (ricontrollo1/2 con i marchi PRIMA/DOPO), perizia
"""
from __future__ import annotations

import glob
import json
import os
import re
import sys
import time

import cv2 as cv
import numpy as np
from PIL import Image

QUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, QUI)
import correzione as C  # noqa: E402  (Apple Vision, LaMa a 512, sfocature, OCR)
import marchi as MA  # noqa: E402
import rilevatori as R  # noqa: E402  (visi, targhe e scritta Fallco: rilevatori locali, gratis)
import oggetti as O  # noqa: E402  (veicoli, foto appese, cassette delle lettere: Apple Vision e OWLv2, gratis)

BASE = os.path.expanduser("~/Library/Application Support/AsteControlloFoto")
LPD = f"{BASE}/modelli/yunet_lpd"
_lpd = None


def nome_f(i):
    return i.replace("/", "_").replace("#", "_r")


def leggi_jsonl(p):
    return [json.loads(l) for l in open(p)] if os.path.exists(p) else []


def box_px(b, H, W, k=1.0):
    """Riquadro di Haiku (millesimi) in pixel, allargato di k attorno al centro."""
    x0, y0, x1, y1 = [max(0.0, min(1000.0, float(v))) for v in (list(b) + [0, 0, 0, 0])[:4]]
    if x1 < x0:
        x0, x1 = x1, x0
    if y1 < y0:
        y0, y1 = y1, y0
    cx, cy, w, h = (x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) * k, (y1 - y0) * k
    X0, X1 = int(max(0, (cx - w / 2) / 1000 * W)), int(min(W, (cx + w / 2) / 1000 * W))
    Y0, Y1 = int(max(0, (cy - h / 2) / 1000 * H)), int(min(H, (cy + h / 2) / 1000 * H))
    return X0, Y0, max(X0 + 2, X1), max(Y0 + 2, Y1)


def rett(shape, b):
    m = np.zeros(shape, bool)
    x0, y0, x1, y1 = b
    m[y0:y1, x0:x1] = True
    return m


# ---------------------------------------------------------------- impronta (foto uguali)
def impronta(a):
    g = cv.resize(cv.cvtColor(a, cv.COLOR_RGB2GRAY), (17, 16), interpolation=cv.INTER_AREA).astype(np.int16)
    d = (g[:, 1:] > g[:, :-1]).flatten()
    return "".join("1" if v else "0" for v in d)


def distanza(h1, h2):
    return sum(c1 != c2 for c1, c2 in zip(h1, h2))


# ---------------------------------------------------------------- pagine con più foto
def _rettangolo_massimo(m):
    """Il rettangolo pieno più grande dentro la maschera m (metodo dell'istogramma). (area, x0, y0, x1, y1)"""
    h, w = m.shape
    alt = np.zeros(w, int)
    best = (0, 0, 0, 0, 0)
    for y in range(h):
        alt = np.where(m[y], alt + 1, 0)
        pila = []
        for x in range(w + 1):
            cur = alt[x] if x < w else 0
            inizio = x
            while pila and pila[-1][1] >= cur:
                i0, hh = pila.pop()
                area = hh * (x - i0)
                if area > best[0]:
                    best = (area, i0, y - hh + 1, x, y + 1)
                inizio = i0
            pila.append((inizio, cur))
    return best


def _riempi(m):
    p = np.pad(m.astype(np.uint8), 1)
    f = p.copy()
    cv.floodFill(f, np.zeros((p.shape[0] + 2, p.shape[1] + 2), np.uint8), (0, 0), 2)
    return ((p > 0) | (f == 0))[1:-1, 1:-1]


def ritaglia_pagina(a):
    """Le foto dentro una pagina: zone non bianche, grandi e rettangolari (i buchi bianchi dentro una foto si
    riempiono). Una zona che non è un rettangolo (foto sovrapposte o attaccate) si divide prendendo uno alla volta
    i rettangoli pieni più grandi. [(x0,y0,x1,y1)]"""
    H, W = a.shape[:2]
    g = cv.cvtColor(a, cv.COLOR_RGB2GRAY)
    s = a.max(2).astype(int) - a.min(2).astype(int)
    pieno = ((g < 232) | (s > 35)).astype(np.uint8)
    pieno = cv.morphologyEx(pieno, cv.MORPH_OPEN, np.ones((5, 5), np.uint8))
    pieno = cv.morphologyEx(pieno, cv.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    n, lab, st, _ = cv.connectedComponentsWithStats(pieno, 8)
    out = []
    k = 4
    for i in range(1, n):
        x, y, w, h, area = st[i]
        if w * h < 0.035 * W * H or w < 0.15 * W or h < 0.08 * H:
            continue
        cm = _riempi(lab[y:y + h, x:x + w] == i)
        if cm.mean() >= 0.88:
            rett_ = [(x, y, x + w, y + h)]
        else:
            piccola = cv.resize(cm.astype(np.uint8), (max(1, w // k), max(1, h // k)), interpolation=cv.INTER_AREA) > 0
            rett_ = []
            for _ in range(6):
                ar, x0, y0, x1, y1 = _rettangolo_massimo(piccola)
                if ar * k * k < 0.035 * W * H or (x1 - x0) * k < 0.15 * W or (y1 - y0) * k < 0.08 * H:
                    break
                piccola[y0:y1, x0:x1] = False
                rett_.append((x + x0 * k, y + y0 * k, x + x1 * k, y + y1 * k))
        for x0, y0, x1, y1 in rett_:
            rit = a[y0:y1, x0:x1]
            if ((rit > 235).all(2)).mean() > 0.45:      # testo fitto, non una foto
                continue
            out.append((int(x0), int(y0), int(x1), int(y1)))
    out.sort(key=lambda b: (b[1] // max(1, H // 20), b[0]))
    return out


# ---------------------------------------------------------------- tratti di scritte senza modello
def tratti_scritta(a, b):
    """Scritta sovrimpressa nel riquadro b: pixel lontani dallo sfondo locale (mediana) per luce E colore (spazio Lab).
    Versione 4: con la sola luminosità una scritta rossa su fondo grigio restava quasi intera (4665449/01)."""
    x0, y0, x1, y1 = b
    r = np.ascontiguousarray(a[y0:y1, x0:x1])
    out = np.zeros(a.shape[:2], bool)
    if r.size == 0 or min(r.shape[:2]) < 4:
        return out
    k = min(255, int(max(5, (y1 - y0) / 2)) | 1)
    bg = np.stack([cv.medianBlur(np.ascontiguousarray(r[..., i]), k) for i in range(3)], 2)
    d = np.linalg.norm(cv.cvtColor(r, cv.COLOR_RGB2LAB).astype(np.float32) - cv.cvtColor(bg, cv.COLOR_RGB2LAB).astype(np.float32), axis=2)
    m = (d > max(14, np.percentile(d, 80))).astype(np.uint8)
    m = cv.morphologyEx(m, cv.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    n, lab, st, _ = cv.connectedComponentsWithStats(m, 8)
    keep = np.zeros_like(m)
    for i in range(1, n):
        if st[i, cv.CC_STAT_AREA] >= 12:
            keep[lab == i] = 1
    out[y0:y1, x0:x1] = cv.dilate(keep, np.ones((5, 5), np.uint8)) > 0
    return out


def spegni_colore(b, m):
    """Dentro la maschera riporta il colore (a, b di Lab) a quello dello sfondo vicino: via i puntini colorati di LaMa."""
    if not m.any():
        return b
    lab = cv.cvtColor(b, cv.COLOR_RGB2LAB)
    for i in (1, 2):
        lab[..., i] = np.where(m, cv.medianBlur(np.ascontiguousarray(lab[..., i]), 21), lab[..., i])
    return cv.cvtColor(lab, cv.COLOR_LAB2RGB)


# ---------------------------------------------------------------- persone
def persone_vision(a):
    volti, corpi, ist, seg = C.vision(a)
    return volti, C.componenti(ist, seg, corpi)


def sagoma_nel_riquadro(a, b):
    """Apple Vision su un ingrandimento del riquadro di Haiku: maschera della persona nella foto intera, o None."""
    H, W = a.shape[:2]
    x0, y0, x1, y1 = b
    pw, ph = int((x1 - x0) * 0.35) + 8, int((y1 - y0) * 0.35) + 8
    X0, Y0, X1, Y1 = max(0, x0 - pw), max(0, y0 - ph), min(W, x1 + pw), min(H, y1 + ph)
    crop = a[Y0:Y1, X0:X1]
    k = 1.0
    if max(crop.shape[:2]) < 900:
        k = 900 / max(crop.shape[:2])
        crop = cv.resize(crop, None, fx=k, fy=k, interpolation=cv.INTER_CUBIC)
    try:
        _, corpi, ist, seg = C.vision(crop)
    except C.VisionErrore:
        return None
    m = ist | seg
    if m.mean() < 0.01:
        return None
    m = cv.resize(m.astype(np.uint8), (X1 - X0, Y1 - Y0), interpolation=cv.INTER_NEAREST) > 0
    out = np.zeros((H, W), bool)
    out[Y0:Y1, X0:X1] = m
    # solo la parte che tocca il riquadro di Haiku
    n, lab, st, _ = cv.connectedComponentsWithStats(out.astype(np.uint8), 8)
    tiene = np.zeros_like(out)
    R = rett((H, W), b)
    for i in range(1, n):
        c = lab == i
        if (c & R).sum() > 0.3 * c.sum():
            tiene |= c
    return tiene if tiene.any() else None


VERI = ("persona_vera", "foto_di_famiglia")
FOTOGRAFICO = ("si", "dubbio")


RIFLESSO = re.compile(r"rifless", re.I)
# Daniele, 2/1/2027 sera («VISI VICINI E COPERTURE TROPPO GRANDI», punto 3): santini e immagini sacre, anche stampati su
# libri, giornali e riviste, non si coprono (4664747/27702: Madonna velata su un giornale)
SACRO = re.compile(r"sacr|santin|madonna|ges[uù]\b|cristo|religios|\bsant[oa]\b|padre pio|crocifiss|icona|immaginett|"
                   r"vergine|angel[oi]\b", re.I)
STATUA = re.compile(r"statu", re.I)
# Daniele, 2/1/2027 notte («IMMAGINI SACRE E PERSONE VERE», punto 1): la parola sacra conta solo se dice che l'immagine
# stessa è sacra. Non contano le parole negate («non è un santino») né gli oggetti vicini («accanto a una statua della
# Madonna», «alle spalle un crocifisso», «bambina con abito religioso»). Con «forse», «potrebbe»… è un dubbio.
NEGATA = re.compile(r"\b(non|né|ne|nessun[oa]?|senza|neanche|nemmeno|neppure)\b", re.I)
VICINA = re.compile(r"\b(accanto|vicin[oa]|spalle|dietro|davanti|sopra|sotto|fianco|sfondo|parete|muro|con|tiene|"
                    r"regge|stringe|in mano|indoss\w*|abit[oi]|vestit\w*|collan\w*|medaglie\w*|appes[oa]|tra|fra|"
                    r"presso|verso|sul|sulla|sui|sulle|nel|nella|davant\w*)\b", re.I)
DUBBIA = re.compile(r"\b(forse|potrebb\w*|sembr\w*|par(e|rebbe|iono)|probabil\w*|dubbi\w*|incert\w*|presumibil\w*|"
                    r"ipotes\w*|non chiar\w*|non si capisce|difficile dire|simile)\b|\?", re.I)
# tipo di risposta: ogni riquadro ricorda quale controllo l'ha dato (prima = controllo sull'originale, r1, r2… = i
# ricontrolli sul DOPO); due riquadri dello stesso controllo sono sempre due persone o due immagini
def controllo_di(p):
    return p.get("_controllo") or ("dopo" if p.get("dal_dopo") else "prima")


def sacro_dalla_nota(testo):
    """«si» se la nota dice con certezza che l'immagine stessa è sacra, «dubbio» se lo dice con un dubbio, None se non
    lo dice (parola negata, oggetto vicino o nessuna parola sacra). Si guarda ogni frase per conto suo."""
    esito = None
    for fr in re.split(r"[.;:\n]|,\s*(?=[a-zà-ù]+\s)", testo or ""):
        for m in SACRO.finditer(fr):
            prima = fr[:m.start()]
            if NEGATA.search(prima) or VICINA.search(prima[-40:]):
                continue
            if DUBBIA.search(fr):
                esito = esito or "dubbio"
            else:
                return "si"
    return esito


def immagine_sacra(p):
    """Immagine sacra certa: non si copre. Solo un quadro, poster o statua (una persona vera o una foto di famiglia non
    è mai un'immagine sacra, Daniele 2/1/2027 notte, punto 1a)."""
    return bool(p.get("sacro")) and p.get("tipo") not in VERI


def sacro_in_dubbio(p):
    return bool(p.get("sacro_dubbio")) and p.get("tipo") != "persona_vera" and not immagine_sacra(p)


def annota_persone(e):
    """Daniele, 1/1/2027 ore 22:23: riflessi nel vetro senza un viso riconoscibile (4681812 foto 9) e statuette
    (4619893 foto 6, ritaglio 1) non si toccano. Il controllo li descrive nella nota: una persona non riconoscibile in
    una foto la cui nota parla di riflesso è un riflesso; un «quadro, poster o statua» senza aspetto fotografico sicuro
    in una foto la cui nota parla di statua o statuina è una statuetta. Segna p["riflesso"] e p["statuetta"]."""
    if not e:
        return e
    nota = e.get("nota") or ""
    pp = e.get("persone", []) or []
    for p in pp:
        p.pop("sacro", None), p.pop("sacro_dubbio", None)
    for p in pp:
        if p.get("tipo") == "persona_vera":
            continue                     # una persona vera non è mai un'immagine sacra (punto 1a)
        s_ = p.get("immagine_sacra")     # risposta a parte del controllo, nei giri nuovi (punto 1e)
        if s_ not in ("si", "no", "dubbio"):
            s_ = sacro_dalla_nota(" . ".join([p.get("zoom_foto_nota") or "", p.get("zoom_nota") or "",
                                              p.get("nota") or "", p.get("descrizione") or ""]))
        if s_ == "si" and p.get("tipo") != "foto_di_famiglia":
            p["sacro"] = True
        elif s_ in ("si", "dubbio"):     # foto di famiglia data per sacra: i controlli non sono d'accordo, si guarda
            p["sacro_dubbio"] = True
    # il segno passa solo allo stesso viso visto da un ALTRO controllo (punto 1d), mai a una persona vicina
    segnati = [p for p in pp if (p.get("sacro") or p.get("sacro_dubbio")) and p.get("viso")]
    for p in pp:
        v = p.get("viso")
        if not v or p.get("tipo") == "persona_vera" or p.get("sacro") or p.get("sacro_dubbio"):
            continue
        for q in segnati:
            if controllo_di(q) == controllo_di(p) or not stesso_viso(v, q["viso"]):
                continue
            if q.get("sacro") and p.get("tipo") != "foto_di_famiglia":
                p["sacro"] = True
            else:
                p["sacro_dubbio"] = True
    for p in pp:
        n = " ".join([nota, p.get("zoom_foto_nota") or "", p.get("zoom_nota") or ""])
        if p.get("tipo") == "quadro_poster_o_statua" and p.get("aspetto_fotografico") != "si" and STATUA.search(n):
            p["statuetta"] = True
        if (p.get("tipo") in VERI and not p.get("viso_riconoscibile") and p.get("zoom") is not True
                and RIFLESSO.search(n)):
            p["riflesso"] = True
    return e


def stesso_viso(v, q):
    """Due riquadri (millesimi) dello stesso viso: si sovrappongono molto o il centro dell'uno cade nell'altro."""
    ta, tb = (v[0], v[1], v[2] - v[0], v[3] - v[1]), (q[0], q[1], q[2] - q[0], q[3] - q[1])
    return R._iou(ta, tb) > 0.3 or _centro_in(v, q) or _centro_in(q, v)


def _centro_in(v, q, k=1.0):
    """Il centro del riquadro v (millesimi) cade nel riquadro q (millesimi) allargato di k?"""
    cx, cy = (v[0] + v[2]) / 2, (v[1] + v[3]) / 2
    mx, my = (q[0] + q[2]) / 2, (q[1] + q[3]) / 2
    hw, hh = abs(q[2] - q[0]) * k / 2, abs(q[3] - q[1]) * k / 2
    return mx - hw <= cx <= mx + hw and my - hh <= cy <= my + hh


def foto_in_cornice(p):
    """Daniele, 31/12/2026 (4678296/38900, giro 9: stampa d'epoca in bianco e nero data per «quadro» e lasciata
    scoperta): un viso in un quadro, poster o statua che ha l'aspetto di una fotografia si copre come una foto di
    famiglia, anche se è una stampa d'epoca; nel dubbio si copre. Basta che lo dica un controllo (aspetto_fotografico
    del controllo o del ricontrollo, zoom_foto del ritaglio ingrandito). Dipinti, disegni, santini e statue no."""
    return (p.get("tipo") == "quadro_poster_o_statua" and not p.get("statuetta") and not immagine_sacra(p)
            and not sacro_in_dubbio(p) and (p.get("aspetto_fotografico") in FOTOGRAFICO or p.get("zoom_foto") in FOTOGRAFICO))


def da_coprire_come_foto(p):
    """Persona vera, foto di famiglia o ritratto fotografico in cornice: il viso si tratta come una persona."""
    return (p.get("tipo") in VERI and not sacro_in_dubbio(p)) or foto_in_cornice(p)


def dipinto_sicuro(p):
    """Daniele, 31/12/2026, punto 5: un viso trovato da Apple Vision dentro una cornice si lascia solo se il controllo
    è sicuro che sia un dipinto, un disegno, un santino o una statua: tipo quadro, sicuro, aspetto «no» e il ritaglio
    ingrandito non dice «sì» o «dubbio». Senza la risposta sull'aspetto (controlli vecchi) non è sicuro."""
    return (p.get("tipo") == "quadro_poster_o_statua" and p.get("sicuro") is True
            and p.get("aspetto_fotografico") == "no" and p.get("zoom_foto") not in FOTOGRAFICO)


def viso_ancora(p):
    """Scelta di Daniele del 30/12: un viso di una persona vera o di una foto di famiglia conta se un controllo lo dà
    riconoscibile (viso_riconoscibile del controllo o zoom True del ritaglio ingrandito) o se il controllo è in dubbio
    su quel viso (sicuro: false). È la regola del giudizio sul DOPO (problemi): lì «non riconoscibile, sicuro» vuol dire
    di solito che il viso l'abbiamo già sfocato noi; se la testa è stata presa senza Apple Vision decide il ritaglio
    ingrandito PRIMA/DOPO (zoom_visi)."""
    if p.get("tipo") not in VERI or p.get("riflesso") or sacro_in_dubbio(p):
        return False
    return bool(p.get("viso_riconoscibile")) or p.get("zoom") is True or p.get("sicuro") is False


def viso_da_coprire(p):
    """Che cosa si sfoca nella correzione. Oltre a viso_ancora: Daniele, 31/12 sera (4664139/8714, giro 6), se Haiku
    segnala una PERSONA VERA con il riquadro del viso, la testa si copre anche quando la dà «non riconoscibile, sicuro».
    Eccezione (regola di Daniele): persona di spalle o con il viso già coperto (campo di_spalle del controllo), la foto
    non si tocca. Vale per le persone viste da Haiku sulla foto ORIGINALE: quelle dei ricontrolli sul DOPO (dal_dopo)
    seguono viso_ancora, perché lì il viso «non riconoscibile» è di solito quello già sfocato."""
    if p.get("riflesso") or immagine_sacra(p) or sacro_in_dubbio(p):
        return False
    if viso_ancora(p) or foto_in_cornice(p):
        return True
    return (p.get("tipo") == "persona_vera" and bool(p.get("viso")) and not p.get("dal_dopo")
            and p.get("di_spalle") is not True)


def _si_toccano(a, b):
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


def escludi_volti(e, H, W):
    """Riquadri di TV e schermi che il controllo dà con sicurezza, e di dipinti, disegni, santini e statue su cui è
    sicuro (dipinto_sicuro): i loro visi non si toccano. Se un altro controllo vede nello stesso punto una persona o
    un ritratto fotografico (primo controllo e ricontrollo uniti al secondo tentativo), il riquadro non si esclude."""
    annota_persone(e)
    pp = [p for p in (e or {}).get("persone", []) if p.get("viso")]
    tenere = [box_px(p["viso"], H, W, 1.0) for p in pp if da_coprire_come_foto(p)]
    out = []
    for p in pp:
        if immagine_sacra(p) or sacro_in_dubbio(p):   # immagine sacra, certa o in dubbio: Vision non la copre
            b = box_px(p["viso"], H, W, 1.3)
            # ma non dove c'è una persona vera (santino accanto a una persona): lì Vision serve
            if not any(_si_toccano(b, t) for t in tenere):
                out.append(b)
            continue
        if not ((p.get("tipo") == "in_tv_o_schermo" and p.get("sicuro") is not False) or dipinto_sicuro(p)):
            continue
        b = box_px(p["viso"], H, W, 1.3)
        if not any(_si_toccano(b, t) for t in tenere):
            out.append(b)
    return out


def volti_nel_riquadro(a, b):
    """Apple Vision su un ingrandimento del riquadro: i visi piccoli che sulla foto intera sfuggono."""
    H, W = a.shape[:2]
    x0, y0, x1, y1 = b
    crop = a[y0:y1, x0:x1]
    if crop.size == 0 or min(crop.shape[:2]) < 4:
        return []
    try:
        vv = R.volti(crop)
    except C.VisionErrore:
        return []
    return [(vx + x0, vy + y0, vw, vh) for vx, vy, vw, vh in (v["box"] for v in vv)]


def testa(viso, H, W):
    """Riquadro ragionevole attorno alla testa quando Vision non trova il viso (Daniele, 30/12: in 4659004/1773,
    4647431/7892 e 4664139/8714 gli ovali coprivano molto più del viso). Se il riquadro di Haiku è alto e stretto
    (testa e corpo) si prende il quadrato in alto; il lato non supera il 30% del lato corto della foto."""
    x0, y0, x1, y1 = box_px(viso, H, W, 1.0)
    w, h = max(2, x1 - x0), max(2, y1 - y0)
    lato = min(w, h, int(0.30 * min(H, W)))
    lato = max(lato, int(0.02 * min(H, W)), 6)
    cx = (x0 + x1) / 2
    cy = y0 + lato / 2 if h > 1.4 * w else (y0 + y1) / 2
    return (cx - lato / 2, cy - lato / 2, lato, lato)


def _sagome_in_zona(a, zona):
    """Apple Vision (sagome delle persone) su un ingrandimento della zona [x0,y0,x1,y1] in pixel: lista delle maschere
    delle singole persone nella foto intera (vuota se non ne trova)."""
    H, W = a.shape[:2]
    X0, Y0, X1, Y1 = [int(v) for v in zona]
    X0, Y0, X1, Y1 = max(0, X0), max(0, Y0), min(W, X1), min(H, Y1)
    if max(H, W) <= 1600:        # foto piccola: sempre la foto intera, così la sagoma non dipende dal ritaglio
        X0, Y0, X1, Y1 = 0, 0, W, H
    if X1 - X0 < 8 or Y1 - Y0 < 8:
        return []
    chiave = (H, W, X0, Y0, X1, Y1, hash(a[::5, ::5].tobytes()))
    if chiave in _SAGOME:
        return _SAGOME[chiave]
    crop = a[Y0:Y1, X0:X1]
    k = 1600 / max(crop.shape[:2]) if max(crop.shape[:2]) < 1600 else 1.0
    if k > 1:
        crop = cv.resize(crop, None, fx=k, fy=k, interpolation=cv.INTER_CUBIC)
    try:
        _, _, ist, seg = C.vision(crop)
    except C.VisionErrore:
        return []
    m = cv.resize((ist | seg).astype(np.uint8), (X1 - X0, Y1 - Y0), interpolation=cv.INTER_NEAREST)
    n, lab, st, _ = cv.connectedComponentsWithStats(m, 8)
    out = []
    for i in range(1, n):
        if st[i, cv.CC_STAT_AREA] < max(12, 0.002 * m.size):
            continue
        c = np.zeros((H, W), bool)
        c[Y0:Y1, X0:X1] = lab == i
        out.append(c)
    _SAGOME.clear()
    _SAGOME[chiave] = out
    return out


_SAGOME = {}


def testa_della_sagoma(s):
    """Riquadro (x, y, w, h) della testa: la parte alta della sagoma di una persona. La larghezza della testa è quella
    della sagoma nelle prime righe; si prende un quadrato di quel lato (non più di un terzo dell'altezza della sagoma)
    dalla cima, con un po' di margine. None se la sagoma è troppo piccola."""
    ys, xs = np.where(s)
    if len(ys) < 12:
        return None
    yt, yb = ys.min(), ys.max()
    hs = yb - yt + 1
    banda = s[yt:yt + max(3, int(0.12 * hs))]
    larg = [r.sum() for r in banda if r.any()]
    lt = float(np.percentile(larg, 80)) if larg else 0
    lato = max(4.0, min(1.35 * lt, hs / 3))
    righe = s[yt:int(yt + lato)]
    cols = np.where(righe.any(0))[0]
    cx = (cols.min() + cols.max()) / 2 if len(cols) else xs.mean()
    lato *= 1.25
    return (cx - lato / 2, yt - 0.12 * lato, lato, lato * 1.1)


def _interseca(z, b):
    """z (x, y, w, h) e b [x0,y0,x1,y1] si sovrappongono?"""
    x, y, w, h = z
    return min(x + w, b[2]) > max(x, b[0]) and min(y + h, b[3]) > max(y, b[1])


def testa_da_sagoma(a, viso, larga):
    """Daniele, 31/12 (4664139/8714, giro 5): quando Apple Vision non trova il viso, il riquadro di Haiku può essere
    fuori posto (era sopra la testa, sul muro). Si cerca la sagoma della persona in una zona allargata attorno al
    riquadro e si prende la parte alta della sagoma. Vale solo se la testa trovata tocca il riquadro di Haiku un po'
    allargato (di più al secondo tentativo). Restituisce (x, y, w, h) oppure None."""
    H, W = a.shape[:2]
    # zona ampia (almeno il 40% della foto per lato): su un ritaglio stretto la persona tagliata dal bordo dà sagome
    # instabili (4664139/8714, 250x187: cima della sagoma tra y 52 e 94 secondo il ritaglio; sulla zona ampia y 76)
    zona = _ritaglio_wh(H, W, box_px(viso, H, W, 1.0), 8.0 if larga else 6.0, 0.4)
    vicino = box_px(viso, H, W, 2.6 if larga else 1.6)
    cx, cy = (vicino[0] + vicino[2]) / 2, (vicino[1] + vicino[3]) / 2
    migliore = None
    for s in _sagome_in_zona(a, zona):
        t = testa_della_sagoma(s)
        if t is None or not _interseca(t, vicino):
            continue
        d = abs(t[0] + t[2] / 2 - cx) + abs(t[1] + t[3] / 2 - cy)
        if migliore is None or d < migliore[0]:
            migliore = (d, t)
    return migliore[1] if migliore else None


def nessuna_sagoma_vicina(a, viso):
    """Apple Vision non trova nessuna sagoma di persona vicino al riquadro di Haiku (4 volte il riquadro)? Distingue
    la «persona» in dubbio che non è una persona (4659004/1773: macchia sulla ringhiera) da quella vera con il
    riquadro fuori posto (4664139/8714, giro 5: la sagoma c'è, sotto il riquadro)."""
    H, W = a.shape[:2]
    zona = _ritaglio_wh(H, W, box_px(viso, H, W, 1.0), 8.0, 0.4)
    x0, y0, x1, y1 = box_px(viso, H, W, 4.0)
    return not any(s[y0:y1, x0:x1].any() for s in _sagome_in_zona(a, zona))


def sagome_vicine_col_perito(a, viso):
    """Le sagome di persona vicine al riquadro di Haiku hanno tutte la testa già coperta dal perito? Allora quel
    riquadro (braccio, mano, pezzo di persona dietro la porta) è della stessa persona: non si tocca (4681618 foto 4,
    ritaglio 2: tre riquadri di Haiku per una sola persona con la testa coperta da un cerchio nero)."""
    H, W = a.shape[:2]
    zona = _ritaglio_wh(H, W, box_px(viso, H, W, 1.0), 8.0, 0.4)
    x0, y0, x1, y1 = box_px(viso, H, W, 4.0)
    vicine = [s for s in _sagome_in_zona(a, zona) if s[y0:y1, x0:x1].any()]
    teste = [testa_della_sagoma(s) for s in vicine]
    return bool(vicine) and all(t is not None and R.gia_coperta(a, t, 0.35) for t in teste)


def _coperto(p):
    return {"persona_vera": "viso coperto (sfocatura)", "foto_di_famiglia": "viso della foto di famiglia coperto"}.get(
        p["tipo"], "viso del ritratto fotografico in cornice coperto")


def riconoscibile(p):
    """Un controllo dà il viso riconoscibile: il controllo (viso_riconoscibile) o il ritaglio ingrandito (zoom True)."""
    return bool(p.get("viso_riconoscibile")) or p.get("zoom") is True


def togli_persone(a, e, larga, fatto, volti_locali=(), sfocati=None, senza_vision=None, perito=None, lasciati=None,
                  avvisi=None):
    """Si sfoca SOLO il viso, con un margine piccolo (Daniele, 2/1/2027 ore 09:12): quello trovato da Apple Vision (foto
    intera o riquadro ingrandito) o la testa presa dalla sagoma della persona. Mai il riquadro di Haiku da solo, mai la
    foto o la cornice intera.
      - visi più stretti di R.LARGHEZZA_VISO: troppo piccoli per riconoscere la persona, non si toccano (punto 2c);
      - persona vera: il viso si copre se un controllo lo dà riconoscibile o dubbio o lo vede (regole del 30 e 31/12);
        se Vision non trova il viso si prende la testa dalla sagoma della persona. Se il dubbio è se sia una persona o
        un oggetto (sicuro: false) e nessuna sagoma di persona lo conferma, non si copre (punto 2e: in 4681646/42665
        ritaglio 2 erano bottiglie);
      - foto di famiglia e ritratti in cornice: si cerca il viso con Vision sul riquadro ingrandito; se non lo trova la
        foto non si copre (se un controllo lo dà riconoscibile la foto va «da guardare»);
      - teste già coperte dal perito, riflessi senza viso, statuette, quadri, TV: non si toccano.
    perito e lasciati: riquadri (x, y, w, h) delle persone lasciate apposta (testa del perito; viso piccolo o persona
    non confermata), che il giudizio sul DOPO non conta.
    avvisi: Daniele, 2/1/2027 («VISI, UN BUCO DA CHIUDERE»): un viso che un controllo dà riconoscibile, largo almeno
    R.LARGHEZZA_VISO anche solo nel riquadro di Haiku (15-29 px compresi), che non si copre perché né Apple Vision né la
    sagoma della persona lo trovano, manda la foto «da guardare». Non va in lasciati: anche il giudizio sul DOPO lo conta.
    Restano fuori dipinti, disegni, santini, statue, riflessi, persone di spalle e visi già coperti (perito)."""
    H, W = a.shape[:2]
    annota_persone(e)
    pp = e.get("persone", [])
    k = 1.25 if larga else 1.15
    lasciati = [] if lasciati is None else lasciati

    def riquadro(p):
        x0, y0, x1, y1 = box_px(p["viso"], H, W, 1.0)
        return (x0, y0, x1 - x0, y1 - y0)

    def del_perito(p, zona=None, forza=False):
        """Testa già coperta dal perito (cerchio nero, 4681618 foto 4): non si tocca (Daniele, 1/1/2027 ore 22:23)."""
        r = riquadro(p)
        if forza or R.gia_coperta(a, r, 0.35) or (zona is not None and R.gia_coperta(a, zona, 0.35)):
            if perito is not None:
                perito.append(r)
            lasciate.append("testa già coperta dal perito")
            return True
        return False

    def lascia(p, perche):
        lasciati.append(riquadro(p))
        lasciate.append(perche)

    def lascia_o_avvisa(p, perche):
        # riconoscibile per un controllo e non più stretto della soglia: non si copre alla cieca, si guarda
        if riconoscibile(p) and riquadro(p)[2] >= R.LARGHEZZA_VISO:
            if avvisi is not None:
                avvisi.append(f"viso riconoscibile non coperto: {perche} (riquadro di {riquadro(p)[2]} px)")
            lasciate.append("viso riconoscibile non trovato (da guardare)")
        else:
            lascia(p, perche)

    # Daniele, 2/1/2027 sera («VISI VICINI», punto 1): ogni viso riconoscibile deve avere una copertura sua, che cade sul
    # suo riquadro; un viso trovato da Apple Vision (foto intera, ritaglio ingrandito o testa della sagoma) vale per una
    # persona sola: quella il cui riquadro di Haiku ha il centro più vicino. Prima due persone vicine si prendevano lo
    # stesso viso e la prima restava scoperta senza avviso.
    candidati = [p for p in pp if p.get("viso") and da_coprire_come_foto(p) and not p.get("riflesso")]
    rq = [box_px(q["viso"], H, W, 1.0) for q in candidati]

    def piu_vicina(v, tra=None):
        """Indice in candidati della persona a cui appartiene la zona v (x, y, w, h): centro più vicino, in
        proporzione al riquadro (tra: solo fra questi indici)."""
        cx, cy = v[0] + v[2] / 2, v[1] + v[3] / 2
        kk = list(range(len(rq))) if tra is None else list(tra)
        d = {k: abs(cx - (rq[k][0] + rq[k][2]) / 2) / max(1, rq[k][2] - rq[k][0])
             + abs(cy - (rq[k][1] + rq[k][3]) / 2) / max(1, rq[k][3] - rq[k][1]) for k in kk}
        return min(d, key=d.get) if d else None

    # ogni viso di Vision sulla foto intera va a una sola persona: fra quelle il cui riquadro allargato lo contiene,
    # la più vicina
    proprietari = [piu_vicina(v["box"], [k for k, q in enumerate(candidati)
                                         if R.dentro(v["box"], box_px(q["viso"], H, W, 1.6))]) for v in volti_locali]
    def gemelle(i, j):
        """Stessa persona descritta da due controlli (primo controllo e ricontrollo uniti): i riquadri si sovrappongono
        molto o il centro dell'uno cade nell'altro (4681051/42142)."""
        a_, b_ = rq[i], rq[j]
        ta, tb = (a_[0], a_[1], a_[2] - a_[0], a_[3] - a_[1]), (b_[0], b_[1], b_[2] - b_[0], b_[3] - b_[1])
        # Daniele, 2/1/2027 notte, punto 2: due persone viste dallo STESSO controllo sono sempre due persone
        if i != j and controllo_di(candidati[i]) == controllo_di(candidati[j]):
            return False
        return i == j or R._iou(ta, tb) > 0.3 or R.dentro(ta, b_) or R.dentro(tb, a_)

    prese = []            # (zona, persona): una zona data a una persona non vale per un'altra

    def sue(k, zz):
        out = []
        for z in zz:
            kz = piu_vicina(z)
            if kz is not None and gemelle(kz, k) and not any(R._iou(z, q) > 0.3 and not gemelle(kq, k)
                                                             for q, kq in prese):
                out.append(z)
        return out

    zone, usati, lasciate = [], set(), []
    for p in pp:
        if immagine_sacra(p):
            lasciate.append("immagine sacra (santino, libro, giornale o rivista)")
            if p.get("viso"):
                lasciati.append(riquadro(p))
            continue
        if sacro_in_dubbio(p):
            # Daniele, 2/1/2027 notte, punto 1c: forse un'immagine sacra, non si copre e la foto si guarda
            if p.get("viso") and riquadro(p)[2] >= R.LARGHEZZA_VISO and avvisi is not None:
                avvisi.append(f"forse un'immagine sacra, non coperta: da guardare (riquadro di {riquadro(p)[2]} px)")
            lasciate.append("forse un'immagine sacra (da guardare)")
            if p.get("viso"):
                lasciati.append(riquadro(p))
            continue
        if not da_coprire_come_foto(p) or not p.get("viso") or p.get("riflesso"):
            if p.get("tipo") in ("in_tv_o_schermo", "quadro_poster_o_statua") and p.get("sicuro") is not False:
                lasciate.append("in TV o schermo" if p["tipo"] == "in_tv_o_schermo" else "quadro, poster o statua")
            elif p.get("riflesso"):
                lasciate.append("riflesso senza viso riconoscibile")
            elif p.get("statuetta"):
                lasciate.append("statuetta")
            continue
        if viso_da_coprire(p) and del_perito(p):
            continue
        kp = next(k for k, q in enumerate(candidati) if q is p)
        miei = [j for j in range(len(volti_locali)) if proprietari[j] is not None and gemelle(proprietari[j], kp)]
        if not miei and riquadro(p)[2] < R.LARGHEZZA_VISO:
            # anche il riquadro di Haiku (sempre più largo del viso) è sotto la soglia: il viso non si riconosce, e non
            # serve cercarlo (4681811/42758 ritaglio 2: passanti lontani, 13 ricerche con Apple Vision da 4 s l'una)
            lascia(p, "viso troppo piccolo per riconoscere la persona")
            continue
        trovati = [] if miei else sue(kp, volti_nel_riquadro(a, box_px(p["viso"], H, W, 2.2)))
        if not miei and not trovati and p["tipo"] != "persona_vera" and riquadro(p)[2] >= VISO_SICURO:
            # foto appesa: con più cornice intorno Vision trova il viso che nel ritaglio stretto non vede (4678296/38900)
            trovati = sue(kp, volti_nel_riquadro(a, box_px(p["viso"], H, W, 3.5)))
        visti = [volti_locali[j]["box"] for j in miei] + trovati
        usati |= set(miei)
        grandi = [v for v in visti if R.viso_visibile(v)]
        if grandi:
            zone += [g for g in grandi if not any(R._iou(g, z) > 0.5 for z in zone)]
            prese.extend((g, kp) for g in grandi)
            fatto.append(_coperto(p))
            continue
        if visti:
            lascia(p, "viso troppo piccolo per riconoscere la persona")
            continue
        if not viso_da_coprire(p):
            lasciate.append("di spalle o viso già coperto" if p.get("di_spalle") else "di spalle o viso non visibile")
            continue
        if p["tipo"] != "persona_vera":
            # foto appesa (foto di famiglia, ritratto in cornice): solo il viso trovato da Vision; senza, non si copre
            if (p.get("viso_riconoscibile") or p.get("zoom") is True) and riquadro(p)[2] >= VISO_SICURO:
                fatto.append("viso NON verificato: viso della foto appesa non trovato da Apple Vision")
                if senza_vision is not None:
                    senza_vision.append(None)
            else:
                lascia_o_avvisa(p, "viso della foto appesa non trovato da Apple Vision")
            continue
        t = testa_da_sagoma(a, p["viso"], larga)
        if t is not None and not sue(kp, [t]):
            t = None                     # la testa della sagoma è quella della persona accanto
        if t is not None and del_perito(p, t):
            continue
        if t is None and (del_perito(p, testa(p["viso"], H, W)) or
                          (sagome_vicine_col_perito(a, p["viso"]) and del_perito(p, forza=True))):
            continue
        if t is not None:
            if not R.viso_visibile(t):
                lascia(p, "viso troppo piccolo per riconoscere la persona")
                continue
            zone.append(t)
            prese.append((t, kp))
            fatto.append("viso coperto (testa presa dalla sagoma della persona)")
            if senza_vision is not None:
                senza_vision.append(t)
        elif (p.get("sicuro") is False and p.get("dal_dopo")) or nessuna_sagoma_vicina(a, p["viso"]):
            # 2/1/2027: nessuna sagoma di persona vicino al riquadro (4681618/42774 ritaglio 1: tegole e scarpe)
            lascia_o_avvisa(p, "persona non confermata da un secondo controllo (nessuna sagoma di persona)")
        elif riquadro(p)[2] < VISO_SICURO:
            lascia_o_avvisa(p, "viso troppo piccolo per riconoscere la persona")
        else:
            fatto.append("viso NON verificato: sagoma della persona non trovata vicino al riquadro di Haiku")
            if senza_vision is not None:
                senza_vision.append(None)
    # visi trovati da Apple Vision che il controllo non ha segnalato (fuori da quadri, statue e TV sicuri)
    esc = escludi_volti(e, H, W)
    altri = [v["box"] for j, v in enumerate(volti_locali) if j not in usati and R.viso_visibile(v["box"])
             and not any(R.dentro(v["box"], r) for r in esc)]
    if altri:
        zone += altri
        fatto.append(f"viso trovato da Apple Vision e sfocato ({len(altri)})")
    if lasciate:
        fatto.append("persone non toccate: " + ", ".join(sorted(set(lasciate))))
    return sfoca_visi(a, zone, larga, sfocati)


def sfoca_visi(a, zone, larga, sfocati=None):
    """Sfocatura ovale sui visi (x, y, w, h), con un margine piccolo; le zone vanno in sfocati per il giudizio."""
    H, W = a.shape[:2]
    k = 1.25 if larga else 1.15
    b = a
    for z in zone:
        b = C.sfoca(b, C.ellisse((H, W), z, k), 0.03 if larga else 0.025, 0.35)
        if sfocati is not None:          # zone dei visi sfocati (x, y, w, h), per il giudizio sul DOPO
            x, y, w, h = z
            sfocati.append((x - (k - 1) * w / 2, y - (k * 1.15 - 1) * h / 2, w * k, h * k * 1.15))
    return b


# ---------------------------------------------------------------- targhe
def _rilevatore():
    global _lpd
    if _lpd is None:
        sys.path.insert(0, LPD)
        from lpd_yunet import LPD_YuNet
        _lpd = LPD_YuNet(f"{LPD}/lpd_yunet_2023mar.onnx", confThreshold=0.7)
    return _lpd


def trova_targa(a, b):
    """Targa nel riquadro (veicolo o targa di Haiku, ingrandito): poligono nella foto intera, o None."""
    H, W = a.shape[:2]
    x0, y0, x1, y1 = b
    crop = a[y0:y1, x0:x1]
    if crop.size == 0:
        return None
    k = max(1.0, 640 / max(crop.shape[:2]))
    big = cv.resize(crop, None, fx=k, fy=k, interpolation=cv.INTER_CUBIC) if k > 1 else crop
    cand = []
    for t, p in C.righe_ocr(big, True):
        s = re.sub(r"[\s\-·.]", "", t.upper())
        if C.TARGA_IT.search(s) or (C.TARGA.match(s) and len(t) <= 12):
            cand.append([(x / k + x0, y / k + y0) for x, y in p])
    if not cand:
        d = _rilevatore()
        h, w = big.shape[:2]
        d.setInputSize([w, h])
        for r in d.infer(cv.cvtColor(big, cv.COLOR_RGB2BGR)):
            if r[-1] < 0.75:
                continue
            q = np.array(r[:8]).reshape(4, 2)
            qw, qh = q[:, 0].max() - q[:, 0].min(), q[:, 1].max() - q[:, 1].min()
            if qw < 8 or qw > 0.9 * w or not (0.8 < qw / max(qh, 1) < 7):   # anche targhe di moto, quasi quadrate
                continue
            cand.append([(x / k + x0, y / k + y0) for x, y in q])
    return cand or None


def unione_targa(polys, haiku, locali, H, W):
    """Daniele, 31/12 sera (4666744 foto 6, giro 7): l'OCR legge solo un pezzo della targa (la metà destra) e si sfocava
    solo quello. Se il pezzo trovato è più corto di una targa (largo meno di 3,5 volte l'altezza) o di gran parte del
    riquadro di Haiku, si sfoca l'unione con il riquadro di Haiku e con le targhe di YOLO che lo toccano.
    Restituisce [x0, y0, x1, y1] (con un piccolo margine) o None se la targa trovata è intera."""
    xs = [x for p in polys for x, _ in p]
    ys = [y for p in polys for _, y in p]
    px0, py0, px1, py1 = min(xs), min(ys), max(xs), max(ys)
    pw, ph = px1 - px0, max(1.0, py1 - py0)
    hx0, hy0, hx1, hy1 = haiku
    if pw >= 3.5 * ph and pw >= 0.7 * (hx1 - hx0):
        return None
    vicino = hx0 < px1 + max(pw, ph) and hx1 > px0 - max(pw, ph) and hy0 < py1 + 2 * ph and hy1 > py0 - 2 * ph
    # riquadro di Haiku lontano dal pezzo (Haiku sul punto sbagliato del veicolo): si allarga solo con YOLO
    u = [min(px0, hx0), min(py0, hy0), max(px1, hx1), max(py1, hy1)] if vicino else [px0, py0, px1, py1]
    for x, y, w, h in locali or ():
        if x < u[2] + ph and x + w > u[0] - ph and y < u[3] + ph and y + h > u[1] - ph:
            u = [min(u[0], x), min(u[1], y), max(u[2], x + w), max(u[3], y + h)]
    mg = max(4, int(0.3 * ph))
    return (int(max(0, u[0] - mg)), int(max(0, u[1] - mg)), int(min(W, u[2] + mg)), int(min(H, u[3] + mg)))


VEICOLO_VICINO = 2 * R.LARGHEZZA_TARGA       # veicolo largo almeno così: la sua targa può superare la soglia
# riquadro di Haiku largo almeno così: una targa data leggibile e non trovata dai rilevatori va «da guardare»; sotto, i
# riquadri di Haiku (sempre più larghi della targa) indicano una targa che non si legge (2/1/2027, 42664 e 42665)
TARGA_SICURA = 2 * R.LARGHEZZA_TARGA
# lo stesso per i visi: il riquadro di Haiku prende testa e spalle (in 4681811/42752 un riquadro di 20-27 px per un viso
# di 8-10 px); da solo conta solo da qui in su
VISO_SICURO = 2 * R.LARGHEZZA_VISO


def scegli_targhe(a, cand):
    """Daniele, 2/1/2027 sera (punto 2b, 4681051/42142): la copertura è grande quanto la targa. Quando più riquadri dei
    rilevatori si toccano (YOLO dà la targa vera quasi quadrata e una striscia della griglia lì sopra), decide l'OCR
    sulla zona: restano i riquadri che contengono la scritta della targa, stretti attorno alla scritta con un margine
    da targa. Senza scritta letta restano tutti (meglio una copertura in più che una targa scoperta)."""
    H, W = a.shape[:2]
    gruppi = []
    for c in cand:
        g = [q for q in gruppi if any(R._iou(c[:4], x[:4]) > 0 for x in q)]
        nuovo = [c] + [x for q in g for x in q]
        gruppi = [q for q in gruppi if q not in g] + [nuovo]
    out = []
    for g in gruppi:
        if len(g) == 1:
            out += g
            continue
        x0 = min(c[0] for c in g); y0 = min(c[1] for c in g)
        x1 = max(c[0] + c[2] for c in g); y1 = max(c[1] + c[3] for c in g)
        mw, mh = 0.15 * (x1 - x0), 0.3 * (y1 - y0)
        polys = trova_targa(a, (int(max(0, x0 - mw)), int(max(0, y0 - mh)), int(min(W, x1 + mw)), int(min(H, y1 + mh))))
        if not polys:
            out += g
            continue
        xs = [x for q in polys for x, _ in q]; ys = [y for q in polys for _, y in q]
        px0, py0, px1, py1 = min(xs), min(ys), max(xs), max(ys)
        cx, cy = (px0 + px1) / 2, (py0 + py1) / 2
        dentro = [c for c in g if c[0] <= cx <= c[0] + c[2] and c[1] <= cy <= c[1] + c[3]]
        if not dentro:
            out += g
            continue
        # la scritta occupa quasi tutta la targa: un margine da bordo di targa (banda blu compresa)
        tw, th = px1 - px0, py1 - py0
        bx = (px0 - 0.10 * tw, py0 - 0.15 * th, px1 + 0.06 * tw, py1 + 0.15 * th)
        da = (dentro[0][4] if len(dentro[0]) > 4 else "rilevatori locali (OCR o YOLO)") + ", stretta sulla scritta"
        out.append((int(max(0, bx[0])), int(max(0, bx[1])), int(bx[2] - max(0, bx[0])), int(bx[3] - max(0, bx[1])), da))
    return out


def togli_targhe(a, e, larga, fatto, targhe_locali=(), sfocate=None, veicoli=(), avvisi=None):
    """Daniele, 1/1/2027 ore 22:23 («VEICOLI: SOLO LA TARGA LEGGIBILE»): si copre solo la targa, e solo se si legge per
    intero nella foto; il veicolo non si copre mai (niente parte bassa, veicolo intero, fascia del paraurti). Supera la
    regola del 30/12 (4656992/186) che copriva anche le targhe non leggibili.
      - targhe dei rilevatori locali: lette dall'OCR, o trovate da YOLO larghe almeno R.LARGHEZZA_TARGA (misurata);
      - ogni veicolo abbastanza vicino (Apple Vision o OWLv2) si ingrandisce e si cerca la targa (R.targhe_nel_veicolo);
      - targa che un controllo (Haiku) dà leggibile: si cerca nel suo riquadro; se i controlli non sono d'accordo si
        copre la sola targa; se si legge ma non si trova il punto esatto, la foto va «da guardare» (avvisi);
      - targa già coperta (striscia nera del perito, 4681666 foto 1): non si tocca.
    Restituisce la foto; le zone coperte vanno in sfocate (x, y, w, h)."""
    H, W = a.shape[:2]
    b = a
    cand = [(x, y, w, h, "rilevatori locali (OCR o YOLO)") for x, y, w, h in targhe_locali]
    for v in veicoli:
        if v["box"][2] >= VEICOLO_VICINO:
            for t in R.targhe_nel_veicolo(a, v["box"]):
                if not any(R._iou(t[:4], c[:4]) > 0.2 for c in cand):
                    cand.append(t)
    cand = scegli_targhe(a, cand)
    for t in e.get("targhe", []):
        if not t.get("targa_leggibile"):
            continue
        bt = box_px(t["dove_targa"], H, W, 2.2)
        vicine = [c for c in cand if bt[0] <= c[0] + c[2] / 2 <= bt[2] and bt[1] <= c[1] + c[3] / 2 <= bt[3]]
        if vicine:
            continue
        # Daniele, 2/1/2027 sera (punto 2a): una targa si copre solo se sta su un veicolo (il controllo ne dà il
        # riquadro, o Apple Vision o OWLv2 lo trovano lì); altrimenti non si copre e decide il giudizio (targa leggibile)
        btw = (bt[0], bt[1], bt[2] - bt[0], bt[3] - bt[1])
        if not t.get("dove_veicolo") and not any(R._iou(btw, v["box"][:4]) > 0 for v in veicoli):
            fatto.append("targa letta da un controllo ma non su un veicolo: non coperta")
            continue                     # la targa che Haiku legge l'hanno trovata anche i rilevatori: si copre sotto
        polys = trova_targa(a, bt)
        if polys:
            xs = [x for q in polys for x, _ in q]
            ys = [y for q in polys for _, y in q]
            box = (min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys))
            # l'OCR legge solo un pezzo della targa (4666744 foto 6, 31/12 sera): unione con il riquadro di Haiku
            u = unione_targa(polys, box_px(t["dove_targa"], H, W, 1.0), targhe_locali, H, W)
            if u is not None:
                box = (u[0], u[1], u[2] - u[0], u[3] - u[1])
            if R.gia_coperta(a, box):
                fatto.append("targa già coperta: non toccata")
                continue
            cand.append((*box, "targa letta da Haiku e trovata nel suo riquadro"))
        elif box_px(t["dove_targa"], H, W, 1.0)[2] - box_px(t["dove_targa"], H, W, 1.0)[0] < TARGA_SICURA:
            # Daniele, 2/1/2027 (4681646/42664, 42665 ritaglio 1): targa che un controllo dà leggibile ma che nessun
            # rilevatore trova, nemmeno ingrandendo il veicolo, e il cui riquadro è piccolo: non si legge davvero,
            # resta scoperta e la foto non va «da guardare»
            fatto.append("targa data leggibile da un controllo ma piccola e non trovata dai rilevatori: non toccata")
        elif avvisi is not None and not R.gia_coperta(a, (bt[0], bt[1], bt[2] - bt[0], bt[3] - bt[1]), 0.3):
            avvisi.append("targa leggibile per un controllo, ma il punto esatto non si trova")
            fatto.append("targa leggibile per Haiku ma non trovata: non coperta, foto da guardare")
    for x, y, w, h, da in cand:
        if R.gia_coperta(a, (x, y, w, h)):
            fatto.append("targa già coperta: non toccata")
            continue
        # Daniele, 2/1/2027 sera (punto 2b): grande quanto la targa, con un margine piccolo (42142: 237×226, 4 volte)
        p, q = (0.15, 0.35) if larga else (0.08, 0.25)
        if da.endswith("stretta sulla scritta"):      # il margine c'è già (scegli_targhe)
            p, q = (0.05, 0.1) if larga else (0.03, 0.05)
        z = (int(max(0, x - p * w)), int(max(0, y - q * h)), int(min(W, x + w + p * w)), int(min(H, y + h + q * h)))
        m = rett((H, W), z)
        if not m.any():
            continue
        if sfocate is not None:
            sfocate.append((z[0], z[1], z[2] - z[0], z[3] - z[1]))
        b = C.sfoca(b, m, 0.012 if not larga else 0.02)
        fatto.append(f"targa coperta ({da})")
    return b


# ---------------------------------------------------------------- cartelli di agenzia
# Daniele, 1/1/2027 (4681926/42710, giro 11): i cartelli di agenzie (vendesi, affittasi) si sfocano interi, logo, nome
# e telefono compresi, anche quello piccolo accanto alla porta. Haiku li mette in «cartelli»; se li mette ancora in
# «marchi» come «altro» con una descrizione da cartello, valgono lo stesso come cartelli (e il ritaglio ingrandito che
# li dà «insegna vera del posto» non li salva più).
CARTELLO = re.compile(r"cartell|agenzi|vendes|\bvende\b|affitt|immobiliar", re.I)


def marchio_cartello(m):
    return m.get("portale") == "altro" and bool(CARTELLO.search(m.get("descrizione") or ""))


def cartelli(e):
    """Cartelli di agenzia visti da un controllo: la voce «cartelli» più i marchi «altro» che descrivono un cartello."""
    if not e:
        return []
    return list(e.get("cartelli") or []) + [{"descrizione": m.get("descrizione", ""), "dove": m["dove"]}
                                            for m in e.get("marchi", []) if marchio_cartello(m)]


def togli_cartelli(a, e, larga, fatto, sfocati=None):
    """Sfoca tutto il cartello (riquadro di Haiku con un margine: il riquadro è solo indicativo), forte."""
    H, W = a.shape[:2]
    b = a
    for c in cartelli(e):
        x0, y0, x1, y1 = box_px(c["dove"], H, W, 1.0)
        mx = max(int((0.35 if larga else 0.2) * (x1 - x0)), int(0.012 * W))
        my = max(int((0.35 if larga else 0.2) * (y1 - y0)), int(0.012 * H))
        bx = (max(0, x0 - mx), max(0, y0 - my), min(W, x1 + mx), min(H, y1 + my))
        m = rett((H, W), bx)
        if not m.any():
            continue
        if sfocati is not None:
            sfocati.append((bx[0], bx[1], bx[2] - bx[0], bx[3] - bx[1]))
        b = C.sfoca(b, m, 0.02 if not larga else 0.03)
        fatto.append("cartello di agenzia sfocato intero")
    return b


# ---------------------------------------------------------------- veicoli, foto appese, targhette (oggetti.py)
# Daniele, 1/1/2027 sera («COPRIRE L'OGGETTO INTERO»): Haiku non elenca tutti i veicoli e tutte le foto appese, quindi
# si coprono quelli che vedono i rilevatori locali (Apple Vision o OWLv2, basta uno dei due).
def _allarga(bx, k, H, W):
    x, y, w, h = bx
    return (int(max(0, x - k * w)), int(max(0, y - k * h)), int(min(W, x + w * (1 + k))), int(min(H, y + h * (1 + k))))


def _persona_dentro(box, e, perito, H, W):
    """La foto appesa di OWLv2 è in realtà una persona vera vista dal controllo (OWLv2 la dà «foto di una persona»,
    4681618 foto 4): il viso di una persona vera o una testa già coperta dal perito sta nel riquadro o appena sopra."""
    x, y, w, h = box
    teste = [box_px(p["viso"], H, W, 1.0) for p in (e or {}).get("persone", []) or []
             if p.get("tipo") == "persona_vera" and p.get("viso")]
    teste += [(px, py, px + pw, py + ph) for px, py, pw, ph in perito or ()]
    return any(x <= (t[0] + t[2]) / 2 <= x + w and y - 0.3 * h <= (t[1] + t[3]) / 2 <= y + h for t in teste)


def togli_oggetti(a, ogg, larga, fatto, sfocati, e=None):
    """Daniele, 2/1/2027 ore 09:12: le foto appese, le cornici, le cassette e i citofoni non si coprono più. OWLv2 serve
    solo a trovare le foto appese: dentro ciascuna si ingrandisce e si cerca il viso con Apple Vision, come la targa nel
    veicolo; si copre solo il viso trovato, se abbastanza grande da riconoscere la persona (R.LARGHEZZA_VISO)."""
    H, W = a.shape[:2]
    if not ogg:
        return a
    gia = [tuple(z[:4]) for z in sfocati.get("visi", [])]
    sacre = [box_px(q["viso"], H, W, 1.5) for q in (e or {}).get("persone", []) or [] if (immagine_sacra(q) or sacro_in_dubbio(q)) and q.get("viso")]
    nuovi = []
    for p in ogg.get("appese", []):
        if _persona_dentro(p["box"], e, sfocati.get("perito"), H, W):
            continue
        x, y, w, h = p["box"]
        for v in volti_nel_riquadro(a, (int(x), int(y), int(x + w), int(y + h))):
            if not R.viso_visibile(v) or any(R.dentro(v, q) for q in sacre) or any(
                    R._iou(v, g) > 0.1 or R.dentro(v, (g[0], g[1], g[0] + g[2], g[1] + g[3])) for g in gia + nuovi):
                continue
            nuovi.append(v)
    if not nuovi:
        return a
    fatto.append(f"viso nella foto appesa trovato ingrandendo e sfocato ({len(nuovi)})")
    return sfoca_visi(a, nuovi, larga, sfocati["visi"])


NON_ZONE = ("senza_vision", "avvisi", "perito", "lasciati", "targhe_lasciate")


def scartati_scoperti(ogg, sfocati, zone_marchi=()):
    """Veicoli e foto appese che i rilevatori hanno scartato per dimensione o forma (punteggio sopra la soglia) e dove
    in questo tentativo non si è coperto niente: la foto va «da guardare» (Daniele, 1/1/2027 notte). Tolto il 2/1/2027
    ore 09:12: le foto appese non si coprono più, conta solo il viso."""
    return []
    zz = [tuple(z[:4]) for k, v in sfocati.items() if k not in NON_ZONE for z in v]
    zz += [(z[0], z[1], z[2] - z[0], z[3] - z[1]) for z in zone_marchi]
    out = []
    for s in (ogg or {}).get("scartati", []):
        x, y, w, h = s["box"]
        if not any(min(x + w, zx + zw) > max(x, zx) and min(y + h, zy + zh) > max(y, zy) for zx, zy, zw, zh in zz):
            out.append(f"{s['cosa']} scartato ({s['perche']}, {s['da']} {s['s']}) senza niente di coperto")
    return out


def copertura(shape, sfocati, zone_marchi=()):
    """Quota della foto coperta (sfocata o ripulita) in questo tentativo."""
    H, W = shape[:2]
    m = np.zeros((H, W), bool)
    for k, zz in sfocati.items():
        if k in NON_ZONE:
            continue
        for z in zz:
            x, y, w, h = (int(v) for v in z[:4])
            m[max(0, y):max(0, y + h), max(0, x):max(0, x + w)] = True
    for z in zone_marchi:
        m[max(0, int(z[1])):max(0, int(z[3])), max(0, int(z[0])):max(0, int(z[2]))] = True
    return round(float(m.mean()), 3)


def coperta(box, zone):
    """Il riquadro (millesimi) è coperto da una zona sfocata (millesimi)? Basta il centro dentro la zona o metà del
    riquadro sovrapposta (sul DOPO il riquadro di Haiku si sposta di qualche millesimo)."""
    if not box or not zone:
        return False
    if gia_sfocato(box, zone):
        return True
    ar = max(1, (box[2] - box[0]) * (box[3] - box[1]))
    for z in zone:
        w, h = min(box[2], z[2]) - max(box[0], z[0]), min(box[3], z[3]) - max(box[1], z[1])
        if w > 0 and h > 0 and w * h >= 0.5 * ar:
            return True
    return False


def togli_vietata(a, riquadri, larga, fatto, zone):
    """Scritta Fallco «È vietata la riproduzione in qualsiasi forma» trovata dall'OCR: LaMa sulla riga (4647431/7892)."""
    if not riquadri:
        return a
    H, W = a.shape[:2]
    m = np.zeros((H, W), bool)
    for x, y, w, h in riquadri:
        p = (0.6 if larga else 0.35) * h
        bx = (int(max(0, x - p)), int(max(0, y - p)), int(min(W, x + w + p)), int(min(H, y + h + p)))
        m |= rett((H, W), bx)
        zone.append(list(bx))
    fatto.append("scritta «È vietata la riproduzione» cancellata (LaMa)")
    return MA.lama(a, m)


# ---------------------------------------------------------------- nomi
# Daniele, 2/1/2027 ore 09:12, punto 5: i nomi su pareti, porte, citofoni e cassette non si coprono; un cognome leggibile
# su citofono, porta o cassetta manda la foto «da guardare». I soli nomi di battesimo (anche accorciati, «BECCA» per
# Rebecca, «COLO» per Nicolò, 4681646/42668) non contano. Il controllo scrive i nomi in «nomi» con un testo libero: si
# prendono le parole con l'iniziale maiuscola, tolte quelle comuni e i nomi di battesimo.
NOMI_BATTESIMO = set("""
adele adriana adriano agata agnese agostino alba alberto alda aldo alessandra alessandro alessia alessio alfredo alice
alma amalia ambra amedeo anastasia andrea angela angelo anita anna annalisa annamaria antonella antonietta antonio
arianna armando arturo assunta aurora barbara beatrice benedetta benedetto bianca bruna bruno camilla carla carlo
carmela carmelo carmen carolina caterina cecilia cesare chiara claudia claudio clara concetta corrado cristian
cristiana cristina cristiano daniela daniele dario davide debora denis diana diego domenico donatella donato edoardo
elena eleonora elia elio elisa elisabetta emanuela emanuele emilia emiliano emilio emma enrico enzo erica ernesto
ettore eugenio eva fabiana fabio fabrizio federica federico fernando filippo fiorella flavia flavio francesca
francesco franco gabriele gabriella gaetano gaia giacomo gianluca gianni gino giorgia giorgio giovanna giovanni
gisella giulia giuliana giuliano giulio giuseppe giuseppina graziella guido ida ilaria irene iris isabella italo
ivan ivana jacopo laura lea lello lelio leonardo letizia lia liliana lina linda lino lisa livia lorena lorenzo
loredana luana luca lucia luciana luciano lucio luigi luisa maddalena manuela manuel marcella marcello marco
margherita maria marianna mariano marina mario marisa marta martina massimo matilde matteo mattia maurizio mauro
michela michele milena mirella mirko monica nadia nicola nicole nicolo nicoletta nina noemi norma oliviero orlando
ornella pamela paola paolo pasquale patrizia patrizio pietro piero pino raffaele raffaella rebecca renata renato
riccardo rita roberta roberto rocco romano rosa rosalba rosanna rosaria rosario rossana sabrina salvatore samuele
sandra sandro sara serena sergio silvana silvia silvio simona simone sofia stefania stefano susanna tatiana teresa
tiziana tiziano tommaso ugo umberto valentina valentino valeria valerio vanessa vera veronica vincenzo viola
virginia vittoria vittorio walter zoe
""".split())
PAROLE_COMUNI = set("""
nome nomi cognome possibile possibili scritta scritte targa targhetta targhette cartello citofono cassetta campanello
porta portone adesivo adesivi cornice numero telefono cell firma firmato emesso arch geom ing dott avv sig studio mail
pec via piazza viale corso testo parete muro sulla sulle sul della delle degli lettere nominativo interno piano scala
non leggibile illeggibile vende vendesi affittasi agenzia immobiliare
""".split())
CONTESTO_NOMI = re.compile(r"citofon|campanell|pulsantier|interfon|port[ae]\b|portone|cassett|buca|targhett|adesiv", re.I)


def _battesimo(w):
    w = w.lower()
    return w in NOMI_BATTESIMO or (len(w) >= 4 and any(n.endswith(w) or n.startswith(w) for n in NOMI_BATTESIMO))


def cognomi(e):
    """Parole che sembrano cognomi nei nomi visti dal controllo su citofono, porta o cassetta (lista vuota = nessuno).
    Senza contesto nel testo (il controllo scrive solo la parola) vale la parola stessa, se non è un nome di battesimo."""
    out = []
    for v in (e or {}).get("nomi", []) or []:
        testo = v.get("testo") or ""
        if re.search(r"non\s+leggibil|illeggibil", testo, re.I):
            continue
        parole = [w for w in re.findall(r"[A-Za-zÀ-ÿ']{3,}", testo)]
        propri = [w for w in parole if w[0].isupper() and w.lower() not in PAROLE_COMUNI and not _battesimo(w)]
        contesto = CONTESTO_NOMI.search(testo) or len(parole) <= 3
        if propri and contesto:
            out += propri
    return out


def togli_nomi(a, e, larga, fatto):
    H, W = a.shape[:2]
    voci = e.get("nomi", [])
    if not voci:
        return a
    b = a
    righe = None
    for v in voci:
        parole = [p for p in re.findall(r"[A-Za-zÀ-ÿ']{3,}|\d{5,}", v["testo"]) if p.lower() not in {"nome", "possibili", "sulle", "avvocato", "targa", "studio", "firma"}]
        polys = []
        if parole:
            # OCR su un ingrandimento della zona attorno al riquadro di Haiku (il riquadro è solo indicativo)
            x0, y0, x1, y1 = box_px(v["dove"], H, W, 4.0 if larga else 3.0)
            if x1 - x0 < 0.25 * W:
                c = (x0 + x1) // 2; x0, x1 = max(0, c - int(0.125 * W)), min(W, c + int(0.125 * W))
            if y1 - y0 < 0.2 * H:
                c = (y0 + y1) // 2; y0, y1 = max(0, c - int(0.1 * H)), min(H, c + int(0.1 * H))
            crop = a[y0:y1, x0:x1]
            k = max(1.0, 1600 / max(crop.shape[:2]))
            big = cv.resize(crop, None, fx=k, fy=k, interpolation=cv.INTER_CUBIC) if k > 1 else crop
            for t, p in C.righe_ocr(big, False):
                if any(w.lower() in t.lower() for w in parole):
                    polys.append([(px / k + x0, py / k + y0) for px, py in p])
            if not polys:
                if righe is None:
                    righe = C.righe_ocr(a, True)
                for t, p in righe:
                    if any(w.lower() in t.lower() for w in parole):
                        polys.append(p)
        if polys:
            m = C.poli_mask((H, W), polys, max(3, int(0.004 * max(H, W))))
            b = C.sfoca(b, m, 0.012)
            fatto.append("nome sfocato")
        else:
            b = C.sfoca(b, rett((H, W), box_px(v["dove"], H, W, 1.4 if larga else 1.15)), 0.015)
            fatto.append("nome sfocato (riquadro)")
    return b


# ---------------------------------------------------------------- marchi
_NON_FILIGRANA = ("logo", "copyright", "vietata", "riproduzione", "avviso")
_SI_FILIGRANA = ("www", "sito", ".it", "filigrana", "fallcoaste", "semitrasparente", "sovrimpress")


# ---------------------------------------------------------------- logo Fallco (martelletto e fascia rossa)
_LOGO = None
# prova 31/12: logo vero 0,87-1,0 (4658261, 4662563, 4658476#1, 4647431 e le foto di prova30_fallco); foto senza logo
# fino a 0,64 (muro azzurro con un tetto rosso, 4639331/03), su 700 foto di altre prove
SOGLIA_LOGO = 0.78


def _modello_logo():
    """Modello del logo Fallco intero (martelletto blu, base blu, fascia rossa con «FALLCO ASTE»): colori e forma piena,
    ricavati dalla foto nitida 4658261/32206 e salvati in modelli/fallco_logo.png (canale alfa = forma)."""
    global _LOGO
    if _LOGO is None:
        m = np.array(Image.open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "modelli", "fallco_logo.png")).convert("RGBA"))
        T, F = m[..., :3], m[..., 3] > 0
        ys, xs = np.where(_rosso(T) & F)
        _LOGO = (T, F, (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
    return _LOGO


def _rosso(a):
    a = a.astype(np.int32)
    return (a[..., 0] > 120) & (a[..., 0] - a[..., 1] > 60) & (a[..., 0] - a[..., 2] > 50)


def _blu_logo(a):
    a = a.astype(np.int32)
    return (a[..., 2] - a[..., 0] > 80) & (a[..., 1] < 135) & (a[..., 0] < 70)


def trova_logo_fallco(a):
    """Logo Fallco in alto a sinistra: si cerca la fascia rossa per colore (larga 3-8 volte la sua altezza), si porta
    il modello intero alla stessa misura e si misura la somiglianza dei colori dentro la forma del logo.
    Restituisce {"punteggio","x","y","w","h"} oppure None."""
    H, W = a.shape[:2]
    T, F, (px0, py0, px1, py1) = _modello_logo()
    reg = a[:int(0.45 * H), :int(0.5 * W)]
    r = cv.morphologyEx(_rosso(reg).astype(np.uint8), cv.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    n, _, st, _ = cv.connectedComponentsWithStats(r, 8)
    best = None
    for i in range(1, n):
        x, y, w, h, _ = st[i]
        if w < 0.04 * W or h < 4 or not 2.8 < w / h < 8:
            continue
        s = w / (px1 - px0)
        tw, th = int(round(T.shape[1] * s)), int(round(T.shape[0] * s))
        t = cv.resize(T, (tw, th), interpolation=cv.INTER_AREA).astype(np.float32)
        f = cv.resize(F.astype(np.uint8), (tw, th), interpolation=cv.INTER_NEAREST) > 0
        v = t[f] - t[f].mean(0)
        X, Y = int(round(x - px0 * s)), int(round(y - py0 * s))
        for dx in range(-2, 3):
            for dy in range(-2, 3):
                X0, Y0 = X + dx, Y + dy
                if X0 < 0 or Y0 < 0 or X0 + tw > W or Y0 + th > H:
                    continue
                u = a[Y0:Y0 + th, X0:X0 + tw].astype(np.float32)[f]
                u = u - u.mean(0)
                sc = float((u * v).sum() / (np.linalg.norm(u) * np.linalg.norm(v) + 1e-6))
                if best is None or sc > best["punteggio"]:
                    best = {"punteggio": round(sc, 3), "x": X0, "y": Y0, "w": tw, "h": th}
    return best if best and best["punteggio"] >= SOGLIA_LOGO else None


def forma_logo(shape, c, dil=0):
    """Maschera della forma piena del logo nella posizione c, allargata di dil pixel."""
    _, F, _ = _modello_logo()
    return MA._incolla(shape, F, {"x": c["x"], "y": c["y"], "w": c["w"], "h": c["h"]}, dil)


def togli_logo_fallco(b, c, larga):
    """Daniele, 31/12 (4662563/23369, giro 5: restavano un blocco rosso e uno blu): LaMa su TUTTA la forma del logo,
    allargata, poi si spegne il colore rimasto. Restituisce (foto, riquadro [x0,y0,x1,y1])."""
    H, W = b.shape[:2]
    k = max(3, int(round(c["h"] * (0.10 if larga else 0.06))))
    m = forma_logo((H, W), c, k)
    # la forma del modello può essere un po' più stretta del logo vero (4662563/23369: le due punte della fascia rossa
    # restavano fuori e LaMa ridisegnava la fascia): si aggiungono i pixel rossi e blu del logo attaccati alla forma
    colore = (_rosso(b) | _blu_logo(b)).astype(np.uint8)
    n, lab = cv.connectedComponents(cv.dilate(colore, np.ones((3, 3), np.uint8)), connectivity=8)
    tocca = np.unique(lab[m & (lab > 0)])
    vicino = cv.dilate(m.astype(np.uint8), np.ones((2 * k + 1, 2 * k + 1), np.uint8)) > 0
    m |= np.isin(lab, tocca[tocca > 0]) & vicino
    m = cv.dilate(m.astype(np.uint8), cv.getStructuringElement(cv.MORPH_ELLIPSE, (5, 5))) > 0
    b = MA.lama(b, m)
    b = MA.lama(b, m & (_rosso(b) | _blu_logo(b)))      # seconda passata sui pixel ancora rossi o blu del logo
    b = spegni_colore(b, m)
    q = int(0.15 * c["h"])
    return b, [max(0, c["x"] - q), max(0, c["y"] - q), min(W, c["x"] + c["w"] + q), min(H, c["y"] + c["h"] + q)]


def logo_resta(b, c):
    """Dopo la pulizia: nella forma del logo restano pixel rossi della fascia o blu del martelletto? (vero = non pulito)"""
    if not c:
        return False
    H, W = b.shape[:2]
    _, F, (px0, py0, px1, py1) = _modello_logo()
    m = forma_logo((H, W), c)
    if not m.any():
        return False
    s = c["w"] / F.shape[1]
    fascia = m.copy()
    fascia[: int(c["y"] + py0 * s)] = False
    sopra = m & ~fascia
    rr = _rosso(b)[fascia].mean() if fascia.any() else 0
    bb = _blu_logo(b)[sopra].mean() if sopra.any() else 0
    return bool(rr > 0.12 or bb > 0.2)


def segni_fallco(e, locali=None, logo=None):
    """La foto ha un segno Fallco: il logo trovato col modello, la scritta «È vietata la riproduzione» trovata dall'OCR, o
    un marchio che Haiku attribuisce a Fallco o descrive come logo Fallco o avviso di riproduzione vietata."""
    if logo or (locali or {}).get("vietata"):
        return True
    for k in (e or {}).get("marchi", []):
        d = (k.get("descrizione") or "").lower() + " " + (k.get("zoom_nota") or "").lower()
        if (k.get("portale") or "").lower() == "fallco" or "fallco" in d or "vietata la riproduzione" in d:
            return True
    return False


def filigrana_fallco(k, fallco=False):
    """La scritta Fallco «www.fallcoaste.it» al centro della foto (non il logo in alto, non l'avviso in basso).
    fallco: la foto ha un altro segno Fallco (segni_fallco). Daniele, 31/12 (4658261/32206, giro 4: Haiku aveva letto
    «vianca…e.it» e indicato un altro sito): con un segno Fallco il modello della scritta si cerca sulla riga indicata
    qualunque portale dica Haiku, purché non sia il logo o l'avviso."""
    d = (k.get("descrizione") or "").lower()
    if any(p in d for p in _NON_FILIGRANA):
        return False
    if (k.get("portale") or "").lower() == "fallco" or fallco:
        return any(p in d for p in _SI_FILIGRANA) or fallco
    return False


def riga_fallco(bx, W):
    """La scritta «www.fallcoaste.it» è sempre centrata in orizzontale nella foto (14 foto su 14 dell'archivio
    Fallco, 30/12). Haiku spesso ne indica solo una parte (4658261/32206: «fallcoaste.it» senza «www.», e le «w»
    restavano): la riga intera è l'unione del riquadro e del suo specchio rispetto al centro, più un margine di
    mezza altezza della riga ai due lati."""
    x0, y0, x1, y1 = bx
    m = int(0.5 * (y1 - y0))
    return max(0, min(x0, W - x1) - m), y0, min(W, max(x1, W - x0) + m), y1


_WWW = None


def _modello_www():
    """Modello della scritta «www.fallcoaste.it»: Arial Bold (stessa forma della filigrana: somiglianza 0,44-0,54 sulle
    foto nitide 4662563/23369 e 4647431/7892), salvato come immagine in modelli/ per non dipendere dai caratteri del Mac."""
    global _WWW
    if _WWW is None:
        _WWW = np.array(Image.open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "modelli", "fallco_www.png")).convert("L")).astype(np.float32)
    return _WWW


def trova_www(a, bx):
    """Posizione della scritta Fallco nella riga bx (già allargata con riga_fallco): ricerca del modello su larghezze dal
    25 al 95% della foto, centro orizzontale tra 44% e 56% (la scritta è centrata). Restituisce (punteggio, x, y, t) con t
    il modello alla misura trovata, oppure None."""
    H, W = a.shape[:2]
    x0, y0, x1, y1 = bx
    h = y1 - y0
    # la scritta sta anche al centro in verticale: si cerca almeno tra il 30 e il 70% dell'altezza (4647431/7892, giro 1:
    # Haiku aveva indicato la riga sopra)
    Y0, Y1 = int(max(0, min(y0 - h, 0.3 * H))), int(min(H, max(y1 + h, 0.7 * H)))
    L = a[Y0:Y1].astype(np.float32).mean(2)
    L = L - cv.GaussianBlur(L, (0, 0), 3)
    T = _modello_www()
    best = None
    for wf in np.arange(0.25, 0.951, 0.01):
        s = wf * W / T.shape[1]
        t = cv.resize(T, None, fx=s, fy=s, interpolation=cv.INTER_AREA)
        if t.shape[0] < 8 or t.shape[0] >= L.shape[0] or t.shape[1] >= W:
            continue
        th = t - cv.GaussianBlur(t, (0, 0), 3)
        r = np.nan_to_num(cv.matchTemplate(L, th, cv.TM_CCOEFF_NORMED))
        # solo posizioni con il centro vicino al centro della foto
        cx = np.arange(r.shape[1]) + t.shape[1] / 2
        r[:, (cx < 0.44 * W) | (cx > 0.56 * W)] = -1
        _, mx, _, (x, y) = cv.minMaxLoc(r)
        if best is None or mx > best[0]:
            best = (float(mx), int(x), int(y + Y0), t)
    if not best:
        return None
    # punteggio alto: vale ovunque nella fascia; punteggio basso: solo se la riga trovata è quella indicata da Haiku
    yb0, yb1 = best[2], best[2] + best[3].shape[0]
    sovrapposta = min(yb1, y1) - max(yb0, y0) > 0.5 * min(yb1 - yb0, y1 - y0)
    return best if best[0] >= SOGLIA_WWW or (best[0] >= SOGLIA_WWW_RIGA and sovrapposta) else None


# prova 30/12 sulla prova da 45: con la scritta 0,28 (4658261/32206, chiara su facciata chiara) - 0,56; senza la scritta
# fino a 0,29 (4664139/8714) e 0,24 sul DOPO già pulito di 4658261. Sotto 0,35 vale solo sulla riga indicata da Haiku.
SOGLIA_WWW = 0.35
SOGLIA_WWW_RIGA = 0.2


def togli_www(b, bx, larga):
    """Scritta Fallco: LaMa sulla forma esatta delle lettere del modello, allargata di qualche pixel; due passate (la
    seconda cerca di nuovo la scritta dove è rimasta). Restituisce (foto, riquadro della scritta) o (b, None)."""
    H, W = b.shape[:2]
    p = trova_www(b, bx)
    if p is None:
        return b, None
    _, x, y, t = p
    m = np.zeros((H, W), bool)
    hh, ww = t.shape
    m[y:y + hh, x:x + ww] = t[: H - y, : W - x] > 60
    k = max(3, int(round(hh * (0.12 if larga else 0.09))))
    md = cv.dilate(m.astype(np.uint8), cv.getStructuringElement(cv.MORPH_ELLIPSE, (2 * k + 1, 2 * k + 1))) > 0
    b = MA.lama(b, md)
    b = spegni_colore(b, md)
    q = int(0.3 * hh)
    return b, [max(0, x - q), max(0, y - q), min(W, x + ww + q), min(H, y + hh + q)]


def togli_marchi(a, e, larga, fatto, zone=None, locali=None, info=None):
    """zone: lista a cui si aggiungono i riquadri [x0,y0,x1,y1] dove c'era un marchio (per il ricontrollo ingrandito).
    locali: rilevatori locali sull'originale (per la scritta «È vietata la riproduzione», segno Fallco).
    info: dizionario in cui si scrive la posizione del logo Fallco trovato col modello (info["logo_fallco"])."""
    H, W = a.shape[:2]
    zone = [] if zone is None else zone
    copie = MA.trova(a)
    b = a
    if copie:
        b, f = MA.pulisci(a, copie, larga)
        fatto += f
        for c in copie:
            zone.append([c["x"], c["y"], c["x"] + c["w"], c["y"] + c["h"]])
    coperti = np.zeros((H, W), bool)
    for c in copie:
        coperti[c["y"]:c["y"] + c["h"], c["x"]:c["x"] + c["w"]] = True
    # logo Fallco intero col suo modello (Daniele, 31/12)
    logo = trova_logo_fallco(a)
    if info is not None:
        info["logo_fallco"] = logo
    if logo:
        b, zl = togli_logo_fallco(b, logo, larga)
        zone.append(zl)
        coperti[zl[1]:zl[3], zl[0]:zl[2]] = True
        fatto.append("logo Fallco (martelletto e fascia rossa) cancellato col modello del logo (LaMa su tutta la forma)")
    fallco = segni_fallco(e, locali, logo)
    # marchi indicati da Haiku dove nessun modello ha trovato nulla: tratti nel riquadro (luce e colore), due passate
    riq, www = [], []
    for k in e.get("marchi", []):
        if k.get("zoom") is False:     # il ritaglio ingrandito dice: scritta vera del posto (insegna), non si tocca
            continue
        if marchio_cartello(k):        # cartello di agenzia: si sfoca intero (togli_cartelli)
            continue
        bx = box_px(k["dove"], H, W, 1.35 if larga else 1.25)
        if filigrana_fallco(k, fallco):
            # scritta Fallco già tolta col modello su questa riga (secondo tentativo: Haiku la ripete)
            if any(min(bx[3], z[3]) - max(bx[1], z[1]) > 0.5 * (bx[3] - bx[1]) for z in www):
                continue
            bx = riga_fallco(bx, W)
            b, zw = togli_www(b, bx, larga)
            if zw:
                www.append(zw)
                zone.append(list(map(int, zw)))
                # il riquadro di Haiku si ricontrolla anche lui se non sta nella riga trovata col modello
                bh = box_px(k["dove"], H, W, 1.0)
                if not (bh[0] >= zw[0] and bh[1] >= zw[1] and bh[2] <= zw[2] and bh[3] <= zw[3]):
                    zone.append(list(map(int, bh)))
                fatto.append("scritta «www.fallcoaste.it» cancellata col modello della scritta (LaMa sulle lettere)")
                continue
        R = rett((H, W), bx)
        # al primo tentativo una scritta dentro un marchio già trovato col modello si lascia al modello; ai tentativi
        # dopo si ripulisce anche lì (4653733/02: restava una «e» della filigrana IVG)
        if R.sum() == 0 or (not larga and (R & coperti).sum() > 0.4 * R.sum()):
            continue
        if R.mean() > 0.35:            # riquadro troppo grande per una scritta: lo decide il ricontrollo
            continue
        riq.append(bx)
    if riq:
        tutto = np.zeros((H, W), bool)
        for _ in range(2):
            m = np.zeros((H, W), bool)
            for bx in riq:
                m |= tratti_scritta(b, bx)
            if m.mean() < 1e-5:
                break
            md = C.dilata(m, 3 if larga else 2)
            b = MA.lama(b, md)
            tutto |= md
        b = spegni_colore(b, tutto)
        zone += [list(map(int, bx)) for bx in riq]
        fatto.append(f"scritta sovrimpressa senza modello: LaMa sui tratti nel riquadro di Haiku ({len(riq)})")
    return b, copie


def correggi(a, e, larga=False, locali=None, sfocati=None, linee=None, info=None):
    """locali: quello che i rilevatori locali trovano sull'originale (rilevatori.rileva); se manca si calcola qui.
    sfocati: dizionario {"visi": [], "targhe": []} in cui si registrano le zone sfocate (x, y, w, h) in pixel.
    linee: lista in cui si aggiungono le linee della casa interrotte dalla pulizia dei marchi (solo nota nel resoconto:
    dal 30/12 sera porte e finestre cambiate non fermano la foto, decisione di Daniele).
    info: dizionario in cui si scrive la posizione del logo Fallco trovato col modello."""
    sfocati = {"visi": [], "targhe": [], "cartelli": []} if sfocati is None else sfocati
    H, W = a.shape[:2]
    if locali is None:
        locali = R.rileva(a, escludi_volti(e, H, W))
    if "oggetti" not in locali:         # veicoli e foto appese: Apple Vision e OWLv2 (errore → OggettiErrore)
        locali = dict(locali, oggetti=O.rileva(a))
    fatto, zone = [], []
    b, copie = togli_marchi(a, e, larga, fatto, zone, locali, info)
    b = togli_vietata(b, locali["vietata"], larga, fatto, zone)
    sfocati.setdefault("cartelli", [])     # Daniele, 2/1/2027 ore 09:12: cartelli di agenzia e nomi non si coprono più
    if linee is not None:
        linee += R.strutture_perse(a, b, zone)
    b = togli_persone(b, e, larga, fatto, locali["volti"], sfocati["visi"], sfocati.setdefault("senza_vision", []),
                      sfocati.setdefault("perito", []), sfocati.setdefault("lasciati", []), sfocati.setdefault("avvisi", []))
    tl = targhe_yolo_valide(locali["targhe"] + [t for t in locali.get("targhe_rilevatore", []) if R.leggibile(t)],
                            locali, e, a.shape)
    b = togli_targhe(b, e, larga, fatto, tl, sfocati["targhe"], locali["oggetti"].get("veicoli", []),
                     sfocati.setdefault("avvisi", []))
    b = togli_oggetti(b, locali["oggetti"], larga, fatto, sfocati, e)
    return b, fatto, copie, zone


# ---------------------------------------------------------------- giudizio
ESCLUSI = {"immagine_google": "immagine Google: non si pubblica", "planimetria": "planimetria: solo Scheda Analisi",
           "mappa_o_catastale": "mappa o estratto catastale: non va in galleria", "vuota_o_illeggibile": "foto vuota o illeggibile"}


def problemi_passo(e, p):
    """problemi() con i dati di una riga del passo (tentativo di correzione)."""
    out = problemi(e, p.get("residui"), p.get("locali_dopo"), p.get("zone_visi"), p.get("zone_zoom"),
                   p.get("visi_zoom"), p.get("visi_non_verificati", 0), p.get("zone_targhe"), p.get("zone_cartelli"),
                   p.get("zone_veicoli"), p.get("zone_appese"), p.get("copertura"),
                   (p.get("visi_perito") or []) + (p.get("visi_lasciati") or []), p.get("forma"))
    if p.get("logo_fallco_resta"):
        out.append("il logo Fallco si riconosce ancora: restano la fascia rossa o il martelletto blu")
    out += p.get("scartati_scoperti") or []
    return out


def problemi(e, residui=None, locali=None, zone_visi=None, zone_zoom=None, visi_zoom=None, visi_non_verificati=0,
             zone_targhe=None, zone_cartelli=None, zone_veicoli=None, zone_appese=None, copertura=None, visi_perito=None,
             forma=None):
    """Che cosa impedisce di approvare la foto (lista vuota = pulita).
    locali: rilevatori locali sul DOPO (rilevatori.rileva); se trovano ancora qualcosa la foto non si approva.
    zone_visi: zone dei visi sfocati in quel tentativo, [x0,y0,x1,y1] in millesimi.
    zone_zoom: ritagli delle zone dei marchi da ricontrollare ingranditi (gruppi_zone); se uno non ha la risposta di
    Haiku la foto non si approva (Daniele, 30/12 sera).
    visi_zoom: teste sfocate senza Apple Vision (presa dalla sagoma), da ricontrollare ingrandite PRIMA/DOPO; la foto si
    approva solo se Haiku dice, sicuro, che il viso non si vede più (Daniele, 31/12). visi_non_verificati: visi senza
    Vision e senza sagoma che coincide col riquadro di Haiku: la foto non si approva in quel tentativo.
    zone_targhe, zone_cartelli: zone sfocate in quel tentativo (millesimi). Daniele, 1/1/2027: una targa che si vede si
    copre anche se non si legge (4681811/42753 ritaglio 1), un cartello di agenzia si copre intero (4681926/42710): se un
    controllo ne vede uno dove in questo tentativo non si è sfocato niente, la foto non si approva e il tentativo dopo
    lo copre.
    Daniele, 2/1/2027 ore 09:12 («SI COPRONO SOLO VISI E TARGHE»): restano a fermare la foto i visi sopra la soglia e le
    targhe leggibili non coperti, le coperture oltre un quarto, gli errori dei rilevatori, le immagini Google, le mappe e
    le pagine non ritagliate; in più un cognome leggibile su citofono, porta o cassetta (non si copre, si guarda). Tolti
    cartelli e nomi non coperti. visi_perito: teste coperte dal perito e persone lasciate apposta (viso troppo piccolo,
    persona non confermata), in millesimi. forma: (H, W) della foto, per le soglie in pixel."""
    if e is None:
        return ["ricontrollo Haiku non riuscito"]
    annota_persone(e)
    out = []
    # teste già coperte dal perito in questo tentativo (millesimi, allargate): il ricontrollo le rivede, non contano
    vp = [[z[0] - (z[2] - z[0]) / 2, z[1] - (z[3] - z[1]) / 2, z[2] + (z[2] - z[0]) / 2, z[3] + (z[3] - z[1]) / 2]
          for z in (visi_perito or [])]
    if e["tipo"] in ESCLUSI:
        out.append(ESCLUSI[e["tipo"]])
    elif e["tipo"] in ("pagina_con_piu_foto", "pagina_o_testo"):
        out.append("è ancora una pagina con testo o più foto")
    mm = [m for m in e.get("marchi", []) if m.get("zoom") is not False and not marchio_cartello(m)]
    if mm:
        out.append("marchio ancora visibile: " + ", ".join(sorted({m["portale"] for m in mm})))
    # persone (Daniele, 30/12): conta ogni viso che un controllo dà riconoscibile o su cui è in dubbio, con la stessa
    # regola della correzione; il ritaglio ingrandito non lo annulla
    def piccolo(p):
        # sotto R.LARGHEZZA_VISO anche il riquadro di Haiku (sempre più largo del viso): non conta mai. Tra la soglia e
        # VISO_SICURO conta solo se un controllo lo dà riconoscibile (Daniele, 2/1/2027, «VISI, UN BUCO DA CHIUDERE»)
        if not forma or not p.get("viso"):
            return False
        x0, _, x1, _ = box_px(p["viso"], forma[0], forma[1], 1.0)
        return x1 - x0 < R.LARGHEZZA_VISO or (x1 - x0 < VISO_SICURO and not riconoscibile(p))
    pp = [p for p in e.get("persone", []) if viso_ancora(p) and not gia_sfocato(p.get("viso"), vp) and not piccolo(p)]
    # Daniele, 30/12 (4640301/16421): viso già sfocato IN QUESTO TENTATIVO (il suo riquadro cade su una zona sfocata),
    # il ricontrollo è solo in dubbio e Apple Vision non trova più un viso sul DOPO → non è un problema. Un viso in
    # dubbio dove non si è sfocato niente resta un problema: il secondo tentativo lo sfoca (Daniele, 30/12 sera).
    if locali is not None and not locali.get("volti") and zone_visi:
        pp = [p for p in pp if p.get("viso_riconoscibile") or p.get("zoom") is True or not gia_sfocato(p.get("viso"), zone_visi)]
    if pp:
        out.append(f"viso ancora riconoscibile o dubbio ({len(pp)})")
    # Daniele, 31/12/2026: un ritratto fotografico in cornice (o in dubbio) visto dal ricontrollo dove in questo
    # tentativo non si è coperto niente ferma la foto: il tentativo dopo lo copre (4678296/38900, giro 9)
    zva = (zone_visi or []) + (zone_appese or [])
    rf = [p for p in e.get("persone", []) if foto_in_cornice(p) and not viso_ancora(p) and not piccolo(p)
          and (p.get("viso_riconoscibile") or p.get("zoom") is True or p.get("sicuro") is False)
          and not gia_sfocato(p.get("viso"), zva) and not gia_sfocato(p.get("viso"), vp)]
    if rf:
        out.append(f"ritratto fotografico in cornice non coperto ({len(rf)})")
    sd = [p for p in e.get("persone", []) if sacro_in_dubbio(p) and p.get("viso") and not (
        forma and box_px(p["viso"], forma[0], forma[1], 1.0)[2] - box_px(p["viso"], forma[0], forma[1], 1.0)[0]
        < R.LARGHEZZA_VISO)]
    if sd:
        out.append(f"forse un'immagine sacra: non coperta, da guardare ({len(sd)})")
    if visi_non_verificati:
        out.append(f"viso non trovato con certezza: sagoma della persona non trovata vicino al riquadro ({visi_non_verificati})")
    if visi_zoom and e["tipo"] == "foto":
        zv = e.get("zoom_visi", [])
        dubbi = [z for z in zv if not (z.get("si_vede") is False and z.get("sicuro") is True)]
        if dubbi:
            out.append("viso ancora visibile o in dubbio nel ritaglio ingrandito: " + "; ".join((z.get("cosa_vedi") or "verifica non riuscita") for z in dubbi)[:160])
        elif len(zv) < len(visi_zoom):
            out.append(f"visi non ricontrollati ingranditi ({len(visi_zoom) - len(zv)} su {len(visi_zoom)})")
    # Daniele, 1/1/2027 ore 22:23: conta solo la targa leggibile; tolti i blocchi «targa visibile non coperta, anche se
    # non si legge» (regola del 30/12, 4656992/186) e «veicolo senza niente di coperto». Una targa che il ricontrollo
    # legge ancora dove in questo tentativo si è coperto (sfocatura) è quasi sempre la targa già coperta: resta un
    # problema lo stesso, decide il tentativo dopo o Daniele
    def conta_targa(t):
        if not t.get("targa_leggibile"):
            return False
        if not forma or not t.get("dove_targa"):
            return True
        x0, _, x1, _ = box_px(t["dove_targa"], forma[0], forma[1], 1.0)
        return x1 - x0 >= TARGA_SICURA and not coperta(t["dove_targa"], zone_targhe)
    if any(conta_targa(t) for t in e.get("targhe", [])):
        out.append("targa ancora leggibile")
    if copertura is not None and copertura > 0.25:
        out.append(f"coperture oltre un quarto della foto ({copertura:.0%})")
    cg = cognomi(e)
    if cg:
        out.append("cognome leggibile su citofono, porta o cassetta (non si copre): " + ", ".join(cg)[:80])
    zm = [z for z in e.get("zoom_marchi", []) if z.get("resta") is not False]
    if zm:
        out.append("traccia del marchio nella zona ingrandita: " + "; ".join((z.get("cosa_resta") or "verifica non riuscita") for z in zm)[:160])
    if zone_zoom and e["tipo"] == "foto":
        fatte = sum(1 for z in e.get("zoom_marchi", []) if z.get("resta") is not None)
        if fatte < len(zone_zoom):
            out.append(f"zone del marchio non ricontrollate ingrandite ({len(zone_zoom) - fatte} su {len(zone_zoom)})")
    out += R.problemi_locali(locali)
    if residui:
        out.append("il modello del marchio si ritrova ancora: " + ", ".join(sorted({MA._nome(c["modello"]) for c in residui})))
    return out


def gruppi_zone(zone, H, W):
    """Ritagli da ricontrollare ingranditi per le zone dei marchi [x0,y0,x1,y1] in pixel. Prima si controllavano solo le
    4 zone più grandi (4664382/6898 ne ha 10, Daniele 30/12 sera): ora tutte, ma le zone vicine si uniscono in un solo
    ritaglio, purché il ritaglio unito non sia molto più grande dei due separati, per non alzare troppo la spesa.
    Restituisce [X0,Y0,X1,Y1] in pixel; ogni zona sta dentro almeno un ritaglio."""
    rr = [list(_ritaglio_wh(H, W, z, 1.3, 0.06)) for z in zone]
    pad = 0.02 * max(H, W)
    area = lambda r: (r[2] - r[0]) * (r[3] - r[1])
    unito = True
    while unito:
        unito = False
        for i in range(len(rr)):
            for j in range(i + 1, len(rr)):
                a, b = rr[i], rr[j]
                vicini = a[0] - pad <= b[2] and b[0] - pad <= a[2] and a[1] - pad <= b[3] and b[1] - pad <= a[3]
                u = [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])]
                if vicini and area(u) <= 1.3 * (area(a) + area(b)):
                    rr[i] = u
                    del rr[j]
                    unito = True
                    break
            if unito:
                break
    return rr


def veicolo_coperto(v, zone):
    """Una zona coperta (millesimi) tocca la metà bassa del veicolo (millesimi)?"""
    if not v or len(v) < 4 or v[2] <= v[0]:
        return True
    x0, y0, x1, y1 = v[0], (v[1] + v[3]) / 2, v[2], v[3]
    return any(min(x1, z[2]) > max(x0, z[0]) and min(y1, z[3]) > max(y0, z[1]) for z in zone)


def gia_sfocato(viso, zone):
    """Il centro del riquadro del viso (millesimi) cade dentro una zona sfocata (millesimi)?"""
    if not viso or not zone:
        return False
    cx, cy = (viso[0] + viso[2]) / 2, (viso[1] + viso[3]) / 2
    return any(z[0] <= cx <= z[2] and z[1] <= cy <= z[3] for z in zone)


def millesimi(zone, H, W):
    return [[round(1000 * x / W), round(1000 * y / H), round(1000 * (x + w) / W), round(1000 * (y + h) / H)] for x, y, w, h in zone]


def da_correggere(e):
    return bool(problemi(e)) and e["tipo"] == "foto" or bool(e.get("marchi") or e.get("persone") or e.get("targhe") or e.get("nomi") or e.get("cartelli"))


# ---------------------------------------------------------------- fasi
def prepara(cart):
    """Impronte, foto uguali, pagine da ritagliare, immagini da escludere."""
    lista = json.load(open(f"{cart}/lista.json"))
    E = {d["id"]: d for d in leggi_jsonl(f"{cart}/controllo_prima.jsonl")}
    os.makedirs(f"{cart}/prima", exist_ok=True)
    os.makedirs(f"{cart}/ritagli", exist_ok=True)
    impronte = {}
    out, ritagli = [], []
    # rotazione indicata da Haiku nel controllo degli appartamenti (campo «rotazione_necessaria»)
    ROT = {}
    hz = f"{BASE}/appartamenti/haiku_appartamenti.jsonl"
    for d in leggi_jsonl(hz):
        if d.get("esito"):
            ROT[d["id"]] = d["esito"].get("rotazione_necessaria", "0")
    for x in lista:
        try:
            a = C.carica(x["path"])
        except Exception:                   # file vuoto o illeggibile: segnaposto grigio, Haiku l'ha già dato per «vuota»
            a = np.full((64, 64, 3), 128, np.uint8)
        Image.fromarray(a).save(f"{cart}/prima/{nome_f(x['id'])}.jpg", quality=92)
        h = impronta(a)
        uguale = next((i for i, hh in impronte.items() if distanza(h, hh) <= 6), None)
        impronte.setdefault(x["id"], h)
        e = (E.get(x["id"]) or {}).get("esito")
        r = {"id": x["id"], "impronta": h, "uguale_a": uguale, "tipo": e["tipo"] if e else None}
        if e and e["tipo"] in ("pagina_con_piu_foto", "pagina_o_testo") and not uguale:
            rot = ROT.get(x["id"], "0")
            if rot != "0":                  # pagina girata: si raddrizza prima di ritagliare
                a = np.ascontiguousarray(np.rot90(a, {"90_orario": -1, "180": 2, "90_antiorario": 1}[rot]))
                r["raddrizzata"] = rot
            bb = ritaglia_pagina(a)
            r["ritagli"] = []
            for k, (x0, y0, x1, y1) in enumerate(bb, 1):
                rid = f"{x['id']}#{k}"
                p = f"{cart}/ritagli/{nome_f(rid)}.jpg"
                Image.fromarray(a[y0:y1, x0:x1]).save(p, quality=95)
                ritagli.append({"id": rid, "path": p, "padre": x["id"]})
                r["ritagli"].append({"id": rid, "box": [x0, y0, x1, y1]})
        out.append(r)
    with open(f"{cart}/passo0.jsonl", "w") as fo:
        for r in out:
            fo.write(json.dumps(r) + "\n")
    json.dump(ritagli, open(f"{cart}/lista_ritagli.json", "w"), indent=0)
    # verso: si controlla su TUTTE le foto (Daniele, 29/12: 4670010/08 era girata di lato ed è passata), non solo sui
    # ritagli delle pagine. Una foto girata diventa un ritaglio unico raddrizzato e rifà il controllo da capo (raddrizza).
    intere = [{"id": r["id"], "path": f"{cart}/prima/{nome_f(r['id'])}.jpg", "intera": True} for r in out
              if r["tipo"] == "foto" and not r["uguale_a"]]
    json.dump(ritagli + intere, open(f"{cart}/lista_verso.json", "w"), indent=0)
    print(len(out), "foto,", sum(1 for r in out if r["uguale_a"]), "uguali a una precedente,", len(ritagli), "ritagli")


def _voci(cart):
    """Foto da correggere: le foto intere (non pagine, non escluse, non doppioni) più i ritagli delle pagine."""
    P0 = leggi_jsonl(f"{cart}/passo0.jsonl")
    E = {d["id"]: d.get("esito") for d in leggi_jsonl(f"{cart}/controllo_prima.jsonl") + leggi_jsonl(f"{cart}/controllo_ritagli.jsonl")}
    voci = []
    for r in P0:
        if r["uguale_a"] or r["tipo"] in ESCLUSI:
            continue
        if r.get("ritagli") is not None:
            for k in r["ritagli"]:
                voci.append((k["id"], f"{cart}/ritagli/{nome_f(k['id'])}.jpg", E.get(k["id"])))
            continue
        voci.append((r["id"], f"{cart}/prima/{nome_f(r['id'])}.jpg", E.get(r["id"])))
    return voci


def rileva_una_volta(a, esc, cache, chiave):
    """R.rileva sull'originale una volta sola per foto (i tentativi 2 e 3 riusano il risultato se pixel e riquadri
    esclusi sono gli stessi): stesso risultato, meno tempo (Daniele, 1/1/2027 notte, 42.000 foto da fare)."""
    import hashlib
    os.makedirs(cache, exist_ok=True)
    imp = hashlib.sha1(np.ascontiguousarray(a).tobytes() + json.dumps(esc, default=str).encode()).hexdigest()
    f = os.path.join(cache, nome_f(chiave) + ".json")
    if os.path.exists(f):
        d = json.load(open(f))
        if d.get("impronta") == imp:
            return d["locali"]
    loc = R.rileva(a, esc)
    json.dump({"impronta": imp, "locali": loc}, open(f, "w"), default=float)
    return json.loads(json.dumps(loc, default=float))


def targhe_yolo_valide(tt, locali, e, forma):
    """Targhe dei rilevatori (YOLO e OCR): valgono solo su un veicolo, cioè vicino a un veicolo trovato (Apple Vision
    o OWLv2) o a una targa o un veicolo visti da un controllo. Prima (2/1/2027, 4679012/42702) la regola valeva solo
    per le quasi quadrate; Daniele, 2/1/2027 sera (punto 2a): vale per tutte (4664747/27702, pila di riviste).
    Fra due riquadri che si toccano decide l'OCR in togli_targhe (scegli_targhe)."""
    vv = [v["box"] for v in (locali.get("oggetti") or {}).get("veicoli", [])] + [
        (x0, y0, x1 - x0, y1 - y0) for q in (e or {}).get("targhe", []) if q.get("dove_veicolo") or q.get("dove_targa")
        for x0, y0, x1, y1 in [box_px(q.get("dove_veicolo") or q["dove_targa"], forma[0], forma[1], 1.3)]]

    def vicina(t):
        # il centro della targa cade sul veicolo (appena allargato): toccarne il bordo non basta (4647914/9453:
        # etichetta della cassetta delle lettere accanto all'auto coperta come targa)
        cx, cy = t[0] + t[2] / 2, t[1] + t[3] / 2
        return any(v[0] - 0.1 * v[2] <= cx <= v[0] + 1.1 * v[2] and v[1] - 0.1 * v[3] <= cy <= v[1] + 1.1 * v[3]
                   for v in vv)
    return [t for t in tt if vicina(t)]


def filtra_dopo(loc, loc_dopo, zone_targhe, e=None, forma=None):
    """Targhe di YOLO sul DOPO: il DOPO è l'originale più le nostre correzioni, quindi una targa nuova conta solo se
    tocca una zona che abbiamo coperto (targa coperta a metà) o se c'era già nell'originale. Le altre sono rumore del
    rilevatore (2/1/2027, 4681811/42759 ritaglio 1: un foglio giallo sullo scooter visto solo sul DOPO, a 0,6)."""
    if not loc_dopo:
        return loc_dopo
    if forma is not None:
        valide = targhe_yolo_valide(loc_dopo.get("targhe_rilevatore", []), loc, e, forma)
        loc_dopo = dict(loc_dopo, targhe_rilevatore=valide)
    if loc_dopo.get("targhe_rilevatore") == loc.get("targhe_rilevatore") and loc_dopo.get("volti") == loc.get("volti"):
        return loc_dopo
    prima = [t[:4] for t in loc.get("targhe_rilevatore", [])]
    vicine = [(x - w, y - h, 3 * w, 3 * h) for x, y, w, h in zone_targhe]
    tenere = [t for t in loc_dopo.get("targhe_rilevatore", [])
              if any(R._iou(t[:4], q) > 0.3 for q in prima) or any(R._iou(t[:4], z) > 0 for z in vicine)]
    return dict(loc_dopo, targhe_rilevatore=tenere)


def correggi_fase(cart, n, solo=None):
    """solo: id separati da virgola da rifare; le altre righe del passo restano come sono."""
    n = int(n)
    os.makedirs(f"{cart}/dopo{n}", exist_ok=True)
    voci = _voci(cart)
    vecchie = []
    if solo:
        solo = set(solo.split(","))
        voci = [v for v in voci if v[0] in solo]
        vecchie = [d for d in leggi_jsonl(f"{cart}/passo{n}.jsonl") if d["id"] not in solo]
        vl = [d for d in (json.load(open(f"{cart}/lista_dopo{n}.json")) if os.path.exists(f"{cart}/lista_dopo{n}.json") else []) if d["id"] not in solo]
    prec = {d["id"]: d for d in leggi_jsonl(f"{cart}/passo{n - 1}.jsonl")} if n > 1 else {}
    ric = {d["id"]: d.get("esito") for d in leggi_jsonl(f"{cart}/ricontrollo{n - 1}.jsonl")} if n > 1 else {}
    # tutti i ricontrolli precedenti (al terzo tentativo anche quello del primo DOPO)
    ric_tutti = [{d["id"]: d.get("esito") for d in leggi_jsonl(f"{cart}/ricontrollo{k}.jsonl")} for k in range(1, n)]
    lista_dopo = vl if solo else []
    with open(f"{cart}/passo{n}.jsonl", "w") as fo:
        for d in vecchie:
            fo.write(json.dumps(d, ensure_ascii=False) + "\n")
        for i, path, e in voci:
            t = time.time()
            if e is None:
                fo.write(json.dumps({"id": i, "stato": "da_guardare", "fatto": [], "problemi": ["controllo Haiku non riuscito"]}) + "\n")
                continue
            if n == 1:
                a = C.carica(path)
                base_e = e
            else:
                p = prec.get(i)
                # anche le «intatte»: al primo giro Haiku non aveva visto nulla, ma nel ricontrollo sì
                if not p or p.get("stato") not in ("corretta", "intatta"):
                    continue
                er = ric.get(i)
                res = p.get("residui", [])
                if not problemi_passo(er, p):
                    continue                                   # già approvata al primo giro
                # secondo tentativo: si riparte dall'originale, con quello che Haiku vede ancora nel DOPO e quello
                # che aveva visto nel PRIMA, e maschere più larghe
                a = C.carica(path)
                base_e = dict(e)
                for kr, rr in enumerate(ric_tutti, 1):
                    x = rr.get(i)
                    if x:
                        annota_persone(x)      # riflessi e statuette secondo la nota di quel ricontrollo
                        for k in ("marchi", "persone", "targhe", "nomi", "cartelli"):
                            nuovi = x.get(k) or []
                            if k == "persone":       # viste sul DOPO: «non riconoscibile» è di solito già sfocato
                                nuovi = [dict(q, dal_dopo=True, _controllo=f"r{kr}") for q in nuovi]
                            base_e[k] = (base_e.get(k) or []) + nuovi
            try:
                esc = escludi_volti(base_e, *a.shape[:2])
                loc = rileva_una_volta(a, esc, f"{cart}/locali", i)
                loc["oggetti"] = O.rileva(a, cache=f"{cart}/oggetti", chiave=i)
                # Daniele, 31/12 sera: una targa che YOLO trovava ancora sul DOPO del tentativo prima (sfocata solo
                # in parte) al tentativo dopo si sfoca intera, anche se sull'originale YOLO non la vede
                if n > 1:
                    gia = [list(t) for t in loc.get("targhe_rilevatore", [])]
                    for tr in ((prec.get(i) or {}).get("locali_dopo") or {}).get("targhe_rilevatore", []):
                        # solo targhe d'auto (larghe almeno il doppio dell'altezza): una forma quasi quadrata vista
                        # sul DOPO era un foglio giallo sullo scooter (4681811/42759 ritaglio 1, giro 12-bis)
                        if list(tr) not in gia and tr[2] >= 2 * tr[3]:   # non «t»: è il cronometro (giro 8)
                            gia.append(list(tr))
                    loc = dict(loc, targhe_rilevatore=gia)
                sf = {"visi": [], "targhe": [], "cartelli": []}
                linee = []
                info = {}
                b, fatto, copie, zone = correggi(a, base_e, larga=(n > 1), locali=loc, sfocati=sf, linee=linee, info=info)
                # rilevatori locali anche sul DOPO (se non è cambiato nulla, vale quello dell'originale); una targa
                # trovata dove si è già sfocato non conta (il rilevatore vede ancora la forma della targa)
                loc_dopo = R.rileva(b, esc, gia_sfocate=sf["targhe"]) if not np.array_equal(a, b) else loc
                loc_dopo = filtra_dopo(loc, loc_dopo, sf["targhe"], base_e, a.shape[:2])
            except C.VisionErrore as err:
                fo.write(json.dumps({"id": i, "stato": "da_guardare", "fatto": [], "problemi": [f"Apple Vision: {err}"]}) + "\n")
                continue
            except O.OggettiErrore as err:
                fo.write(json.dumps({"id": i, "stato": "da_guardare", "fatto": [], "problemi": [f"rilevatori di veicoli e foto appese: {err}"]}) + "\n")
                continue
            res = MA.trova(b) if copie or base_e.get("marchi") else []
            dp = f"{cart}/dopo{n}/{nome_f(i)}.jpg"
            Image.fromarray(b).save(dp, quality=92)
            lista_dopo.append({"id": i, "path": dp})
            # «persone non toccate» non è una correzione: la foto resta intatta
            corr = [f for f in fatto if not f.startswith("persone non toccate")]
            r = {"id": i, "stato": "corretta" if corr else "intatta", "fatto": fatto, "s": round(time.time() - t, 1), "zone_marchi": zone,
                 "copie_marchi": [{k: c[k] for k in ("modello", "punteggio")} for c in copie],
                 "residui": [{k: c[k] for k in ("modello", "punteggio", "x", "y", "w", "h", "scala")} for c in res],
                 "locali_prima": R.conta({k: v for k, v in loc.items() if k != "oggetti"}), "locali_dopo": loc_dopo,
                 "oggetti": {k: len(loc["oggetti"].get(k, [])) for k in ("veicoli", "appese", "targhette")},
                 "s_oggetti": loc["oggetti"].get("s"),
                 "zone_veicoli": millesimi(sf.get("veicoli", []), *a.shape[:2]),
                 "zone_appese": millesimi(sf.get("appese", []), *a.shape[:2]),
                 "copertura": copertura(a.shape, sf, zone),
                 "scartati_scoperti": scartati_scoperti(loc["oggetti"], sf, zone) + sf.get("avvisi", []),
                 "visi_perito": millesimi(sf.get("perito", []), *a.shape[:2]),
                 "visi_lasciati": millesimi(sf.get("lasciati", []), *a.shape[:2]), "forma": list(a.shape[:2]),
                 "zone_visi": millesimi(sf["visi"], *a.shape[:2]), "zone_targhe": millesimi(sf["targhe"], *a.shape[:2]),
                 "zone_cartelli": millesimi(sf["cartelli"], *a.shape[:2]),
                 "zone_zoom": gruppi_zone(zone, *a.shape[:2]) if corr and zone else [],
                 "visi_zoom": [[int(x), int(y), int(x + w), int(y + h)] for x, y, w, h in (t for t in sf["senza_vision"] if t)],
                 "visi_non_verificati": sum(1 for t in sf["senza_vision"] if t is None),
                 "logo_fallco": info.get("logo_fallco"), "logo_fallco_resta": logo_resta(b, info.get("logo_fallco")),
                 "nota_linee_casa": linee}
            fo.write(json.dumps(r, ensure_ascii=False) + "\n")
            fo.flush()
            print(i, r["stato"], "; ".join(fatto)[:160], r["s"], "residui", len(res), flush=True)
    json.dump(lista_dopo, open(f"{cart}/lista_dopo{n}.json", "w"), indent=0)


# ---------------------------------------------------------------- stessa foto pulita dagli allegati PVP
def allegati_dir(asta):
    g = glob.glob(os.path.expanduser(f"~/Library/CloudStorage/GoogleDrive-*/Il mio Drive/AsteOnline Italia/allegati/*/{asta}"))
    return g[0] if g else None


def immagini_allegati(d, cache):
    """Immagini dentro i PDF degli allegati (perizia, foto) e le foto sciolte, rimpicciolite per il confronto."""
    if d in cache:
        return cache[d]
    out = []
    import pypdfium2 as pdfium
    for f in sorted(glob.glob(f"{d}/*")):
        low = f.lower()
        try:
            if low.endswith(".pdf"):
                pdf = pdfium.PdfDocument(f)
                for pi in range(min(len(pdf), 80)):
                    pg = pdf[pi]
                    for ob in pg.get_objects(filter=[pdfium.raw.FPDF_PAGEOBJ_IMAGE]):
                        try:
                            im = ob.get_bitmap(render=False).to_pil().convert("RGB")
                        except Exception:
                            continue
                        if min(im.size) < 200:
                            continue
                        out.append((f"{os.path.basename(f)} p.{pi + 1}", im))
        except Exception:
            continue
    cache[d] = out
    return out


def stessa_foto(a, candidati):
    """Il candidato che mostra la stessa scena (punti ORB con omografia coerente): (nome, immagine, inlier) o None."""
    orb = cv.ORB_create(1500)
    g1 = cv.cvtColor(cv.resize(a, None, fx=800 / max(a.shape[:2]), fy=800 / max(a.shape[:2])), cv.COLOR_RGB2GRAY)
    k1, d1 = orb.detectAndCompute(g1, None)
    if d1 is None:
        return None
    bf = cv.BFMatcher(cv.NORM_HAMMING, crossCheck=True)
    best = None
    for nome, im in candidati:
        b = np.array(im)
        g2 = cv.cvtColor(cv.resize(b, None, fx=800 / max(b.shape[:2]), fy=800 / max(b.shape[:2])), cv.COLOR_RGB2GRAY)
        k2, d2 = orb.detectAndCompute(g2, None)
        if d2 is None or len(k2) < 30:
            continue
        mt = bf.match(d1, d2)
        if len(mt) < 25:
            continue
        p1 = np.float32([k1[m.queryIdx].pt for m in mt])
        p2 = np.float32([k2[m.trainIdx].pt for m in mt])
        Hm, inl = cv.findHomography(p1, p2, cv.RANSAC, 6.0)
        if Hm is None:
            continue
        ni = int(inl.sum())
        if ni >= 60 and (best is None or ni > best[2]):
            # nel PDF la foto può essere girata: si riporta al verso dell'originale (multipli di 90°)
            ang = np.degrees(np.arctan2(Hm[1, 0], Hm[0, 0]))
            k = int(round(ang / 90.0)) % 4
            if k:
                b = np.ascontiguousarray(np.rot90(b, k))
            # deve essere la foto intera, non una striscia (prova del 29/12, 4674514/03: 1240×211 per una foto 4:3)
            ra, rb = a.shape[1] / a.shape[0], b.shape[1] / b.shape[0]
            if max(ra, rb) / min(ra, rb) > 1.3 or min(b.shape[:2]) < 200:
                continue
            best = (nome, b, ni)
    return best


def perizia(cart):
    """Per le foto ancora da guardare: cerca la stessa foto pulita negli allegati PVP. Scrive perizia.json e
    lista_perizia.json (le candidate da ricontrollare con Haiku)."""
    lista = {x["id"]: x for x in json.load(open(f"{cart}/lista.json"))}
    P1 = {d["id"]: d for d in leggi_jsonl(f"{cart}/passo1.jsonl")}
    P2 = {d["id"]: d for d in leggi_jsonl(f"{cart}/passo2.jsonl")}
    R1 = {d["id"]: d.get("esito") for d in leggi_jsonl(f"{cart}/ricontrollo1.jsonl")}
    R2 = {d["id"]: d.get("esito") for d in leggi_jsonl(f"{cart}/ricontrollo2.jsonl")}
    P3 = {d["id"]: d for d in leggi_jsonl(f"{cart}/passo3.jsonl")}
    R3 = {d["id"]: d.get("esito") for d in leggi_jsonl(f"{cart}/ricontrollo3.jsonl")}
    os.makedirs(f"{cart}/perizia", exist_ok=True)
    cache, out, lp = {}, {}, []
    for i, p in P1.items():
        ok1 = p.get("stato") == "corretta" and not problemi_passo(R1.get(i), p)
        p2 = P2.get(i)
        ok2 = p2 is not None and not problemi_passo(R2.get(i), p2)
        p3 = P3.get(i)
        ok3 = p3 is not None and not problemi_passo(R3.get(i), p3)
        if ok1 or ok2 or ok3 or (p.get("stato") == "intatta" and not problemi_passo(R1.get(i), p)):
            continue
        padre = i.split("#")[0]
        asta = padre.split("/")[0]
        d = allegati_dir(asta)
        if not d:
            out[i] = {"trovata": False, "motivo": "allegati PVP non in archivio"}
            continue
        a = C.carica(f"{cart}/prima/{nome_f(padre)}.jpg") if "#" not in i else C.carica(f"{cart}/ritagli/{nome_f(i)}.jpg")
        t = time.time()
        m = stessa_foto(a, immagini_allegati(d, cache))
        if not m:
            out[i] = {"trovata": False, "motivo": "la stessa foto non c'è negli allegati", "s": round(time.time() - t, 1)}
            continue
        nome, b, ni = m
        # Daniele, 1/1/2027 sera (4619893/42819, giro 12: targhe scoperte nella foto pulita): le stesse coperture
        # locali anche qui (visi, targhe, veicoli, foto appese, cassette); errore dei rilevatori → non si usa
        try:
            sf = {"visi": [], "targhe": [], "cartelli": []}
            ez = {"tipo": "foto", "marchi": [], "persone": [], "targhe": [], "nomi": [], "cartelli": []}
            loc_z = dict(R.rileva(b, []), oggetti=O.rileva(b))
            ogg_z = loc_z["oggetti"]
            b, fatto_z, _, zone_z = correggi(b, ez, locali=loc_z, sfocati=sf)
        except (C.VisionErrore, O.OggettiErrore) as err:
            out[i] = {"trovata": False, "motivo": f"foto pulita trovata in {nome}, ma rilevatori in errore: {err}"}
            continue
        f = f"{cart}/perizia/{nome_f(i)}.jpg"
        Image.fromarray(b).save(f, quality=92)
        out[i] = {"trovata": True, "da": nome, "punti": ni, "s": round(time.time() - t, 1), "fatto": fatto_z,
                  "copertura": copertura(b.shape, sf, zone_z),
                  "scartati_scoperti": scartati_scoperti(ogg_z, sf, zone_z) + sf.get("avvisi", [])}
        lp.append({"id": i, "path": f})
        print(i, "trovata in", nome, ni, flush=True)
    json.dump(out, open(f"{cart}/perizia.json", "w"), indent=1, ensure_ascii=False)
    json.dump(lp, open(f"{cart}/lista_perizia.json", "w"), indent=0)


NOMI_FOTO = re.compile(r"nome sfocato|foto appesa|ritratto|cornice|targhetta|cassetta", re.I)
VEICOLI = re.compile(r"\bauto\b|automobil|veicol|macchin|\bmoto\b|scooter|furgon|parcheggi", re.I)


def esiti(cart):
    lista = json.load(open(f"{cart}/lista.json"))
    P0 = {d["id"]: d for d in leggi_jsonl(f"{cart}/passo0.jsonl")}
    P1 = {d["id"]: d for d in leggi_jsonl(f"{cart}/passo1.jsonl")}
    P2 = {d["id"]: d for d in leggi_jsonl(f"{cart}/passo2.jsonl")}
    R1 = {d["id"]: d.get("esito") for d in leggi_jsonl(f"{cart}/ricontrollo1.jsonl")}
    R2 = {d["id"]: d.get("esito") for d in leggi_jsonl(f"{cart}/ricontrollo2.jsonl")}
    P3 = {d["id"]: d for d in leggi_jsonl(f"{cart}/passo3.jsonl")}
    R3 = {d["id"]: d.get("esito") for d in leggi_jsonl(f"{cart}/ricontrollo3.jsonl")}
    RP = {d["id"]: d.get("esito") for d in leggi_jsonl(f"{cart}/ricontrollo_perizia.jsonl")}
    PZ = json.load(open(f"{cart}/perizia.json")) if os.path.exists(f"{cart}/perizia.json") else {}
    E0 = {d["id"]: d.get("esito") for d in leggi_jsonl(f"{cart}/controllo_prima.jsonl")}
    ER = {d["id"]: d.get("esito") for d in leggi_jsonl(f"{cart}/controllo_ritagli.jsonl")}

    def controlli(i):
        return [x for x in (ER.get(i), R1.get(i), R2.get(i), R3.get(i)) if x]
    DUBBI = set(json.load(open(f"{cart}/verso_dubbi.json"))) if os.path.exists(f"{cart}/verso_dubbi.json") else set()
    # foto in cui una chiamata a Haiku non è riuscita (errore dell'API, credito finito): non sono «da guardare» ma
    # «da controllare» di nuovo al prossimo giro (Daniele, 29/12, punto C5). Il giro le lascia com'erano.
    ERR = set()
    for nome in ("controllo_prima", "controllo_ritagli", "ricontrollo1", "ricontrollo2", "ricontrollo3", "ricontrollo_perizia",
                 "zoom_prima", "zoom_1", "zoom_2", "zoom_3", "zoom_perizia", "verso_ritagli"):
        for d in leggi_jsonl(f"{cart}/{nome}.jsonl"):
            if d.get("stop") == "errore" or d.get("errore"):
                ERR.add(str(d.get("id") or d.get("chiave") or "").split("|")[0])

    def una(i):
        """Esito di una foto o di un ritaglio. Daniele, 2/1/2027 sera (punto 5): se un controllo qualsiasi la dà
        immagine Google, mappa o planimetria e il ricontrollo del DOPO dice «foto», non si approva: si guarda, con il
        motivo scritto (4681948/42727 ritaglio 2)."""
        r = _una(i)
        if r["stato"] == "approvata":
            tipi = sorted({x.get("tipo") for x in (E0.get(i), ER.get(i), R1.get(i), R2.get(i), R3.get(i))
                           if x and x.get("tipo") in ESCLUSI})
            if tipi:
                r = dict(r, stato="da_guardare",
                         problemi=[f"un controllo la dà {ESCLUSI[t].split(':')[0]}, un altro no" for t in tipi])
        return r

    def _una(i):
        if i in DUBBI:
            return {"stato": "da_guardare", "fatto": [], "problemi": ["verso della foto dubbio: non si sa se è dritta"], "dopo": None}
        p1, p2 = P1.get(i), P2.get(i)
        if p1 is None:
            return {"stato": "da_guardare", "fatto": [], "problemi": ["non corretta"], "dopo": None}
        if p1.get("stato") == "da_guardare":
            return {"stato": "da_guardare", "fatto": [], "problemi": p1.get("problemi", []), "dopo": None}
        pr1 = problemi_passo(R1.get(i), p1)
        if p1.get("stato") == "intatta" and not pr1:
            return {"stato": "approvata", "fatto": ["nulla da correggere"], "problemi": [], "dopo": None, "tentativi": 0}
        # intatta ma il ricontrollo vede ancora qualcosa: vale il secondo (e terzo) tentativo, come per le corrette
        if not pr1:
            return {"stato": "approvata", "fatto": p1["fatto"], "problemi": [], "dopo": f"dopo1/{nome_f(i)}.jpg", "tentativi": 1, "s": p1.get("s")}
        if p2:
            pr2 = problemi_passo(R2.get(i), p2)
            if not pr2:
                return {"stato": "approvata", "fatto": p2["fatto"], "problemi": [], "dopo": f"dopo2/{nome_f(i)}.jpg", "tentativi": 2,
                        "s": round(p1.get("s", 0) + p2.get("s", 0), 1)}
            p3 = P3.get(i)
            if p3:
                pr3 = problemi_passo(R3.get(i), p3)
                if not pr3:
                    return {"stato": "approvata", "fatto": p3["fatto"], "problemi": [], "dopo": f"dopo3/{nome_f(i)}.jpg", "tentativi": 3,
                            "s": round(p1.get("s", 0) + p2.get("s", 0) + p3.get("s", 0), 1)}
                pr2, p2 = pr3, p3
        else:
            pr2 = pr1
        z = PZ.get(i)
        if z and z.get("trovata"):
            fz = f"{cart}/perizia/{nome_f(i)}.jpg"
            loc_z = None
            if os.path.exists(fz):
                az = C.carica(fz)
                try:
                    loc_z = R.rileva(az, escludi_volti(E0.get(i), *az.shape[:2]))
                except C.VisionErrore:
                    loc_z = {"volti": [None], "targhe": [], "vietata": []}     # non verificata: non si approva
            prz = problemi(RP.get(i), None, loc_z, copertura=z.get("copertura")) + (z.get("scartati_scoperti") or [])
            if not prz:
                return {"stato": "approvata", "fatto": [f"usata la stessa foto pulita dagli allegati PVP ({z['da']})"] + z.get("fatto", []), "problemi": [],
                        "dopo": f"perizia/{nome_f(i)}.jpg", "tentativi": 3}
        fatto = (p2 or p1)["fatto"]
        extra = [] if not z else [("allegati PVP: " + (z.get("motivo") or f"foto trovata in {z.get('da')} ma non pulita"))]
        nt = 3 if (p2 and i in P3) else 2 if p2 else 1
        return {"stato": "da_guardare", "fatto": fatto, "problemi": pr2 + extra,
                "dopo": f"dopo{nt}/{nome_f(i)}.jpg", "tentativi": nt,
                "s": round(p1.get("s", 0) + (p2 or {}).get("s", 0), 1)}

    with open(f"{cart}/esiti.jsonl", "w") as fo:
        for x in lista:
            i = x["id"]
            r0 = P0[i]
            base = {**{k: x[k] for k in x if k not in ("path",)}}
            if r0["uguale_a"]:
                r = {"stato": "uguale", "uguale_a": r0["uguale_a"], "fatto": [f"stessa foto di {r0['uguale_a']}: si riusa la sua correzione"]}
            elif r0["tipo"] in ESCLUSI:
                r = {"stato": "esclusa", "fatto": [], "problemi": [ESCLUSI[r0["tipo"]]]}
            elif r0.get("ritagli") is not None:
                if not r0["ritagli"]:
                    r = {"stato": "da_guardare", "fatto": [], "problemi": ["pagina con più foto: ritaglio automatico non riuscito"]}
                else:
                    figli = [{"id": k["id"], **una(k["id"])} for k in r0["ritagli"]]
                    # un ritaglio minuscolo (pezzo di muro, striscia, data) non è una foto da galleria: prova del 29/12,
                    # 4651985/04, 4666220/07, 4666093/03, 4650818/02. Sotto 200 px di lato o 60.000 px in tutto → da guardare
                    for f_ in figli:
                        q = cv.imread(f"{cart}/ritagli/{nome_f(f_['id'])}.jpg")
                        if f_["stato"] == "approvata" and q is not None and (min(q.shape[:2]) < 200 or q.shape[0] * q.shape[1] < 60000):
                            f_.update(stato="da_guardare", problemi=["ritaglio troppo piccolo per la galleria"])
                    # Daniele, 2/1/2027 ore 09:12: tolte le regole «stessa scena» (targhe) e «stessa pagina» (nomi o
                    # foto coperti): si coprono solo visi e targhe leggibili, ogni ritaglio si giudica da solo
                    st = "approvata" if all(f["stato"] == "approvata" for f in figli) else "da_guardare"
                    if i in DUBBI:      # pagina girata con il verso dubbio
                        st = "da_guardare"
                    come = (f"foto girata di {r0['girata']}° e raddrizzata" if r0.get("girata") else f"pagina ritagliata in {len(figli)} foto")
                    r = {"stato": st, "fatto": [come], "figli": figli,
                         "problemi": [f"{f['id']}: " + "; ".join(f["problemi"]) for f in figli if f["problemi"]]}
            else:
                r = una(i)
            # una pagina (con intestazione, piè di pagina o testo) non va mai online intera: solo i suoi ritagli
            if r["stato"] == "approvata" and r0["tipo"] in ("pagina_con_piu_foto", "pagina_o_testo") and not r.get("figli"):
                r = {"stato": "da_guardare", "fatto": r.get("fatto", []), "problemi": ["pagina intera senza ritaglio"]}
            if r["stato"] == "da_guardare" and ({i} | {f["id"] for f in r.get("figli", [])}) & ERR:
                r["errore_api"] = True
            # ogni «da guardare» ha il suo motivo (Daniele, 2/1/2027 sera, punto 5)
            for q in [r] + r.get("figli", []):
                if q["stato"] == "da_guardare" and not q.get("problemi"):
                    q["problemi"] = ["motivo non registrato dal programma: da guardare a mano"]
            r["prima_haiku"] = E0.get(i)
            fo.write(json.dumps({**base, **r}, ensure_ascii=False) + "\n")
    # le foto uguali prendono l'esito della prima
    righe = leggi_jsonl(f"{cart}/esiti.jsonl")
    per = {r["id"]: r for r in righe}
    with open(f"{cart}/esiti.jsonl", "w") as fo:
        for r in righe:
            if r["stato"] == "uguale":
                o = per[r["uguale_a"]]
                r["stato_riusato"] = o["stato"]
                r["dopo"] = o.get("dopo")
                # una pagina uguale a un'altra (stessa perizia in più aste) prende anche i ritagli: senza, nel foglio e
                # nei conti risultava approvata la pagina intera (prova del 29/12: 4675736/02, 4675786/02, 4675747/03)
                for k in ("figli", "problemi", "errore_api"):
                    if o.get(k):
                        r[k] = o[k]
            fo.write(json.dumps(r, ensure_ascii=False) + "\n")
    import collections
    print(collections.Counter((r.get("stato_riusato") or r["stato"]) for r in righe))


def raddrizza(cart):
    """Gira ritagli e foto intere secondo verso_ritagli.jsonl (verso_v3.mts, quattro versi a confronto).
    - giro sicuro: si gira. Un ritaglio girato perde il suo controllo Haiku, che si rifà sul ritaglio dritto; una foto
      intera girata diventa un ritaglio unico (<id>#1) raddrizzato, che rifà tutto il percorso (controllo compreso).
    - giro non sicuro (verso dubbio): non si gira e la foto va «da guardare» (Daniele, 29/12), scritto in verso_dubbi.json.
    Restituisce gli id girati."""
    righe_v = leggi_jsonl(f"{cart}/verso_ritagli.jsonl")
    fatti = json.load(open(f"{cart}/raddrizzati.json")) if os.path.exists(f"{cart}/raddrizzati.json") else {}
    dubbi = set(json.load(open(f"{cart}/verso_dubbi.json"))) if os.path.exists(f"{cart}/verso_dubbi.json") else set()
    lista_r = json.load(open(f"{cart}/lista_ritagli.json"))
    ritagli = {r["id"]: r for r in lista_r}
    intere = {r["id"]: r for r in (json.load(open(f"{cart}/lista_verso.json")) if os.path.exists(f"{cart}/lista_verso.json") else [])
              if r.get("intera")}
    P0 = leggi_jsonl(f"{cart}/passo0.jsonl")
    p0 = {r["id"]: r for r in P0}
    nuovi = []
    for d in righe_v:
        i, g = d["id"], d.get("giro")
        if not g or i in fatti or (i not in ritagli and i not in intere):
            continue
        if not d.get("sicuro"):
            dubbi.add(i)
            continue
        if i in ritagli:
            a = C.carica(ritagli[i]["path"])
            a = np.ascontiguousarray(np.rot90(a, -(g // 90)))  # giro in senso orario
            for pth in (ritagli[i]["path"], f"{cart}/prima/" + os.path.basename(ritagli[i]["path"])):
                if os.path.exists(pth):
                    Image.fromarray(a).save(pth, quality=95)
        else:
            a = C.carica(intere[i]["path"])
            a = np.ascontiguousarray(np.rot90(a, -(g // 90)))
            rid = f"{i}#1"
            pth = f"{cart}/ritagli/{nome_f(rid)}.jpg"
            Image.fromarray(a).save(pth, quality=95)
            lista_r.append({"id": rid, "path": pth, "padre": i})
            H, W = a.shape[:2]
            p0[i]["ritagli"] = [{"id": rid, "box": [0, 0, W, H]}]
            p0[i]["girata"] = g
        fatti[i] = g
        nuovi.append(i)
    json.dump(fatti, open(f"{cart}/raddrizzati.json", "w"), indent=1)
    json.dump(sorted(dubbi), open(f"{cart}/verso_dubbi.json", "w"), indent=1)
    json.dump(lista_r, open(f"{cart}/lista_ritagli.json", "w"), indent=0)
    with open(f"{cart}/passo0.jsonl", "w") as fo:
        for r in P0:
            fo.write(json.dumps(p0[r["id"]]) + "\n")
    # i controlli fatti sul ritaglio storto non valgono più
    for nome in ("controllo_ritagli", "ricontrollo1", "ricontrollo2", "ricontrollo3", "ricontrollo_perizia"):
        f = f"{cart}/{nome}.jsonl"
        if os.path.exists(f):
            righe = [d for d in leggi_jsonl(f) if d["id"] not in nuovi]
            with open(f, "w") as fo:
                for d in righe:
                    fo.write(json.dumps(d, ensure_ascii=False) + "\n")
    print(len(nuovi), "raddrizzate:", ",".join(nuovi), "|", len(dubbi), "con il verso dubbio:", ",".join(sorted(dubbi)))
    return nuovi


# ---------------------------------------------------------------- secondo controllo su ritagli ingranditi
def _ritaglio(a, bx, k, minimo):
    return _ritaglio_wh(*a.shape[:2], bx, k, minimo)


def _ritaglio_wh(H, W, bx, k, minimo):
    x0, y0, x1, y1 = bx
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    w, h = max((x1 - x0) * k, minimo * W), max((y1 - y0) * k, minimo * H)
    X0, Y0, X1, Y1 = int(max(0, cx - w / 2)), int(max(0, cy - h / 2)), int(min(W, cx + w / 2)), int(min(H, cy + h / 2))
    return X0, Y0, X1, Y1


def _salva_ingrandito(a, R, p):
    X0, Y0, X1, Y1 = R
    c = a[Y0:Y1, X0:X1]
    s = max(1.0, 640 / max(1, max(c.shape[:2])))
    if s > 1:
        c = cv.resize(c, None, fx=s, fy=s, interpolation=cv.INTER_CUBIC)
    Image.fromarray(c).save(p, quality=92)


def _fase(cart, fase):
    """(file di controllo, cartella delle immagini controllate) per una fase."""
    if fase == "prima":
        return [f"{cart}/controllo_prima.jsonl", f"{cart}/controllo_ritagli.jsonl"], None
    if fase == "perizia":
        return [f"{cart}/ricontrollo_perizia.jsonl"], "perizia"
    return [f"{cart}/ricontrollo{fase}.jsonl"], f"dopo{fase}"


def _immagine(cart, i, cartella):
    if cartella:
        return f"{cart}/{cartella}/{nome_f(i)}.jpg"
    return f"{cart}/ritagli/{nome_f(i)}.jpg" if "#" in i else f"{cart}/prima/{nome_f(i)}.jpg"


def zoom(cart, fase):
    """Prepara i ritagli ingranditi: scritte «altro» da verificare e, per le fasi 1 e 2, le zone dei marchi PRIMA e DOPO. Scrive lista_zoom_<fase>.json."""
    files, cartella = _fase(cart, fase)
    d = f"{cart}/zoom_{fase}"
    os.makedirs(d, exist_ok=True)
    lista = []
    P = {r["id"]: r for r in leggi_jsonl(f"{cart}/passo{fase}.jsonl")} if fase in ("1", "2", "3") else {}
    for f in files:
        for r in leggi_jsonl(f):
            e = r.get("esito")
            if not e:
                continue
            i = r["id"]
            img = _immagine(cart, i, cartella)
            if not os.path.exists(img):
                continue
            a = None
            # ritratti (Daniele, 31/12/2026): ogni viso dato per quadro, poster o statua si ricontrolla ingrandito, «ha
            # l'aspetto di una fotografia?»; con sì o dubbio si copre (foto_in_cornice)
            for k, p in enumerate(e.get("persone", [])):
                if p.get("tipo") == "quadro_poster_o_statua" and p.get("viso"):
                    a = C.carica(img) if a is None else a
                    H, W = a.shape[:2]
                    q = f"{d}/{nome_f(i)}_r{k}.jpg"
                    _salva_ingrandito(a, _ritaglio(a, box_px(p["viso"], H, W), 2.2, 0.12), q)
                    lista.append({"chiave": f"{i}|r{k}", "tipo": "ritratto", "img": q})
            # visi: dal 30/12 il ritaglio ingrandito non può più annullare il «riconoscibile» degli altri controlli e si
            # fa solo per un viso già dato riconoscibile, quindi non cambierebbe nulla: non si chiede più (spesa zero)
            for k, m in enumerate(e.get("marchi", [])):
                if m.get("portale") == "altro" and not marchio_cartello(m):   # i cartelli si sfocano comunque
                    a = C.carica(img) if a is None else a
                    H, W = a.shape[:2]
                    q = f"{d}/{nome_f(i)}_s{k}.jpg"
                    _salva_ingrandito(a, _ritaglio(a, box_px(m["dove"], H, W), 1.8, 0.12), q)
                    lista.append({"chiave": f"{i}|s{k}", "tipo": "scritta", "img": q})
            pr = P.get(i)
            if pr and pr.get("stato") == "corretta" and pr.get("zone_marchi"):
                a = C.carica(img) if a is None else a
                o = C.carica(_immagine(cart, i, None))
                if o.shape[:2] != a.shape[:2]:
                    continue
                H, W = a.shape[:2]
                zz = pr.get("zone_zoom") or gruppi_zone(pr["zone_marchi"], H, W)
                for k, R in enumerate(zz):
                    q1, q2 = f"{d}/{nome_f(i)}_m{k}_prima.jpg", f"{d}/{nome_f(i)}_m{k}_dopo.jpg"
                    _salva_ingrandito(o, R, q1)
                    _salva_ingrandito(a, R, q2)
                    lista.append({"chiave": f"{i}|m{k}", "tipo": "marchio", "img": q1, "img2": q2})
            # visi sfocati senza Apple Vision (testa presa dalla sagoma): PRIMA/DOPO ingranditi, «si vede ancora il
            # viso?» (Daniele, 31/12, dopo 4664139/8714)
            if pr and pr.get("visi_zoom"):
                a = C.carica(img) if a is None else a
                o = C.carica(_immagine(cart, i, None))
                if o.shape[:2] != a.shape[:2]:
                    continue
                for k, bx in enumerate(pr["visi_zoom"]):
                    R = _ritaglio(a, bx, 2.6, 0.15)
                    q1, q2 = f"{d}/{nome_f(i)}_v{k}_prima.jpg", f"{d}/{nome_f(i)}_v{k}_dopo.jpg"
                    _salva_ingrandito(o, R, q1)
                    _salva_ingrandito(a, R, q2)
                    lista.append({"chiave": f"{i}|v{k}", "tipo": "viso_dopo", "img": q1, "img2": q2})
    json.dump(lista, open(f"{cart}/lista_zoom_{fase}.json", "w"), indent=0)
    print(len(lista), "ritagli da verificare:", sum(1 for x in lista if x["tipo"] == "viso_dopo"), "visi,",
          sum(1 for x in lista if x["tipo"] == "ritratto"), "ritratti,",
          sum(1 for x in lista if x["tipo"] == "marchio"), "zone di marchi")


def applica(cart, fase):
    """Scrive l'esito del secondo controllo dentro il controllo della fase: persona["zoom"] = True/False (None se la
    verifica non è riuscita) ed esito["zoom_marchi"]."""
    Z = {r["chiave"]: r.get("esito") for r in leggi_jsonl(f"{cart}/zoom_{fase}.jsonl")}
    # le zone preparate ma senza risposta (errore, tetto) restano «non controllate»: la foto non si approva
    lz = f"{cart}/lista_zoom_{fase}.json"
    attese = {x["chiave"] for x in json.load(open(lz))} if os.path.exists(lz) else set()
    files, _ = _fase(cart, fase)
    n = 0
    for f in files:
        righe = leggi_jsonl(f)
        for r in righe:
            e = r.get("esito")
            if not e:
                continue
            i = r["id"]
            for k, p in enumerate(e.get("persone", [])):
                if p.get("tipo") == "quadro_poster_o_statua" and f"{i}|r{k}" in (set(Z) | attese):
                    z = Z.get(f"{i}|r{k}")
                    # risposta mancante (errore, tetto): «dubbio», cioè si copre (Daniele: nel dubbio si copre)
                    p["zoom_foto"] = "dubbio" if z is None else z.get("aspetto_fotografico")
                    p["zoom_foto_nota"] = (z or {}).get("cosa_e")
                    n += 1
                if p.get("tipo") in VERI and p.get("viso_riconoscibile"):
                    z = Z.get(f"{i}|p{k}")
                    p["zoom"] = None if z is None else bool(z["viso_riconoscibile"])
                    p["zoom_nota"] = (z or {}).get("cosa_vedi")
                    n += 1
            for k, m in enumerate(e.get("marchi", [])):
                if m.get("portale") == "altro":
                    z = Z.get(f"{i}|s{k}")
                    m["zoom"] = None if z is None else bool(z["sovrimpressa"])
                    m["zoom_nota"] = (z or {}).get("cosa_e")
            chiavi = sorted({c for c in Z if c.startswith(f"{i}|m")} | {c for c in attese if c.startswith(f"{i}|m")})
            zm = [{"resta": (Z.get(c) or {}).get("resta"), "cosa_resta": (Z.get(c) or {}).get("cosa_resta") or ("zona non controllata" if Z.get(c) is None else None)}
                  for c in chiavi]
            if zm:
                e["zoom_marchi"] = zm
            chiavi = sorted({c for c in Z if c.startswith(f"{i}|v")} | {c for c in attese if c.startswith(f"{i}|v")})
            zv = [{"si_vede": (Z.get(c) or {}).get("si_vede"), "sicuro": (Z.get(c) or {}).get("sicuro"),
                   "cosa_vedi": (Z.get(c) or {}).get("cosa_vedi") or ("viso non ricontrollato" if Z.get(c) is None else None)}
                  for c in chiavi]
            if zv:
                e["zoom_visi"] = zv
        with open(f, "w") as fo:
            for r in righe:
                fo.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(n, "visi aggiornati in", ", ".join(os.path.basename(f) for f in files))


if __name__ == "__main__":
    f, cart = sys.argv[1], sys.argv[2]
    if f == "prepara":
        prepara(cart)
    elif f == "correggi":
        correggi_fase(cart, sys.argv[3], sys.argv[4] if len(sys.argv) > 4 else None)
    elif f == "raddrizza":
        raddrizza(cart)
    elif f == "perizia":
        perizia(cart)
    elif f == "esiti":
        esiti(cart)
    elif f == "zoom":
        zoom(cart, sys.argv[3])
    elif f == "applica":
        applica(cart, sys.argv[3])
