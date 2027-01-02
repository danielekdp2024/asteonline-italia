"""Prova gratis del 1/1/2027, regole delle 22:23 («VEICOLI: SOLO LA TARGA LEGGIBILE», punto 9). Nessuna chiamata: si usano
le risposte di Haiku già salvate dei giri 9 e 12. Per ogni foto si rifanno il tentativo 1 (controllo del ritaglio o della
foto) e, se c'è il ricontrollo 1 salvato, il tentativo 2 con le persone viste nel ricontrollo (come correggi_fase).
4619893/42819#1 segue il percorso della foto pulita dagli allegati PVP (perizia/). Salva DOPO1, DOPO2, fatto, zone e
avvisi, e il foglio PRIMA|DOPO a grandezza piena.
uso: python prova_gratis_1gen_2223.py <cartella_correzione_v4> <uscita>"""
import json
import os
import sys
import time

sys.path.insert(0, sys.argv[1])
from PIL import Image  # noqa: E402
import correzione_v4 as V  # noqa: E402

BASE = os.path.expanduser("~/Library/Application Support/AsteControlloFoto/prova_difficili")
G12, G9 = "prova12_giro12", "prova8_giro2"
FOTO = [  # (giro, id, risultato atteso, punto 9 del messaggio)
    (G9, "4678296/38900", "coperto il ritratto; restano il manifesto a destra e la finestra"),
    (G12, "4681811/42750#1", "coperto solo il ritrattino vicino alla finestra; restano il quadro a destra e l'armadio"),
    (G12, "4619893/42821#2", "nessun intervento"),
    (G12, "4619893/42819#1", "nessun intervento (foto pulita dagli allegati PVP)"),
    (G12, "4681811/42755#2", "nessun intervento"),
    (G12, "4681811/42749#1", "solo le targhe dei primi tre scooter"),
    (G12, "4681811/42753#2", "coperta solo la targa dell'auto scura; quella del SUV bianco resta (non si legge; Daniele 2/1)"),
    (G12, "4681618/42768#2", "nessun intervento (testa già coperta dal perito)"),
    (G12, "4681666/42853", "nessun intervento (targa già coperta)"),
    (G12, "4619893/42814#1", "nessun intervento (statuetta)"),
    (G12, "4681812/42805", "nessun intervento (riflesso senza viso)"),
    (G12, "4681926/42710", "cartelli, nomi e cassetta con etichetta coperti"),
    (G12, "4681646/42666#2", "nome e foto di persone (porta, frigorifero) coperti"),
    (G12, "4681646/42668#1", "foto di persone e nome in cornice coperti"),
    (G12, "4681811/42753#1", "solo targhe leggibili"),
    (G12, "4619893/42818#1", "solo targhe leggibili"),
    (G12, "4619893/42818#2", "solo targhe leggibili"),
]
if os.environ.get("PARTE"):
    k, n = map(int, os.environ["PARTE"].split("/"))
    FOTO = FOTO[k::n]
if os.environ.get("SOLO"):
    FOTO = [f for f in FOTO if f[1] in os.environ["SOLO"].split(",")]
OUT = sys.argv[2]
os.makedirs(OUT, exist_ok=True)
VUOTO = {"tipo": "foto", "marchi": [], "persone": [], "targhe": [], "nomi": [], "cartelli": []}


def tentativo(a, e, larga, cache_id):
    H, W = a.shape[:2]
    loc = V.rileva_una_volta(a, V.escludi_volti(e, H, W), f"{OUT}/locali", cache_id)
    loc["oggetti"] = V.O.rileva(a, cache=f"{OUT}/oggetti", chiave=cache_id)
    sf = {"visi": [], "targhe": [], "cartelli": []}
    b, fatto, copie, zone = V.correggi(a, e, larga=larga, locali=loc, sfocati=sf)
    return b, {"fatto": fatto, "copertura": V.copertura(a.shape, sf, zone),
               "avvisi": V.scartati_scoperti(loc["oggetti"], sf, zone) + sf.get("avvisi", []),
               "zone": {k: [list(map(int, z)) for z in v] for k, v in sf.items() if k not in ("avvisi", "senza_vision") and v},
               "zone_marchi": [list(map(int, z)) for z in zone],
               "oggetti": {k: len(loc["oggetti"][k]) for k in ("veicoli", "appese", "targhette")}}


righe = []
for g, i, atteso in FOTO:
    cart = f"{BASE}/{g}"
    E = {d["id"]: d.get("esito") for d in V.leggi_jsonl(f"{cart}/controllo_ritagli.jsonl")}
    E.update({d["id"]: d.get("esito") for d in V.leggi_jsonl(f"{cart}/controllo_prima.jsonl") if d["id"] not in E})
    R1 = {d["id"]: d.get("esito") for d in V.leggi_jsonl(f"{cart}/ricontrollo1.jsonl")}
    perizia = i == "4619893/42819#1"
    if perizia:
        a = V.C.carica(f"{cart}/perizia/{V.nome_f(i)}.jpg")
        e = dict(VUOTO)
    else:
        a = V.C.carica(f"{cart}/ritagli/{V.nome_f(i)}.jpg" if "#" in i else f"{cart}/prima/{V.nome_f(i)}.jpg")
        e = json.loads(json.dumps(E.get(i)))
    r = {"giro": g, "id": i, "atteso": atteso}
    t = time.time()
    try:
        b1, r["t1"] = tentativo(a, e, False, i)
        r["s1"] = round(time.time() - t, 1)
        b = b1
        x = None if perizia else R1.get(i)
        if x:
            e2 = json.loads(json.dumps(e))
            x = V.annota_persone(json.loads(json.dumps(x)))
            for k in ("marchi", "persone", "targhe", "nomi", "cartelli"):
                nuovi = x.get(k) or []
                if k == "persone":
                    nuovi = [dict(q, dal_dopo=True) for q in nuovi]
                e2[k] = (e2.get(k) or []) + nuovi
            t2 = time.time()
            b, r["t2"] = tentativo(a, e2, True, i)
            r["s2"] = round(time.time() - t2, 1)
            Image.fromarray(b1).save(f"{OUT}/{V.nome_f(i)}_dopo1.jpg", quality=92)
    except (V.C.VisionErrore, V.O.OggettiErrore) as err:
        r.update(errore=str(err))
        b = a
    r["s"] = round(time.time() - t, 1)
    Image.fromarray(b).save(f"{OUT}/{V.nome_f(i)}_dopo.jpg", quality=92)
    H, W = a.shape[:2]
    pa, pb = Image.fromarray(a), Image.fromarray(b)
    if W >= H:
        c = Image.new("RGB", (W, 2 * H + 10), "white"); c.paste(pa, (0, 0)); c.paste(pb, (0, H + 10))
    else:
        c = Image.new("RGB", (2 * W + 10, H), "white"); c.paste(pa, (0, 0)); c.paste(pb, (W + 10, 0))
    c.save(f"{OUT}/{V.nome_f(i)}_prima_dopo.jpg", quality=92)
    righe.append(r)
    print(i, "|", "; ".join(r.get("t1", {}).get("fatto", [])), "||", "; ".join(r.get("t2", {}).get("fatto", [])) if "t2" in r else "-",
          "| avvisi", r.get("t1", {}).get("avvisi"), r.get("t2", {}).get("avvisi") if "t2" in r else "", "|", r["s"], "s", flush=True)
json.dump(righe, open(f"{OUT}/esito{os.environ.get('PARTE', '').replace('/', '_')}.json", "w"), indent=1, ensure_ascii=False)
print("secondi medi (tentativo 1):", round(sum(x.get("s1", 0) for x in righe) / max(1, len(righe)), 1))
