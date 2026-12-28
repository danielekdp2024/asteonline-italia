"""Foglio PRIMA / DOPO della prova di correzione automatica delle foto.
Uso: python foglio.py <cartella_prova> <cartella_uscita> [spesa_dollari]
Legge <cartella_prova>/esiti.jsonl, prima/, dopo/. Scrive PROVA_CORREZIONE_PRIMA_DOPO.pdf e riepilogo.json."""
import json, os, sys, html, subprocess, collections
from PIL import Image

C, OUT = sys.argv[1:3]
SPESA = float(sys.argv[3]) if len(sys.argv) > 3 else 0.0
SITO = "https://www.asteonlineitalia.it/#asta/"
E = [json.loads(l) for l in open(f"{C}/esiti.jsonl")]
OCCHIO = json.load(open(f"{C}/occhio.json")) if os.path.exists(f"{C}/occhio.json") else {}   # controllo a occhio, foto per foto
os.makedirs(f"{C}/foglio", exist_ok=True)


def ridotta(p, nome):
    q = f"{C}/foglio/{nome}"
    im = Image.open(p).convert("RGB")
    im.thumbnail((1100, 1100))
    im.save(q, quality=85)
    return q


GRUPPI = {"persone": "Persone", "targhe": "Targhe", "marchi": "Filigrane e marchi"}
ESITI = {"corretta": "corretta", "fermata": "FERMATA (da guardare a mano)", "intatta": "lasciata intatta"}
COLORE = {"corretta": "#0a7d32", "fermata": "#c00", "intatta": "#555"}


def riga(e):
    nome = e["id"].replace("/", "_")
    pr = ridotta(f"{C}/prima/{nome}.jpg", f"{nome}_p.jpg")
    do = f"{C}/dopo/{nome}.jpg"
    dopo = (f'<img src="file://{html.escape(ridotta(do, nome + "_d.jpg"))}">' if os.path.exists(do)
            else '<div class="vuoto">foto non toccata</div>')
    rip = " · ripiego sulla sfocatura" if e.get("ripieghi") else ""
    if e["esito"] == "fermata" and "PBG" in (e.get("nota_haiku") or ""):
        e["motivi"] = e["motivi"] + ["filigrana PBG semitrasparente ripetuta su tutta la foto: l'OCR non la legge e LaMa dovrebbe "
                                     "ricostruire mezza foto; serve la sottrazione del modello (come per Fallco), non ancora fatta"]
    return (f'<div class="r"><div class="h"><b>Asta {e["asta"]}</b> · foto {e["n"]} · {"ONLINE" if e.get("online") else "non online"}'
            f' · vendita {str(e.get("vendita", ""))[:10]} · <span style="color:{COLORE[e["esito"]]}"><b>{ESITI[e["esito"]]}</b></span>{rip}'
            f' · {e["s"]} s<br>Cosa e perché: {html.escape("; ".join(e["motivi"]))}'
            f'{"<br><b style=color:#c00>Controllo " + html.escape(OCCHIO[e["id"]]) + "</b>" if e["id"] in OCCHIO else ""}'
            f'{"<br>Segnalazione di Haiku: " + html.escape(e["nota_haiku"]) if e.get("nota_haiku") else ""}<br>'
            f'<a href="{e["drive_link"]}">foto originale</a> · <a href="{SITO}{e["asta"]}">scheda sul sito</a></div>'
            f'<div class="d"><div><div class="et">PRIMA</div><img src="file://{html.escape(pr)}"></div>'
            f'<div><div class="et">DOPO</div>{dopo}</div></div></div>')


n = collections.Counter(e["esito"] for e in E)
rip = sum(1 for e in E if e.get("ripieghi"))
tempo = sum(e["s"] for e in E) / len(E)
tempo_c = [e["s"] for e in E if e["esito"] == "corretta"]
per_gruppo = {g: dict(collections.Counter(e["esito"] for e in E if e["gruppo"] == g)) for g in GRUPPI}
R = {"foto": len(E), "corrette": n["corretta"], "ripiegate_su_sfocatura": rip, "fermate": n["fermata"], "intatte": n["intatta"],
     "secondi_medi_per_foto": round(tempo, 1), "secondi_medi_per_foto_corretta": round(sum(tempo_c) / max(1, len(tempo_c)), 1),
     "spesa_api_dollari": SPESA,
     "corrette_ma_da_sistemare_a_occhio": sum(1 for e in E if e["esito"] == "corretta" and e["id"] in OCCHIO), "per_gruppo": per_gruppo}
json.dump(R, open(f"{OUT}/riepilogo.json", "w"), ensure_ascii=False, indent=1)

CSS = """<style>@page{size:A4;margin:10mm} body{font-family:Helvetica,Arial;color:#111;font-size:10px}
h1{font-size:18px;margin:0 0 4px} h2{font-size:15px;margin:14px 0 6px;color:#036;break-after:avoid} p{margin:2px 0 8px;font-size:11px}
.r{break-inside:avoid;border-top:1px solid #bbb;padding:6px 0 8px} .h{margin-bottom:4px;line-height:1.35}
.d{display:flex;gap:6px} .d>div{width:50%} .d img{width:100%;max-height:118mm;object-fit:contain;background:#eee}
.et{font-weight:bold;font-size:10px;color:#444} .vuoto{height:60mm;background:#f3f3f3;display:flex;align-items:center;justify-content:center;color:#777}
table{border-collapse:collapse;font-size:11px} td,th{border:1px solid #ccc;padding:3px 8px;text-align:left} a{color:#05c}</style>"""
h = f"<html><head><meta charset='utf-8'>{CSS}</head><body><h1>Prova di correzione automatica delle foto: PRIMA / DOPO</h1>"
h += ("<p>67 foto scelte tra quelle segnalate da Haiku: persone online, targhe online, filigrane di portali diversi. "
      "Haiku ha solo scelto le foto: la correzione decide da quello che Apple Vision e l'OCR trovano sulla foto. "
      "Tutto in locale sul Mac mini (Apple Vision, LaMa, OCR di macOS). Nessuna foto è andata online né è stata sostituita.</p>")
h += "<table><tr><th></th><th>corrette</th><th>fermate</th><th>intatte</th></tr>"
for g, t in GRUPPI.items():
    c = per_gruppo[g]
    h += f"<tr><td>{t}</td><td>{c.get('corretta', 0)}</td><td>{c.get('fermata', 0)}</td><td>{c.get('intatta', 0)}</td></tr>"
h += (f"<tr><th>Totale {len(E)}</th><th>{n['corretta']}</th><th>{n['fermata']}</th><th>{n['intatta']}</th></tr></table>"
      f"<p>Ripiegate sulla sfocatura (LaMa non bastava): {rip}. Tempo medio: {tempo:.1f} s a foto, {R['secondi_medi_per_foto_corretta']} s "
      f"per quelle corrette. Spesa API: {SPESA:.4f} $.</p>"
      f"<p><b style='color:#c00'>Controllo a occhio: {R['corrette_ma_da_sistemare_a_occhio']} delle {n['corretta']} «corrette» "
      f"hanno ancora un problema (scritto in rosso sotto la foto). Il ricontrollo automatico non basta per le filigrane.</b></p>")
ORD = {"fermata": 0, "corretta": 1, "intatta": 2}
for g, t in GRUPPI.items():
    v = sorted([e for e in E if e["gruppo"] == g], key=lambda e: (ORD[e["esito"]], str(e.get("vendita", ""))))
    h += f"<h2>{t} ({len(v)})</h2>" + "".join(riga(e) for e in v)
h += "</body></html>"
hp = f"{C}/foglio/foglio.html"
open(hp, "w").write(h)
subprocess.run(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", "--disable-gpu", "--allow-file-access-from-files",
                "--no-pdf-header-footer", f"--print-to-pdf={OUT}/PROVA_CORREZIONE_PRIMA_DOPO.pdf", f"file://{hp}"], capture_output=True, timeout=600)
print(json.dumps(R, ensure_ascii=False))
