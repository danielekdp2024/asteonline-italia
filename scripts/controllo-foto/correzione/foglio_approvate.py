"""Foglio con le miniature di TUTTE le foto approvate di una prova, anche quelle senza modifiche (Daniele, 29/12/2026,
punto B3): per ognuna il numero dell'asta, la foto, che cosa è stato fatto e i link (scheda del sito e foto originale).
Si vede così, a colpo d'occhio, esattamente ciò che andrebbe online. PDF sotto i 9 MB.
Uso: python foglio_approvate.py <cartella_prova> <pdf_uscita> [titolo]
Legge esiti.jsonl; i gruppi (campo «gruppo» di lista.json) diventano sezioni. occhio.json ({id: nota}) segna in rosso
le approvate sbagliate trovate a occhio."""
import html
import json
import os
import subprocess
import sys

from PIL import Image

C, PDF = sys.argv[1:3]
TITOLO = sys.argv[3] if len(sys.argv) > 3 else "Foto approvate: ciò che andrebbe online"
SITO = "https://www.asteonlineitalia.it/#asta/"
E = [json.loads(l) for l in open(f"{C}/esiti.jsonl")]
OCCHIO = json.load(open(f"{C}/occhio.json")) if os.path.exists(f"{C}/occhio.json") else {}
LATO, Q = int(os.environ.get("LATO", 340)), int(os.environ.get("QUALITA", 55))
os.makedirs(f"{C}/miniature", exist_ok=True)


def nome_f(i):
    return i.replace("/", "_").replace("#", "_r")


def mini(p, nome):
    q = f"{C}/miniature/{nome}.jpg"
    if not os.path.exists(q):
        im = Image.open(p).convert("RGB")
        im.thumbnail((LATO, LATO))
        im.save(q, quality=Q, optimize=True)
    return q


def stato(e):
    return e.get("stato_riusato") or e["stato"]


def pubblicate(e):
    """Le immagini che andrebbero online per questa foto: (percorso, che cosa è stato fatto)."""
    if e.get("figli"):
        out = []
        for f in e["figli"]:
            if f["stato"] != "approvata":
                continue
            p = f"{C}/{f['dopo']}" if f.get("dopo") else f"{C}/ritagli/{nome_f(f['id'])}.jpg"
            fatto = "; ".join(f.get("fatto") or []) or "nulla da correggere"
            out.append((p, f"ritaglio {f['id'].split('#')[1]} di: {'; '.join(e.get('fatto') or [])} · {fatto}"))
        return out
    p = f"{C}/{e['dopo']}" if e.get("dopo") else f"{C}/prima/{nome_f(e['id'])}.jpg"
    fatto = "; ".join(e.get("fatto") or [])
    return [(p, fatto if e.get("dopo") else "così com'è (nulla da correggere)")]


GRUPPI = []
for e in E:
    if e.get("gruppo") not in GRUPPI:
        GRUPPI.append(e.get("gruppo"))
GRUPPI.sort(key=lambda g: (0 if "mai viste" in str(g) else 1, str(g)))

CSS = """<style>@page{size:A4;margin:8mm} body{font-family:Helvetica,Arial;color:#111;font-size:8.5px}
h1{font-size:16px;margin:0 0 3px} h2{font-size:13px;margin:10px 0 4px;color:#036;break-after:avoid} p{margin:2px 0 6px;font-size:10px}
.g{display:grid;grid-template-columns:repeat(4,1fr);gap:5px} .c{break-inside:avoid;border:1px solid #ccc;padding:3px}
.c img{width:100%;height:36mm;object-fit:contain;background:#eee} .c.x{border:2px solid #c00} a{color:#05c}
.t{font-weight:bold} .f{color:#555;height:2.6em;overflow:hidden}</style>"""
h = f"<html><head><meta charset='utf-8'>{CSS}</head><body><h1>{html.escape(TITOLO)}</h1>"
tot_img = 0
righe_gr = []
for g in GRUPPI:
    eg = [e for e in E if e.get("gruppo") == g and stato(e) == "approvata"]
    celle = []
    for e in sorted(eg, key=lambda e: e["id"]):
        orig = e.get("drive_link") or f"https://drive.google.com/file/d/{e.get('drive_file_id')}/view"
        for k, (p, fatto) in enumerate(pubblicate(e)):
            if not os.path.exists(p):
                continue
            tot_img += 1
            x = e["id"] in OCCHIO
            celle.append(
                f'<div class="c{" x" if x else ""}"><img src="file://{html.escape(mini(p, nome_f(e["id"]) + f"_{k}"))}">'
                f'<div class="t">Asta {e["asta"]} · foto {e["n"]}</div><div class="f">{html.escape(fatto)}</div>'
                + (f'<div style="color:#c00"><b>A occhio: {html.escape(OCCHIO[e["id"]])}</b></div>' if x else "")
                + f'<a href="{SITO}{e["asta"]}">scheda</a> · <a href="{orig}">originale</a></div>')
    righe_gr.append((g, len(eg), len(celle)))
    h += f"<h2>{html.escape(str(g))}: {len(eg)} foto approvate, {len(celle)} immagini</h2><div class='g'>" + "".join(celle) + "</div>"
intro = ("<p>Tutte le foto approvate, comprese quelle che non avevano nulla da correggere: è l'immagine che andrebbe "
         "online (la copia corretta, il ritaglio della pagina o l'originale se era già pulita). Nessuna è andata online. "
         + " · ".join(f"{html.escape(str(g))}: {a} approvate ({n} immagini)" for g, a, n in righe_gr) + "</p>")
h = h.replace("</h1>", "</h1>" + intro, 1) + "</body></html>"
hp = f"{C}/miniature/foglio.html"
open(hp, "w").write(h)
subprocess.run(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", "--disable-gpu", "--allow-file-access-from-files",
                "--no-pdf-header-footer", f"--print-to-pdf={PDF}", f"file://{hp}"], capture_output=True, timeout=900)
print(json.dumps({"immagini": tot_img, "gruppi": righe_gr, "pdf_mb": round(os.path.getsize(PDF) / 1e6, 2)}, ensure_ascii=False))
