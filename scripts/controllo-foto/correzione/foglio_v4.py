"""Foglio PRIMA / DOPO della correzione, versione 4 (regola sulle persone del 28/12 sera). PDF sotto i 9 MB.
Uso: python foglio_v4.py <cartella_prova> <cartella_uscita>
Variabili: TITOLO (titolo del foglio), NOME (nome del PDF), SOLO_CASI=1 (solo casi dubbi, corretti e fermati: le foto
approvate così come sono restano fuori dal foglio ma contano nel riepilogo).
Legge esiti.jsonl, spesa.json e il controllo a occhio facoltativo: occhio.json ({id: nota}: approvate SBAGLIATE) e
fermate.json ({id: nota}: foto buone FERMATE per niente). Scrive il PDF e riepilogo.json."""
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
FERMATE = json.load(open(f"{C}/fermate.json")) if os.path.exists(f"{C}/fermate.json") else {}
TITOLO = os.environ.get("TITOLO", "Correzione automatica delle foto, versione 4: PRIMA / DOPO")
NOME = os.environ.get("NOME", "PROVA_CORREZIONE_V4_PRIMA_DOPO.pdf")
SOLO_CASI = os.environ.get("SOLO_CASI") == "1"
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


def _jsonl(p):
    return [json.loads(l) for l in open(p)] if os.path.exists(p) else []


# Daniele, 31/12 sera (4666744 foto 6): sul foglio la targa a metà sembrava a posto. Accanto a ogni auto e persona il
# ritaglio ingrandito PRIMA/DOPO preso dalla foto a grandezza piena: riquadri di Haiku (controllo e ricontrolli) e
# zone sfocate di targhe e visi del tentativo che ha dato il DOPO.
LENTE = os.environ.get("LENTE", "1") == "1"
HAIKU = collections.defaultdict(list)
for f in ["controllo_prima.jsonl", "controllo_ritagli.jsonl"] + [f"ricontrollo{k}.jsonl" for k in (1, 2, 3)]:
    for d in _jsonl(f"{C}/{f}"):
        es = d.get("esito") or {}
        HAIKU[d["id"]] += [("auto", t.get("dove_targa")) for t in es.get("targhe", []) if t.get("dove_targa")]
        HAIKU[d["id"]] += [("persona", q.get("viso")) for q in es.get("persone", []) if q.get("viso")]
PASSI = {k: {d["id"]: d for d in _jsonl(f"{C}/passo{k}.jsonl")} for k in (1, 2, 3)}


def _zone_lente(i, do):
    zz = list(HAIKU.get(i, []))
    if do and "/dopo" in do:
        k = int(do.split("/dopo")[1][0])
        p = PASSI.get(k, {}).get(i) or {}
        zz += [("auto", z) for z in p.get("zone_targhe", [])] + [("persona", z) for z in p.get("zone_visi", [])]
    out = []
    for t, z in zz:
        z = [max(0, min(1000, v)) for v in z]
        if z[2] <= z[0] or z[3] <= z[1]:
            continue
        cx, cy = (z[0] + z[2]) / 2, (z[1] + z[3]) / 2
        if any(t == t2 and abs(cx - (o[0] + o[2]) / 2) < max(o[2] - o[0], 20) and abs(cy - (o[1] + o[3]) / 2) < max(o[3] - o[1], 20) for t2, o in out):
            continue
        out.append((t, z))
    return out


def lente(i, pr, do):
    if not LENTE or not pr or not os.path.exists(pr):
        return ""
    zz = _zone_lente(i, do)
    if not zz:
        return ""
    a = Image.open(pr).convert("RGB")
    b = Image.open(do).convert("RGB") if do and os.path.exists(do) else a
    W, H = a.size
    pezzi = []
    for j, (t, z) in enumerate(zz):
        w, h = (z[2] - z[0]) * W / 1000, (z[3] - z[1]) * H / 1000
        k = 2.2 if t == "auto" else 1.8
        m = max(w, h) * (k - 1) / 2 + 0.02 * max(W, H)
        box = (int(max(0, z[0] * W / 1000 - m)), int(max(0, z[1] * H / 1000 - m)),
               int(min(W, z[2] * W / 1000 + m)), int(min(H, z[3] * H / 1000 + m)))
        if box[2] - box[0] < 4 or box[3] - box[1] < 4:
            continue
        ca, cb = a.crop(box), b.crop(box)
        lato = 300
        f = lato / max(ca.size)
        ca = ca.resize((max(1, int(ca.width * f)), max(1, int(ca.height * f))))
        cb = cb.resize(ca.size)
        im = Image.new("RGB", (ca.width * 2 + 4, ca.height), "white")
        im.paste(ca, (0, 0))
        im.paste(cb, (ca.width + 4, 0))
        q = f"{C}/foglio/{nome_f(i)}_lente{j}.jpg"
        im.save(q, quality=80)
        pezzi.append(f'<div class="l"><div class="et">{t} {j + 1}: PRIMA | DOPO (foto piena)</div><img src="file://{html.escape(q)}"></div>')
    return '<div class="ls">' + "".join(pezzi) + "</div>" if pezzi else ""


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
    fermata = FERMATE.get(i)
    testa = (f'<b>{"ritaglio " + i.split("#")[1] if sotto else "Asta " + str(e["asta"]) + " · foto " + str(e["n"])}</b>'
             + ("" if sotto else f' · {e.get("categoria") or ("ONLINE" if e.get("online") else "non online")}')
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
        righe.append(f'<b style="color:#c00">Controllo a occhio, approvata SBAGLIATA: {html.escape(occhio)}</b>')
    if fermata:
        righe.append(f'<b style="color:#a60">Controllo a occhio, fermata PER NIENTE: {html.escape(fermata)}</b>')
    if not sotto:
        righe.append(f'<a href="{e.get("drive_link") or "https://drive.google.com/file/d/" + str(e.get("drive_file_id")) + "/view"}">foto originale</a> · <a href="{SITO}{e["asta"]}">scheda sul sito</a>')
    return (f'<div class="r"><div class="h">{"<br>".join(righe)}</div><div class="d">'
            f'<div><div class="et">PRIMA</div>{img(pr, nome_f(i) + "_p.jpg")}</div>'
            f'<div><div class="et">DOPO</div>{img(do, nome_f(i) + "_d.jpg") if do else ("<div class=vuoto>uguale al PRIMA: nulla da correggere, si pubblica così</div>" if stato(e) == "approvata" else "<div class=vuoto>nessuna copia pubblicabile</div>")}</div>'
            f"</div>{lente(i, pr, do)}</div>")


def foto(e):
    if e.get("figli"):
        h = blocco_testa(e)
        return h + "".join(blocco(e, f) for f in e["figli"])
    return blocco(e)


def blocco_testa(e):
    t, col = STATI.get(stato(e), (stato(e), "#000"))
    return (f'<div class="r"><div class="h"><b>Asta {e["asta"]} · foto {e["n"]}</b> · {e.get("categoria") or ("ONLINE" if e.get("online") else "non online")} · '
            f'<span style="color:{col}"><b>{t}</b></span> · pagina con più foto: {html.escape("; ".join(e.get("fatto", [])))}'
            + (f' (raddrizzata: {e["raddrizzata"]})' if e.get("raddrizzata") else "")
            + f'<br><a href="{e.get("drive_link") or "https://drive.google.com/file/d/" + str(e.get("drive_file_id")) + "/view"}">foto originale</a> · <a href="{SITO}{e["asta"]}">scheda sul sito</a></div>'
            f'<div class="d"><div><div class="et">PAGINA ORIGINALE</div>{img(f"{C}/prima/{nome_f(e["id"])}.jpg", nome_f(e["id"]) + "_p.jpg")}</div><div></div></div></div>')


n = collections.Counter(stato(e) for e in E)
GRUPPI = sorted({e["gruppo"] for e in E})
gr = {g: collections.Counter(stato(e) for e in E if e["gruppo"] == g) for g in GRUPPI}


def toccata(e):
    """Corretta (c'è un DOPO), fermata o dubbia: le sole che finiscono nel foglio con SOLO_CASI."""
    return (stato(e) != "approvata" or e.get("dopo") or any(f.get("dopo") or f["stato"] != "approvata" for f in e.get("figli", []))
            or e["id"] in OCCHIO or e["id"] in FERMATE)
tempi = [e.get("s") for e in E if e.get("s")]
fig = [f for e in E for f in e.get("figli", [])]
R = {"foto": len(E), "per_stato": dict(n), "per_gruppo": {g: dict(c) for g, c in gr.items()},
     "ritagli_di_pagine": len(fig), "ritagli_approvati": sum(1 for f in fig if f["stato"] == "approvata"),
     "uguali_riusate": sum(1 for e in E if e["stato"] == "uguale"),
     "secondi_medi_per_foto_lavorata": round(sum(tempi) / max(1, len(tempi)), 1),
     "spesa_api_dollari": round(SPESA["dollari"], 4), "chiamate_haiku": SPESA["chiamate"],
     "approvate_ma_sbagliate_a_occhio": sum(1 for e in E if stato(e) == "approvata" and e["id"] in OCCHIO),
     "fermate_per_niente_a_occhio": sum(1 for e in E if stato(e) != "approvata" and e["id"] in FERMATE),
     "approvate": n.get("approvata", 0), "fermate": len(E) - n.get("approvata", 0),
     "approvate_cosi_come_sono": sum(1 for e in E if not toccata(e))}
json.dump(R, open(f"{OUT}/riepilogo.json", "w"), ensure_ascii=False, indent=1)

CSS = """<style>@page{size:A4;margin:9mm} body{font-family:Helvetica,Arial;color:#111;font-size:9.5px}
h1{font-size:17px;margin:0 0 4px} h2{font-size:14px;margin:12px 0 5px;color:#036;break-after:avoid} p{margin:2px 0 7px;font-size:10.5px}
.r{break-inside:avoid;border-top:1px solid #bbb;padding:5px 0 7px} .h{margin-bottom:4px;line-height:1.35}
.d{display:flex;gap:6px} .d>div{width:50%} .d img{width:100%;max-height:92mm;object-fit:contain;background:#eee}
.et{font-weight:bold;font-size:9px;color:#444} .ls{display:flex;flex-wrap:wrap;gap:5px;margin-top:4px}
.l img{width:88mm;object-fit:contain;background:#eee} .vuoto{height:40mm;background:#f3f3f3;display:flex;align-items:center;justify-content:center;color:#777}
table{border-collapse:collapse;font-size:10.5px} td,th{border:1px solid #ccc;padding:3px 7px;text-align:left} a{color:#05c}</style>"""
h = f"<html><head><meta charset='utf-8'>{CSS}</head><body><h1>{html.escape(TITOLO)}</h1>"
h += ("<p>Percorso: controllo con Haiku → secondo controllo del viso su un ritaglio ingrandito (si copre solo un viso "
      "riconoscibile di una persona vera, il corpo resta) → correzione in locale (modelli dei marchi, scritte per luce e colore, "
      "LaMa solo per filigrane, loghi e scritte, OCR del Mac per targhe e nomi) → ricontrollo del DOPO con Haiku, con la zona "
      "del marchio ingrandita PRIMA/DOPO e con la ricerca del modello del marchio → secondo tentativo più largo → stessa foto "
      "pulita negli allegati PVP → «da guardare». Nessuna foto è andata online né è stata sostituita. <b>In cima i casi non "
      "riusciti e gli errori trovati a occhio.</b>"
      + (f" Nel foglio solo i casi dubbi, corretti e fermati: {R['approvate_cosi_come_sono']} foto approvate così come sono "
         "(nulla da correggere) non sono stampate." if SOLO_CASI else "") + "</p>")
h += "<table><tr><th></th><th>approvate</th><th>da guardare</th><th>escluse</th></tr>"
for g in GRUPPI:
    c = gr[g]
    t = {"persone": "Persone", "targhe": "Targhe", "marchi": "Filigrane e marchi"}.get(g, g)
    h += f"<tr><td>{t}</td><td>{c.get('approvata', 0)}</td><td>{c.get('da_guardare', 0)}</td><td>{c.get('esclusa', 0)}</td></tr>"
h += (f"<tr><th>Totale {len(E)}</th><th>{n.get('approvata', 0)}</th><th>{n.get('da_guardare', 0)}</th><th>{n.get('esclusa', 0)}</th></tr></table>"
      f"<p>Foto uguali corrette una volta e riusate: {R['uguali_riusate']}. Pagine ritagliate: {len(fig)} foto, di cui "
      f"{R['ritagli_approvati']} approvate. Tempo medio per foto lavorata: {R['secondi_medi_per_foto_lavorata']} s. "
      f"Spesa API: {R['spesa_api_dollari']:.4f} $ ({R['chiamate_haiku']} chiamate a Haiku, tetto 1 $).</p>")
if OCCHIO or FERMATE or os.path.exists(f"{C}/occhio.json"):
    a, f = R["approvate"], R["fermate"]
    h += (f"<p><b>Controllo a occhio di tutte le {len(E)} foto.</b> Approvate sbagliate: <b style='color:#c00'>"
          f"{R['approvate_ma_sbagliate_a_occhio']} su {a}</b> ({100 * R['approvate_ma_sbagliate_a_occhio'] / max(1, a):.1f}%, obiettivo "
          f"meno del 2%). Foto buone fermate per niente: <b style='color:#a60'>{R['fermate_per_niente_a_occhio']} su {len(E)}</b> "
          f"({100 * R['fermate_per_niente_a_occhio'] / max(1, len(E)):.1f}%, obiettivo meno del 5%).</p>")
ORD = {"da_guardare": 0, "approvata": 1, "esclusa": 2, "uguale": 3}
cattive = [e for e in E if stato(e) == "da_guardare" or e["id"] in OCCHIO or e["id"] in FERMATE]
h += f"<h2>Non riuscite, fermate o sbagliate a occhio ({len(cattive)})</h2>" + "".join(foto(e) for e in cattive)
for g in GRUPPI:
    t = {"persone": "Persone", "targhe": "Targhe", "marchi": "Filigrane e marchi"}.get(g, g)
    v = sorted([e for e in E if e["gruppo"] == g and e not in cattive and (toccata(e) or not SOLO_CASI)], key=lambda e: (ORD.get(stato(e), 9), e["id"]))
    if v:
        h += f"<h2>{html.escape(t)}: le altre ({len(v)})</h2>" + "".join(foto(e) for e in v)
h += "</body></html>"
hp = f"{C}/foglio/foglio.html"
open(hp, "w").write(h)
pdf = f"{OUT}/{NOME}"
subprocess.run(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", "--disable-gpu", "--allow-file-access-from-files",
                "--no-pdf-header-footer", f"--print-to-pdf={pdf}", f"file://{hp}"], capture_output=True, timeout=900)
R["pdf_mb"] = round(os.path.getsize(pdf) / 1e6, 2)
json.dump(R, open(f"{OUT}/riepilogo.json", "w"), ensure_ascii=False, indent=1)
print(json.dumps(R, ensure_ascii=False))
