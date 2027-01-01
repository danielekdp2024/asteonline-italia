"""Fogli con le foto approvate di un giro a foto piena, il DOPO che andrebbe online, 4 per foglio (Daniele, 1/1/2027:
«controllo a occhio di tutte le approvate sulla foto piena»). Si guardano uno per uno prima dei fogli di dettaglio
(occhio_pieno.py): sulla foto intera si vede quello che nessun controllo ha indicato (un cartello, una targa lontana).
Le foto «uguali» a un'altra non si ripetono.

uso: python fogli_pieni.py <cartella_giro> <uscita>   → <uscita>/f00.jpg, f01.jpg, … ed elenco.json
"""
import json
import os
import sys

from PIL import Image, ImageDraw

C, OUT = sys.argv[1:3]
os.makedirs(OUT, exist_ok=True)


def nome_f(i):
    return i.replace("/", "_").replace("#", "_r")


voci = []
for l in open(f"{C}/esiti.jsonl"):
    e = json.loads(l)
    if e["stato"] != "approvata":          # «uguale»: stessa foto di un'altra, già nel foglio
        continue
    for v in (e.get("figli") or [e]):
        if v.get("stato") != "approvata":
            continue
        i = v["id"]
        p = f"{C}/{v['dopo']}" if v.get("dopo") else (f"{C}/ritagli/{nome_f(i)}.jpg" if "#" in i else f"{C}/prima/{nome_f(i)}.jpg")
        voci.append((i, p, "; ".join(v.get("fatto", []))[:110]))
L = 1250
for k in range(0, len(voci), 4):
    g = voci[k:k + 4]
    im = []
    for i, p, f in g:
        a = Image.open(p).convert("RGB")
        s = min(L / a.width, 900 / a.height)
        im.append((i, a.resize((int(a.width * s), int(a.height * s))), f))
    righe = [im[j:j + 2] for j in range(0, len(im), 2)]
    alt = [max(x[1].height for x in r) + 30 for r in righe]
    S = Image.new("RGB", (2 * (L + 10), sum(alt)), "white")
    y = 0
    for r, h in zip(righe, alt):
        for c, (i, a, f) in enumerate(r):
            ImageDraw.Draw(S).text((c * (L + 10) + 4, y + 6), f"{i} · {f}", fill="red")
            S.paste(a, (c * (L + 10), y + 26))
        y += h
    S.save(f"{OUT}/f{k // 4:02d}.jpg", quality=88)
json.dump([v[0] for v in voci], open(f"{OUT}/elenco.json", "w"))
print(len(voci), "foto approvate in", (len(voci) + 3) // 4, "fogli")
