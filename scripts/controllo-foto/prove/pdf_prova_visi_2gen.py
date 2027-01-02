"""PDF di una prova gratis (Daniele, 2/1/2027, «VISI, UN BUCO DA CHIUDERE», punto 2): in testa il riepilogo (file di
testo, una riga per riga), poi per ogni foto PRIMA | DOPO con stato, coperture, persone viste dai controlli e problemi.
uso: python pdf_prova_visi_2gen.py <cartella_prova> <riepilogo.txt> <uscita.pdf>"""
import glob
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

CART, RIEP, PDF = sys.argv[1:4]
FONT = "/System/Library/Fonts/Supplemental/Arial.ttf"
f_t, f_n, f_p = (ImageFont.truetype(FONT, s) for s in (34, 22, 19))
PW, PH, M = 1654, 2339, 60          # A4 a 200 dpi


def nome_f(i):
    return i.replace("/", "_").replace("#", "_r")


def righe_testo(d, larg, font, draw):
    out, riga = [], ""
    for w in d.split(" "):
        t = (riga + " " + w).strip()
        if draw.textlength(t, font=font) > larg and riga:
            out.append(riga)
            riga = w
        else:
            riga = t
    return out + ([riga] if riga else [])


def scheda(r):
    viste = r.get("persone_viste") or []
    pp = "; ".join(f"{p['fonte'].replace('controllo_', 'c.').replace('ricontrollo', 'ric.')}: {p['tipo']}"
                   f"{' riconoscibile' if p.get('riconoscibile') or p.get('zoom') is True else ''}"
                   f"{' di spalle' if p.get('di_spalle') else ''}{' (dubbio)' if p.get('sicuro') is False else ''}"
                   f" {p.get('px')} px" for p in viste)
    cop = ", ".join(f"{k} {z[2]}×{z[3]} px" for k, z in r.get("coperture") or [])
    return [f"{r['id']}  ({r['giro']})  →  {r['stato'].upper()}",
            f"Coperture: {cop or 'nessuna'}",
            f"Persone viste dai controlli: {pp or 'nessuna'}",
            f"Problemi: {'; '.join(r.get('problemi') or []) or 'nessuno'}"]


righe = []
for f in sorted(glob.glob(f"{CART}/esito*.json")):
    if os.path.basename(f) != "esito.json":
        righe += json.load(open(f))
pagine = []
pg = Image.new("RGB", (PW, PH), "white")
d = ImageDraw.Draw(pg)
y = M
for k, t in enumerate(open(RIEP).read().splitlines()):
    for s in righe_testo(t, PW - 2 * M, f_t if k == 0 else f_n, d) or [""]:
        d.text((M, y), s, fill="black", font=f_t if k == 0 else f_n)
        y += 44 if k == 0 else 30
pagine.append(pg)
pg, y = None, 0
for r in righe:
    img = f"{CART}/{r['giro']}_{nome_f(r['id'])}_prima_dopo.jpg"
    testo = scheda(r)
    if pg is None or y > PH - 700:
        if pg is not None:
            pagine.append(pg)
        pg = Image.new("RGB", (PW, PH), "white")
        d = ImageDraw.Draw(pg)
        y = M
    for j, t in enumerate(testo):
        for s in righe_testo(t, PW - 2 * M, f_n if j == 0 else f_p, d):
            d.text((M, y), s, fill=(170, 0, 0) if j == 0 and r["stato"] != "approvata" else "black",
                   font=f_n if j == 0 else f_p)
            y += 30 if j == 0 else 25
    if os.path.exists(img):
        a = Image.open(img).convert("RGB")
        h_max = min(PH - y - M, 900)
        s = min((PW - 2 * M) / a.width, h_max / a.height)
        a = a.resize((max(1, int(a.width * s)), max(1, int(a.height * s))))
        pg.paste(a, (M, y + 8))
        y += a.height + 40
    else:
        y += 20
if pg is not None:
    pagine.append(pg)
pagine[0].save(PDF, save_all=True, append_images=pagine[1:], resolution=200, quality=80)
print(PDF, len(pagine), "pagine", len(righe), "foto")
