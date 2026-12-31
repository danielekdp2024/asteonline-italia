"""Prova gratis del 31/12 sera (viso di 8714, targa a metà di 4666744, foto appese): rifà la correzione con TUTTE le
risposte di Haiku già salvate nei sette giri (nessuna chiamata), tentativo 1, 2 e 3 come nel giro (le persone dei
ricontrolli del DOPO segnate dal_dopo), e controlla in automatico:
  - 4664139/8714: la testa vera (x 229-242, y 75-90 su 250x187) è coperta in un tentativo di ogni giro e la persona
    non resta mai «non toccata»; «viso coperto» solo se la testa è coperta davvero;
  - 4666744/30687 (foto 6): la targa intera dell'auto bianca (x 3160-3345, y 2565-2615) è sfocata almeno al 95%
    già al primo tentativo;
  - persone di spalle o con il viso già coperto (campo nuovo di_spalle, risposte di esempio): non si toccano;
  - 4659004/1773, 4647431/7892, 4664747/27702, 4637499/16468: non restano ferme solo per la sagoma (almeno un
    tentativo senza «viso non verificato»); i visi coperti senza Apple Vision vanno al ricontrollo ingrandito, i
    ritagli PRIMA/DOPO si salvano per guardarli a occhio.
Il campo di_spalle non c'è nelle risposte salvate: si usano le risposte di esempio di DI_SPALLE (guardate a occhio);
per le altre persone vale false (campo assente).

uso: python prova_gratis_31dic_sera.py <cartella_correzione_v4> <uscita>
"""
import json
import os
import sys

sys.path.insert(0, sys.argv[1])
import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402
import correzione_v4 as V  # noqa: E402

BASE = os.path.expanduser("~/Library/Application Support/AsteControlloFoto/prova_difficili")
GIRI = ["prova3_giro1", "prova3_giro2", "prova5_giro3", "prova6_giro1", "prova6_giro2", "prova7_giro1", "prova7_giro2"]
TESTA_8714 = (229, 75, 242, 90)
TARGA_30687 = (3160, 2565, 185, 50)
FERME_PER_SAGOMA = ["4659004/1773", "4647431/7892", "4664747/27702", "4637499/16468"]
# risposte di esempio per il campo nuovo (persone vere date «non riconoscibili, sicuro» nei sette giri, guardate a occhio)
DI_SPALLE = {"4667420/16264": True,     # spalla e cappuccio del fotografo sul bordo, il viso non è nella foto
             "4664747/27702": True,     # persona già pixelata dal perito
             "4666744/30683": True,     # solo gambe e scarpe, la testa è fuori dall'inquadratura
             "4680433/41627": False,    # viso visibile sotto la data
             "4664139/8714": False,     # viso visibile (Daniele: si copre)
             "4681051/42142": False}    # persona di profilo dietro la pigna
SPALLE_FOTO = ["4664747/27702", "4666744/30683", "4667420/16264"]
FOTO = ["4664139/8714", "4666744/30687"] + FERME_PER_SAGOMA + [i for i in SPALLE_FOTO if i not in FERME_PER_SAGOMA]
if os.environ.get("SOLO"):                 # rilancio su alcune foto: SOLO=id1,id2
    FOTO = [i for i in FOTO if i in os.environ["SOLO"].split(",")]
OUT = sys.argv[2]
os.makedirs(OUT, exist_ok=True)


def copre(zone, H, W, k, gt):
    m = np.zeros((H, W), bool)
    for z in zone:
        m |= V.C.ellisse((H, W), z, k)
    x0, y0, x1, y1 = gt
    return float(m[y0:y1, x0:x1].mean())


def con_esempio(i, pp, dal_dopo=False):
    out = []
    for p in pp or []:
        q = dict(p)
        if (q.get("tipo") == "persona_vera" and not q.get("viso_riconoscibile") and q.get("sicuro") is not False
                and i in DI_SPALLE and "di_spalle" not in q):
            q["di_spalle"] = DI_SPALLE[i]
        if dal_dopo:
            q["dal_dopo"] = True
        out.append(q)
    return out


righe, errori = [], []
for g in GIRI:
    cart = f"{BASE}/{g}"
    E = {d["id"]: d.get("esito") for d in V.leggi_jsonl(f"{cart}/controllo_prima.jsonl")}
    ric = [{d["id"]: d.get("esito") for d in V.leggi_jsonl(f"{cart}/ricontrollo{k}.jsonl")} for k in (1, 2)]
    for i in FOTO:
        e = E.get(i)
        if not e:
            continue
        a = V.C.carica(f"{cart}/prima/{V.nome_f(i)}.jpg")
        H, W = a.shape[:2]
        testa_coperta, senza_sagoma_ok, targa_prima = False, False, None
        for n in (1, 2, 3):
            be = dict(e)
            be["persone"] = con_esempio(i, e.get("persone"))
            if n > 1:
                aggiunte = [rr.get(i) for rr in ric[:n - 1] if rr.get(i)]
                if len(aggiunte) < n - 1:
                    break
                for x in aggiunte:
                    for k in ("marchi", "targhe", "nomi"):
                        be[k] = (be.get(k) or []) + (x.get(k) or [])
                    be["persone"] = be["persone"] + con_esempio(i, x.get("persone"), dal_dopo=True)
            sf, info = {"visi": [], "targhe": []}, {}
            loc = V.R.rileva(a, V.escludi_volti(be, H, W))
            b, fatto, copie, zone = V.correggi(a, be, larga=(n > 1), locali=loc, sfocati=sf, info=info)
            nome = f"{g}_{V.nome_f(i)}_t{n}"
            Image.fromarray(b).save(f"{OUT}/{nome}.jpg", quality=92)
            senza = sf.get("senza_vision", [])
            teste = [t for t in senza if t]
            nv = sum(1 for t in senza if t is None)
            r = {"giro": g, "id": i, "tentativo": n, "fatto": fatto, "non_verificati": nv, "zoom_visi": len(teste)}
            for j, t in enumerate(teste):
                bx = [int(t[0]), int(t[1]), int(t[0] + t[2]), int(t[1] + t[3])]
                R = V._ritaglio(b, bx, 2.6, 0.15)
                V._salva_ingrandito(np.hstack([a[R[1]:R[3], R[0]:R[2]], b[R[1]:R[3], R[0]:R[2]]]),
                                    (0, 0, 2 * (R[2] - R[0]), R[3] - R[1]), f"{OUT}/{nome}_viso{j}.jpg")
            if i == "4664139/8714":
                q = copre(teste, H, W, 1.4 if n > 1 else 1.25, TESTA_8714) if teste else 0.0
                r["copertura_testa"] = round(q, 2)
                if any(f.startswith("viso coperto") for f in fatto) and q < 0.8:
                    errori.append(f"{g} {i} t{n}: scrive «viso coperto» ma la testa è coperta solo al {q:.0%}")
                testa_coperta |= q >= 0.8
            if i == "4666744/30687":
                zs = [(x, y, x + w, y + h) for x, y, w, h in sf["targhe"]]
                ok = bool(V.R.coperta(TARGA_30687, zs))
                r["targa_intera_sfocata"] = ok
                if n == 1:
                    targa_prima = ok
                x, y, w, h = TARGA_30687
                V._salva_ingrandito(np.hstack([a[y - 80:y + h + 80, x - 300:x + w + 120], b[y - 80:y + h + 80, x - 300:x + w + 120]]),
                                    (0, 0, 2 * (w + 420), h + 160), f"{OUT}/{nome}_targa.jpg")
            if i in SPALLE_FOTO:
                # la persona di spalle non si tocca: la correzione dei visi con e senza di lei dà la stessa foto (le
                # zone sfocate per ALTRE persone in dubbio nello stesso punto restano, regola del 30/12)
                sp = [p for p in be["persone"] if p.get("di_spalle") is True and not V.viso_ancora(p)]
                r["di_spalle"] = len(sp)
                if sp:
                    vl = loc.get("volti", [])
                    b1 = V.togli_persone(a, be, n > 1, [], vl)
                    b2 = V.togli_persone(a, dict(be, persone=[p for p in be["persone"] if p not in sp]), n > 1, [], vl)
                    if not np.array_equal(b1, b2):
                        errori.append(f"{g} {i} t{n}: persona di spalle toccata")
            if i in FERME_PER_SAGOMA and nv == 0:
                senza_sagoma_ok = True
            righe.append(r)
            print(json.dumps(r, ensure_ascii=False)[:300], flush=True)
            if i == "4664139/8714" and r.get("copertura_testa", 0) >= 0.8:
                break
        if i == "4664139/8714" and not testa_coperta:
            errori.append(f"{g} {i}: la testa non è coperta in nessun tentativo")
        if i == "4666744/30687" and targa_prima is False:
            errori.append(f"{g} {i}: targa intera non sfocata al primo tentativo")
        if i in FERME_PER_SAGOMA and not senza_sagoma_ok:
            errori.append(f"{g} {i}: «viso non verificato» (sagoma) in tutti i tentativi")
json.dump({"righe": righe, "errori": errori}, open(f"{OUT}/esito.json", "w"), indent=1, ensure_ascii=False)
print("\nERRORI:" if errori else "\nTUTTO GIUSTO", *errori, sep="\n")
