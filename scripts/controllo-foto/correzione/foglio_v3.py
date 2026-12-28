"""Foglio PRIMA / DOPO della prova di correzione, versione 3: casi non riusciti in cima, PDF sotto i 9 MB.
Uso: python foglio_v3.py <cartella_prova> <cartella_uscita>
Legge esiti.jsonl, spesa.json, occhio.json (controllo a occhio, facoltativo). Scrive
PROVA_CORREZIONE_V3_PRIMA_DOPO.pdf e riepilogo.json."""
import collections
import html
import json
import os
import subprocess
import sys

from PIL import Image

C, OUT = sys.argv[1:3]
SITO = "https://www.asteonlineitalia.it/#asta/"
E = [json.loads(l) for l in open(f"{C}/esiti.jsonl")]
SPESA = json.load(open(f"{C}/spesa.json")) if os.path.exists(f"{C}/spesa.json") else {"dollari": 0, "chiamate": 0}
OCCHIO = json.load(open(f"{C}/occhio.json")) if os.path.exists(f"{C}/occhio.json") else {}
os.makedirs(f"{C}/foglio", exist_ok=True)
LATO = int(os.environ.get("LATO", 640))
Q = int(os.environ.get("QUALITA", 62))


def nome_f(i):
    return i.replace("/", "_").replace("#", "_r")


def ridotta(p, nome):
    q = f"{C}/foglio/{nome}"
    im = Image.open(p).convert("RGB")
    im.thumbnail((LATO, LATO))
    im.save(q, quality=Q, optimize=True)
    return q


def img(p, nome):
    return f'<img src="file://{html.escape(ridotta(p, nome))}">' if p and os.path.exists(p) else '<div class="vuoto">—</div>'


STATI = {"approvata": ("APPROVATA", "#0a7d32"), "da_guardare": ("DA GUARDARE", "#c00"), "esclusa": ("ESCLUSA", "#a60"),
         "uguale": ("uguale a un'altra", "#555")}


def stato(e):
    return e.get("stato_riusato") or e["stato"]


def blocco(e, sotto=None):
    """Una foto (o un ritaglio di pagina): intestazione, cosa è stato fatto, PRIMA e DOPO."""
    i = sotto["id"] if sotto else e["id"]
    s = sotto["stato"] if sotto else stato(e)
    t, col = STATI.get(s, (s, "#000"))
    fatto = (sotto or e).get("fatto") or []
    prob = (sotto or e).get("problemi") or []
    pr = f"{C}/ritagli/{nome_f(i)}.jpg" if sotto else f"{C}/prima/{nome_f(e['id'])}.jpg"
    do = (sotto or e).get("dopo")
    do = f"{C}/{do}" if do else None
    occhio = OCCHIO.get(i)
    testa = (f'<b>{"ritaglio " + i.split("#")[1] if sotto else "Asta " + str(e["asta"]) + " · foto " + str(e["n"])}</b>'
             + ("" if sotto else f' · {"ONLINE" if e.get("online") else "non online"}')
             + f' · <span style="color:{col}"><b>{t}</b></span>'
             + (f' · tentativi {(sotto or e).get("tentativi")}' if (sotto or e).get("tentativi") else "")
             + (f' · {(sotto or e).get("s")} s' if (sotto or e).get("s") else ""))
    righe = [testa]
    if fatto:
        righe.append("Fatto: " + html.escape("; ".join(fatto)))
    if prob:
        righe.append('<span style="color:#c00">Perché non è approvata: ' + html.escape("; ".join(prob)) + "</span>")
    if e.get("uguale_a") and not sotto:
        righe.append(f"Stessa foto di {e['uguale_a']}: la correzione si fa una volta e si riusa.")
    if occhio:
        righe.append(f'<b style="color:#c00">Controllo a occhio: {html.escape(occhio)}</b>')
    if not sotto:
        righe.append(f'<a href="{e["drive_link"]}">foto originale</a> · <a href="{SITO}{e["asta"]}">scheda sul sito</a>')
    return (f'<div class="r"><div class="h">{"<br>".join(righe)}</div><div class="d">'
            f'<div><div class="et">PRIMA</div>{img(pr, nome_f(i) + "_p.jpg")}</div>'
            f'<div><div class="et">DOPO</div>{img(do, nome_f(i) + "_d.jpg") if do else ("<div class=vuoto>uguale al PRIMA: nulla da correggere, si pubblica così</div>" if stato(e) == "approvata" else "<div class=vuoto>nessuna copia pubblicabile</div>")}</div>'
            f"</div></div>")


def foto(e):
    if e.get("figli"):
        h = blocco_testa(e)
        return h + "".join(blocco(e, f) for f in e["figli"])
    return blocco(e)


def blocco_testa(e):
    t, col = STATI.get(stato(e), (stato(e), "#000"))
    return (f'<div class="r"><div class="h"><b>Asta {e["asta"]} · foto {e["n"]}</b> · {"ONLINE" if e.get("online") else "non online"} · '
            f'<span style="color:{col}"><b>{t}</b></span> · pagina con più foto: {html.escape("; ".join(e.get("fatto", [])))}'
            + (f' (raddrizzata: {e["raddrizzata"]})' if e.get("raddrizzata") else "")
            + f'<br><a href="{e["drive_link"]}">foto originale</a> · <a href="{SITO}{e["asta"]}">scheda sul sito</a></div>'
            f'<div class="d"><div><div class="et">PAGINA ORIGINALE</div>{img(f"{C}/prima/{nome_f(e["id"])}.jpg", nome_f(e["id"]) + "_p.jpg")}</div><div></div></div></div>')


n = collections.Counter(stato(e) for e in E)
gr = {g: collections.Counter(stato(e) for e in E if e["gruppo"] == g) for g in ("persone", "targhe", "marchi")}
tempi = [e.get("s") for e in E if e.get("s")]
fig = [f for e in E for f in e.get("figli", [])]
R = {"foto": len(E), "per_stato": dict(n), "per_gruppo": {g: dict(c) for g, c in gr.items()},
     "ritagli_di_pagine": len(fig), "ritagli_approvati": sum(1 for f in fig if f["stato"] == "approvata"),
     "uguali_riusate": sum(1 for e in E if e["stato"] == "uguale"),
     "secondi_medi_per_foto_lavorata": round(sum(tempi) / max(1, len(tempi)), 1),
     "spesa_api_dollari": round(SPESA["dollari"], 4), "chiamate_haiku": SPESA["chiamate"],
     "approvate_ma_sbagliate_a_occhio": sum(1 for e in E if stato(e) == "approvata" and e["id"] in OCCHIO)}
json.dump(R, open(f"{OUT}/riepilogo.json", "w"), ensure_ascii=False, indent=1)

CSS = """<style>@page{size:A4;margin:9mm} body{font-family:Helvetica,Arial;color:#111;font-size:9.5px}
h1{font-size:17px;margin:0 0 4px} h2{font-size:14px;margin:12px 0 5px;color:#036;break-after:avoid} p{margin:2px 0 7px;font-size:10.5px}
.r{break-inside:avoid;border-top:1px solid #bbb;padding:5px 0 7px} .h{margin-bottom:4px;line-height:1.35}
.d{display:flex;gap:6px} .d>div{width:50%} .d img{width:100%;max-height:92mm;object-fit:contain;background:#eee}
.et{font-weight:bold;font-size:9px;color:#444} .vuoto{height:40mm;background:#f3f3f3;display:flex;align-items:center;justify-content:center;color:#777}
table{border-collapse:collapse;font-size:10.5px} td,th{border:1px solid #ccc;padding:3px 7px;text-align:left} a{color:#05c}</style>"""
h = f"<html><head><meta charset='utf-8'>{CSS}</head><body><h1>Correzione automatica delle foto, prova 3: PRIMA / DOPO</h1>"
h += ("<p>Le stesse 67 foto della prova precedente. Percorso: controllo con Haiku → correzione in locale (modelli dei marchi "
      "ricavati dall'archivio, Apple Vision, LaMa, OCR del Mac per targhe e nomi) → ricontrollo del DOPO con Haiku e con la ricerca del "
      "modello del marchio → secondo tentativo più largo → stessa foto pulita negli allegati PVP → «da guardare». "
      "Nessuna foto è andata online né è stata sostituita. <b>In cima i casi non riusciti.</b></p>")
h += "<table><tr><th></th><th>approvate</th><th>da guardare</th><th>escluse</th></tr>"
for g, t in (("persone", "Persone"), ("targhe", "Targhe"), ("marchi", "Filigrane e marchi")):
    c = gr[g]
    h += f"<tr><td>{t}</td><td>{c.get('approvata', 0)}</td><td>{c.get('da_guardare', 0)}</td><td>{c.get('esclusa', 0)}</td></tr>"
h += (f"<tr><th>Totale {len(E)}</th><th>{n.get('approvata', 0)}</th><th>{n.get('da_guardare', 0)}</th><th>{n.get('esclusa', 0)}</th></tr></table>"
      f"<p>Foto uguali corrette una volta e riusate: {R['uguali_riusate']}. Pagine ritagliate: {len(fig)} foto, di cui "
      f"{R['ritagli_approvati']} approvate. Tempo medio per foto lavorata: {R['secondi_medi_per_foto_lavorata']} s. "
      f"Spesa API: {R['spesa_api_dollari']:.4f} $ ({R['chiamate_haiku']} chiamate a Haiku, tetto 1 $).</p>")
if OCCHIO:
    h += (f"<p><b style='color:#c00'>Controllo a occhio: {R['approvate_ma_sbagliate_a_occhio']} foto «approvate» hanno ancora un "
          f"problema (scritto in rosso sotto la foto).</b></p>")
ORD = {"da_guardare": 0, "approvata": 1, "esclusa": 2, "uguale": 3}
cattive = [e for e in E if stato(e) == "da_guardare" or (stato(e) == "approvata" and e["id"] in OCCHIO)]
h += f"<h2>Non riuscite: da guardare o sbagliate a occhio ({len(cattive)})</h2>" + "".join(foto(e) for e in cattive)
for g, t in (("persone", "Persone"), ("targhe", "Targhe"), ("marchi", "Filigrane e marchi")):
    v = sorted([e for e in E if e["gruppo"] == g and e not in cattive], key=lambda e: (ORD.get(stato(e), 9), e["id"]))
    h += f"<h2>{t}: le altre ({len(v)})</h2>" + "".join(foto(e) for e in v)
h += "</body></html>"
hp = f"{C}/foglio/foglio.html"
open(hp, "w").write(h)
pdf = f"{OUT}/PROVA_CORREZIONE_V3_PRIMA_DOPO.pdf"
subprocess.run(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", "--disable-gpu", "--allow-file-access-from-files",
                "--no-pdf-header-footer", f"--print-to-pdf={pdf}", f"file://{hp}"], capture_output=True, timeout=900)
R["pdf_mb"] = round(os.path.getsize(pdf) / 1e6, 2)
json.dump(R, open(f"{OUT}/riepilogo.json", "w"), ensure_ascii=False, indent=1)
print(json.dumps(R, ensure_ascii=False))
