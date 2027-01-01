"""Controllo a occhio sulla foto a GRANDEZZA PIENA (Daniele, 31/12 sera: sul foglio la targa a metà di 4666744 sembrava
a posto). Per ogni foto approvata di un giro ritaglia, dalla foto piena PRIMA e DOPO, ogni auto e ogni targa (riquadri
di Haiku e zone sfocate), ogni persona (riquadri di Haiku e zone sfocate), ogni cartello di agenzia e scritta «altro» (dall'1/1/2027) e ogni
zona pulita dei marchi, e mette i
ritagli PRIMA | DOPO in fogli da 6, da guardare uno per uno.

uso: python occhio_pieno.py <cartella_giro> <uscita>
"""
import collections
import json
import os
import sys

from PIL import Image, ImageDraw

C, OUT = sys.argv[1:3]
os.makedirs(OUT, exist_ok=True)


def jl(p):
    return [json.loads(l) for l in open(p)] if os.path.exists(p) else []


def nome_f(i):
    return i.replace("/", "_").replace("#", "_r")


HAIKU = collections.defaultdict(list)
for f in ["controllo_prima.jsonl", "controllo_ritagli.jsonl"] + [f"ricontrollo{k}.jsonl" for k in (1, 2, 3)]:
    for d in jl(f"{C}/{f}"):
        es = d.get("esito") or {}
        for t in es.get("targhe", []):
            HAIKU[d["id"]] += [("auto", t.get("dove_veicolo"), "m"), ("targa", t.get("dove_targa"), "m")]
        HAIKU[d["id"]] += [("persona", q.get("viso"), "m") for q in es.get("persone", [])]
        # Daniele, 1/1/2027: cartelli di agenzia (voce «cartelli» e marchi «altro», che possono essere cartelli)
        HAIKU[d["id"]] += [("cartello", c.get("dove"), "m") for c in es.get("cartelli", [])]
        HAIKU[d["id"]] += [("scritta «altro»", m.get("dove"), "m") for m in es.get("marchi", []) if m.get("portale") == "altro"]
PASSI = {k: {d["id"]: d for d in jl(f"{C}/passo{k}.jsonl")} for k in (1, 2, 3)}


def zone(i, do):
    zz = [z for z in HAIKU.get(i, []) if z[1]]
    if do and "/dopo" in do:
        p = PASSI.get(int(do.split("/dopo")[1][0]), {}).get(i) or {}
        zz += [("targa sfocata", z, "m") for z in p.get("zone_targhe", [])]
        zz += [("viso sfocato", z, "m") for z in p.get("zone_visi", [])]
        zz += [("cartello sfocato", z, "m") for z in p.get("zone_cartelli", [])]
        zz += [("zona pulita", z, "px") for z in p.get("zone_marchi", [])]
    return zz


def ritaglio(a, b, z, unita):
    W, H = a.size
    if unita == "m":
        z = [z[0] * W / 1000, z[1] * H / 1000, z[2] * W / 1000, z[3] * H / 1000]
    w, h = z[2] - z[0], z[3] - z[1]
    if w <= 1 or h <= 1:
        return None
    m = 0.35 * max(w, h) + 0.01 * max(W, H)
    box = (int(max(0, z[0] - m)), int(max(0, z[1] - m)), int(min(W, z[2] + m)), int(min(H, z[3] + m)))
    if box[2] - box[0] < 2 or box[3] - box[1] < 2:  # zona fuori dalla foto (giro 9, 31/12)
        return None
    ca, cb = a.crop(box), b.crop(box)
    f = min(1.0 if max(ca.size) > 420 else 420 / max(ca.size), 640 / max(ca.size))
    ca = ca.resize((max(1, int(ca.width * f)), max(1, int(ca.height * f))))
    return ca, cb.resize(ca.size)


pezzi = []
for e in jl(f"{C}/esiti.jsonl"):
    voci = e.get("figli") or [e]
    for v in voci:
        if (v.get("stato_riusato") or v.get("stato")) != "approvata":
            continue
        i = v["id"]
        pr = f"{C}/ritagli/{nome_f(i)}.jpg" if "#" in i else f"{C}/prima/{nome_f(i)}.jpg"
        do = v.get("dopo")
        a = Image.open(pr).convert("RGB")
        b = Image.open(f"{C}/{do}").convert("RGB") if do else a
        for t, z, u in zone(i, do):
            r = ritaglio(a, b, z, u)
            if r:
                pezzi.append((i, t, r))
print(len(pezzi), "ritagli")
for k in range(0, len(pezzi), 6):
    gruppo = pezzi[k:k + 6]
    alt = [max(r[0].height for _, _, r in gruppo[j:j + 2]) + 24 for j in range(0, len(gruppo), 2)]
    S = Image.new("RGB", (2 * 1300, sum(alt)), "white")
    y = 0
    for j in range(0, len(gruppo), 2):
        for c, (i, t, (ca, cb)) in enumerate(gruppo[j:j + 2]):
            x = c * 1300
            ImageDraw.Draw(S).text((x + 4, y + 4), f"{i} · {t} · PRIMA | DOPO", fill="red")
            S.paste(ca, (x, y + 22))
            S.paste(cb, (x + ca.width + 6, y + 22))
        y += alt[j // 2]
    S.save(f"{OUT}/occhio_{k // 6:02d}.jpg", quality=85)
