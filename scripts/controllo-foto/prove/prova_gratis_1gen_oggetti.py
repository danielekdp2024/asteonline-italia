"""Prova gratis dell'1/1/2027 sera («COPRIRE L'OGGETTO INTERO», punto 7): rifà la correzione con i rilevatori nuovi di
veicoli e foto appese (oggetti.py: Apple Vision + OWLv2) su tutte le foto con errori di privacy dei giri 9, 10, 11 e 12
e su quelle da riguardare indicate da Daniele, con le risposte di Haiku già salvate (nessuna chiamata, spesa 0).
Tentativo 1 come nel giro (controllo del ritaglio o della foto); per 4619893/42819#1 il percorso della foto pulita
dagli allegati PVP (perizia/, stessa correzione locale). Per ogni foto: DOPO, cose fatte, coperture, problemi che la
rete di sicurezza trova già con le risposte salvate, secondi; e un foglio PRIMA|DOPO a grandezza piena da guardare.
Giro 10: nessun errore di privacy a occhio (niente da provare).

uso: python prova_gratis_1gen_oggetti.py <cartella_correzione_v4> <uscita>
"""
import json
import os
import sys
import time

sys.path.insert(0, sys.argv[1])
import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402
import correzione_v4 as V  # noqa: E402

BASE = os.path.expanduser("~/Library/Application Support/AsteControlloFoto/prova_difficili")
G12 = "prova12_giro12"
FOTO = [  # (giro, id, che cosa era scoperto)
    ("prova8_giro2", "4678296/38900", "giro 9: ritratto in bianco e nero in cornice"),
    (G12, "4681926/42710", "giro 11: cartello di agenzia; da riguardare: etichette della cassetta delle lettere"),
    (G12, "4681811/42753#1", "giro 11: due targhe non coperte"),
    (G12, "4681811/42749#1", "giro 12: targa dello scooter e dell'auto in fondo"),
    (G12, "4681811/42753#2", "giro 12: targhe dell'auto gialla, dell'auto grigia e zona targa dello scooter più vicino"),
    (G12, "4619893/42821#2", "giro 12: targa della Fiat bianca"),
    (G12, "4619893/42819#1", "giro 12: targhe di due auto nella foto pulita dagli allegati PVP"),
    (G12, "4681811/42750#1", "giro 12: piccolo ritratto fotografico in cornice"),
    (G12, "4681646/42668#1", "giro 12 (chat): tre foto appese e nome in cornice sopra lo scaffale"),
    (G12, "4681646/42666#2", "giro 12 (chat): foto accanto alla porta e foto sul frigorifero"),
    (G12, "4619893/42818#1", "da riguardare: auto in fondo"),
    (G12, "4619893/42818#2", "da riguardare: auto in fondo"),
    (G12, "4681811/42755#2", "da riguardare: scooter dietro il cancello"),
]
if os.environ.get("PARTE"):               # PARTE=k/n: solo le foto k, k+n, k+2n... (prove in parallelo)
    k, n = map(int, os.environ["PARTE"].split("/"))
    FOTO = FOTO[k::n]
if os.environ.get("SOLO"):
    FOTO = [f for f in FOTO if f[1] in os.environ["SOLO"].split(",")]
OUT = sys.argv[2]
os.makedirs(OUT, exist_ok=True)
VUOTO = {"tipo": "foto", "marchi": [], "persone": [], "targhe": [], "nomi": [], "cartelli": []}

righe = []
for g, i, cosa in FOTO:
    cart = f"{BASE}/{g}"
    E = {d["id"]: d.get("esito") for d in V.leggi_jsonl(f"{cart}/controllo_ritagli.jsonl")}
    E.update({d["id"]: d.get("esito") for d in V.leggi_jsonl(f"{cart}/controllo_prima.jsonl") if d["id"] not in E})
    perizia = i == "4619893/42819#1"
    if perizia:
        a = V.C.carica(f"{cart}/perizia/{V.nome_f(i)}.jpg")
        e = VUOTO
    else:
        a = V.C.carica(f"{cart}/ritagli/{V.nome_f(i)}.jpg" if "#" in i else f"{cart}/prima/{V.nome_f(i)}.jpg")
        e = E.get(i)
    t = time.time()
    r = {"giro": g, "id": i, "cosa": cosa}
    try:
        H, W = a.shape[:2]
        loc = V.R.rileva(a, V.escludi_volti(e, H, W))
        loc["oggetti"] = V.O.rileva(a, cache=f"{OUT}/oggetti", chiave=i)
        sf = {"visi": [], "targhe": [], "cartelli": []}
        b, fatto, copie, zone = V.correggi(a, e, locali=loc, sfocati=sf)
        cop = V.copertura(a.shape, sf, zone)
        zm = lambda k: V.millesimi(sf.get(k, []), H, W)
        r.update(fatto=fatto, copertura=cop, oggetti={k: len(loc["oggetti"][k]) for k in ("veicoli", "appese", "targhette")},
                 problemi_rete=[p for p in V.problemi(e, None, None, zm("visi"), None, None, 0, zm("targhe"), zm("cartelli"),
                                                      zm("veicoli"), zm("appese"), cop)
                                if p.startswith(("veicolo", "coperture", "ritratto", "targa visibile", "cartello"))]
                 + V.scartati_scoperti(loc["oggetti"], sf, zone),
                 scartati=loc["oggetti"].get("scartati", []), zone={k: [list(map(int, z)) for z in v] for k, v in sf.items()})
    except (V.C.VisionErrore, V.O.OggettiErrore) as err:
        r.update(errore=str(err), stato="da_guardare")
        b = a
    r["s"] = round(time.time() - t, 1)
    Image.fromarray(b).save(f"{OUT}/{V.nome_f(i)}_dopo.jpg", quality=92)
    # PRIMA|DOPO a grandezza piena, una sopra l'altra se la foto è larga
    pa, pb = Image.fromarray(a), Image.fromarray(b)
    if W >= H:
        c = Image.new("RGB", (W, 2 * H + 10), "white"); c.paste(pa, (0, 0)); c.paste(pb, (0, H + 10))
    else:
        c = Image.new("RGB", (2 * W + 10, H), "white"); c.paste(pa, (0, 0)); c.paste(pb, (W + 10, 0))
    c.save(f"{OUT}/{V.nome_f(i)}_prima_dopo.jpg", quality=92)
    righe.append(r)
    print(json.dumps(r, ensure_ascii=False)[:400], flush=True)
json.dump(righe, open(f"{OUT}/esito{os.environ.get('PARTE', '').replace('/', '_')}.json", "w"), indent=1, ensure_ascii=False)
print("secondi medi:", round(sum(x["s"] for x in righe) / max(1, len(righe)), 1))
