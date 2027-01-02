"""Prova gratis del 2/1/2027, regole delle 09:12 («SI COPRONO SOLO VISI E TARGHE», punto 6). Nessuna chiamata: si usano
le risposte di Haiku già salvate.
  - tutte le foto del giro 12-bis (prova12bis_giro12): per ogni foto o ritaglio si rifà la correzione del tentativo con
    cui il 12-bis ha chiuso (stesse risposte unite come in correggi_fase, stessa larghezza), così la pulizia dei marchi
    è la stessa del 12-bis; poi il giudizio sul DOPO con tutte le risposte dei controlli e dei ricontrolli salvate
    (persone viste sul DOPO come «dal_dopo»), i rilevatori locali sul DOPO e, per i marchi, l'esito del 12-bis;
  - i 17 casi della prova del 1/1 (giri 9 e 12), allo stesso modo.
Salva DOPO, PRIMA|DOPO, esito.json (coperture, problemi, stato, secondi) e il PDF con tutte le foto che andrebbero online.
uso: python prova_gratis_2gen_0912.py <cartella_correzione_v4> <uscita>"""
import json
import os
import re
import shutil
import sys
import time

sys.path.insert(0, sys.argv[1])
import numpy as np  # noqa: E402
from PIL import Image, ImageDraw  # noqa: E402
import correzione_v4 as V  # noqa: E402

BASE = os.path.expanduser("~/Library/Application Support/AsteControlloFoto/prova_difficili")
G12B, G12, G9 = "prova12bis_giro12", "prova12_giro12", "prova8_giro2"
CASI = [  # (giro, id, risultato atteso) - punto 6 del messaggio del 2/1 ore 09:12
    (G9, "4678296/38900", "solo i visi sopra la soglia"),
    (G12, "4681811/42750#1", "solo i visi sopra la soglia, altrimenti niente"),
    (G12, "4619893/42821#2", "nessuna copertura"),
    (G12, "4619893/42819#1", "nessuna copertura (foto pulita dagli allegati PVP)"),
    (G12, "4681811/42755#2", "nessuna copertura"),
    (G12, "4681811/42749#1", "solo le tre targhe"),
    (G12, "4681811/42753#2", "solo la targa dell'auto scura"),
    (G12, "4681618/42768#2", "nessuna copertura (testa già coperta dal perito)"),
    (G12, "4681666/42853", "nessuna copertura (targa già coperta)"),
    (G12, "4619893/42814#1", "nessuna copertura (statuetta)"),
    (G12, "4681812/42805", "nessuna copertura (riflesso senza viso)"),
    (G12, "4681926/42710", "nessuna copertura (cartelli, nomi e cassetta restano)"),
    (G12, "4681646/42666#2", "solo i visi sopra la soglia, altrimenti niente"),
    (G12, "4681646/42668#1", "solo i visi sopra la soglia, altrimenti niente"),
    (G12, "4681811/42753#1", "nessuna copertura, salvo una targa leggibile"),
    (G12, "4619893/42818#1", "nessuna copertura, salvo una targa leggibile"),
    (G12, "4619893/42818#2", "nessuna copertura, salvo una targa leggibile"),
]
ATTESI_12B = {
    "4681811/42749#1": "solo le tre targhe", "4681811/42753#2": "solo la targa dell'auto scura",
    "4681811/42759#1": "solo la targa del SUV, se si legge",
    **{i: "solo i visi sopra la soglia, altrimenti niente" for i in (
        "4681811/42752#1", "4681811/42756#1", "4681811/42756#2", "4681646/42666#2", "4681646/42667#1", "4681646/42668#1",
        "4681811/42750#1", "4681811/42751#1")},
}
MARCHI = re.compile(r"marchio|logo|traccia|filigrana|modello del marchio|vietata", re.I)
COPERTURE = re.compile(r"coperto|coperta|sfocat", re.I)
OUT = sys.argv[2]
os.makedirs(OUT, exist_ok=True)
VUOTO = {"tipo": "foto", "marchi": [], "persone": [], "targhe": [], "nomi": [], "cartelli": []}


def carica_giro(g):
    cart = f"{BASE}/{g}"
    E = {d["id"]: d.get("esito") for d in V.leggi_jsonl(f"{cart}/controllo_prima.jsonl") + V.leggi_jsonl(f"{cart}/controllo_ritagli.jsonl")}
    RR = [{d["id"]: d.get("esito") for d in V.leggi_jsonl(f"{cart}/ricontrollo{k}.jsonl")} for k in (1, 2, 3)]
    ES = {}
    for d in V.leggi_jsonl(f"{cart}/esiti.jsonl"):
        ES[d["id"]] = d
        for f in d.get("figli") or []:
            ES[f["id"]] = f
    PP = [{d["id"]: d for d in V.leggi_jsonl(f"{cart}/passo{k}.jsonl")} for k in (1, 2, 3)]
    return cart, E, RR, ES, PP


def unisci(e, rr, i, n):
    """Risposte unite come in correggi_fase per il tentativo n (n=1: solo il controllo)."""
    base = json.loads(json.dumps(e))
    for kr, r in enumerate(rr[:n - 1], 1):
        x = r.get(i)
        if x:
            x = V.annota_persone(json.loads(json.dumps(x)))
            for k in ("marchi", "persone", "targhe", "nomi", "cartelli"):
                nuovi = x.get(k) or []
                if k == "persone":
                    nuovi = [dict(q, dal_dopo=True, _controllo=f"r{kr}") for q in nuovi]
                base[k] = (base.get(k) or []) + nuovi
    return base


def coperture_12b(fatto):
    """Coperture del 12-bis (dal resoconto del tentativo finale): tutto tranne la pulizia dei marchi."""
    return [f for f in fatto or [] if COPERTURE.search(f) and not MARCHI.search(f) and not f.startswith("persone non toccate")
            and "LaMa" not in f and "non coperta" not in f and "non toccata" not in f]


def una(g, dati, i, atteso=None):
    cart, E, RR, ES, PP = dati
    es = ES.get(i) or {}
    r = {"giro": g, "id": i, "atteso": atteso, "prima_stato": es.get("stato"), "prima_problemi": es.get("problemi", []),
         "prima_coperture": coperture_12b(es.get("fatto")), "prima_s": es.get("s")}
    e = E.get(i)
    fermo = es.get("stato") in ("uguale", "esclusa") or any(
        "ritaglio automatico non riuscito" in x or "verso della foto dubbio" in x for x in es.get("problemi", []))
    if fermo:        # doppioni, planimetrie, mappe, pagine non ritagliate: come nel 12-bis, nessuna correzione
        r.update(stato=es.get("stato"), problemi=es.get("problemi", []), coperture=[], salta=True)
        return r, None, None
    perizia = (es.get("dopo") or "").startswith("perizia/")
    if e is None and not perizia:
        r.update(stato=es.get("stato"), problemi=es.get("problemi", []), coperture=[], salta=True)
        return r, None, None
    n = max(1, int(es.get("tentativi") or 1))
    if perizia:
        a = V.C.carica(f"{cart}/perizia/{V.nome_f(i)}.jpg")
        base, n = dict(VUOTO), 1
    else:
        p = f"{cart}/ritagli/{V.nome_f(i)}.jpg" if "#" in i else f"{cart}/prima/{V.nome_f(i)}.jpg"
        a = V.C.carica(p)
        base = unisci(e, RR, i, n)
    H, W = a.shape[:2]
    t = time.time()
    try:
        esc = V.escludi_volti(base, H, W)
        loc = V.rileva_una_volta(a, esc, f"{OUT}/locali", f"{g}_{i}")
        loc["oggetti"] = V.O.rileva(a, cache=f"{OUT}/oggetti", chiave=f"{g}_{i}")
        sf = {"visi": [], "targhe": [], "cartelli": []}
        b, fatto, copie, zone = V.correggi(a, base, larga=(n > 1), locali=loc, sfocati=sf)
        loc_dopo = V.R.rileva(b, esc, gia_sfocate=sf["targhe"]) if not np.array_equal(a, b) else loc
        loc_dopo = V.filtra_dopo(loc, loc_dopo, sf["targhe"], base, (H, W))
    except (V.C.VisionErrore, V.O.OggettiErrore) as err:
        r.update(stato="da_guardare", problemi=[f"rilevatore in errore: {err}"], coperture=[], s=round(time.time() - t, 1))
        return r, a, a
    r["s"] = round(time.time() - t, 1)
    # giudizio: tutto quello che controlli e ricontrolli hanno visto (persone del DOPO come dal_dopo); marchi dal 12-bis
    giud = unisci(e or VUOTO, RR, i, 4) if not perizia else dict(VUOTO)
    giud["marchi"], giud["zoom_marchi"] = [], []
    for rr in RR:        # il tipo (foto, pagina, Google, mappa) come lo vede l'ultimo ricontrollo del DOPO
        if (rr.get(i) or {}).get("tipo"):
            giud["tipo"] = rr[i]["tipo"]
    # 2/1/2027 sera: le risposte salvate vengono dalla foto ORIGINALE o dal DOPO di un giro vecchio. Un viso che in
    # questa prova cade su una zona sfocata adesso (riquadro di Haiku col centro nella zona allargata di metà) è coperto:
    # nel giro vero lo giudica il ricontrollo del DOPO nuovo. Si conta a parte e si guarda a occhio nel PDF.
    zv = [[z[0] - (z[2] - z[0]) / 2, z[1] - (z[3] - z[1]) / 2, z[2] + (z[2] - z[0]) / 2, z[3] + (z[3] - z[1]) / 2]
          for z in V.millesimi(sf["visi"], H, W)]
    tutte = giud.get("persone") or []
    giud["persone"] = [q for q in tutte if not V.gia_sfocato(q.get("viso"), zv)]
    r["visi_coperti_nel_giudizio"] = len(tutte) - len(giud["persone"])
    passo = {"zone_visi": V.millesimi(sf["visi"], H, W), "zone_targhe": V.millesimi(sf["targhe"], H, W),
             "visi_non_verificati": sum(1 for x in sf.get("senza_vision", []) if x is None),
             "copertura": V.copertura(a.shape, sf, zone), "locali_dopo": loc_dopo,
             "visi_perito": V.millesimi(sf.get("perito", []), H, W), "visi_lasciati": V.millesimi(sf.get("lasciati", []), H, W),
             "forma": [H, W], "scartati_scoperti": sf.get("avvisi", [])}
    pr = V.problemi_passo(giud, passo)
    pr += [x for x in es.get("problemi", []) if MARCHI.search(x)]          # marchi: come nel 12-bis (stessa pulizia)
    # 2/1/2027 sera (punto 5): come esiti() del programma. Esclusa se la pagina intera lo è; se un controllo qualsiasi
    # la dà Google, mappa o planimetria e il ricontrollo dice foto, si guarda con il motivo; i motivi del 12-bis che
    # la prova non ricalcola (ritaglio troppo piccolo) restano
    if es.get("stato") == "esclusa":
        r.update(stato="esclusa")
    tipi = sorted({x.get("tipo") for x in [e] + [rr.get(i) for rr in RR] if x and x.get("tipo") in V.ESCLUSI})
    if not pr and tipi:
        pr = [f"un controllo la dà {V.ESCLUSI[t].split(':')[0]}, un altro no" for t in tipi]
    pr += [x for x in es.get("problemi", []) if "ritaglio troppo piccolo" in x]
    r.update(stato=r.get("stato") or ("approvata" if not pr else "da_guardare"), problemi=pr, fatto=fatto,
             coperture=[("viso", [int(v) for v in z]) for z in sf["visi"]] + [("targa", [int(v) for v in z]) for z in sf["targhe"]],
             lasciati=[f for f in fatto if f.startswith("persone non toccate") or "non toccata" in f], tentativo=n)
    return r, a, b


def salva(i, g, a, b):
    nome = f"{g}_{V.nome_f(i)}"
    Image.fromarray(b).save(f"{OUT}/{nome}_dopo.jpg", quality=90)
    H, W = a.shape[:2]
    pa, pb = Image.fromarray(a), Image.fromarray(b)
    if W >= H:
        c = Image.new("RGB", (W, 2 * H + 10), "white"); c.paste(pa, (0, 0)); c.paste(pb, (0, H + 10))
    else:
        c = Image.new("RGB", (2 * W + 10, H), "white"); c.paste(pa, (0, 0)); c.paste(pb, (W + 10, 0))
    c.save(f"{OUT}/{nome}_prima_dopo.jpg", quality=90)


if __name__ == "__main__":
    righe = []
    unita = []
    d12b = carica_giro(G12B)
    for x in json.load(open(f"{BASE}/{G12B}/lista.json")):
        es = d12b[3].get(x["id"]) or {}
        figli = es.get("figli") or []
        if figli:
            unita += [(G12B, f["id"], ATTESI_12B.get(f["id"])) for f in figli]
        else:
            unita.append((G12B, x["id"], ATTESI_12B.get(x["id"])))
    visti = set()
    unita = [u for u in unita if not (u[:2] in visti or visti.add(u[:2]))]
    unita += CASI
    if os.environ.get("SOLO"):
        unita = [u for u in unita if u[1] in os.environ["SOLO"].split(",")]
    if os.environ.get("PARTE"):
        k, n = map(int, os.environ["PARTE"].split("/"))
        unita = unita[k::n]
    dati = {G12B: d12b}
    for g, i, atteso in unita:
        if g not in dati:
            dati[g] = carica_giro(g)
        r, a, b = una(g, dati[g], i, atteso)
        if a is not None:
            salva(i, g, a, b)
        righe.append(r)
        print(g[:9], i, r["stato"], "| coperture", len(r.get("coperture", [])), "prima", len(r["prima_coperture"]), "|",
              "; ".join(r.get("problemi", []))[:150], "|", r.get("s"), "s", flush=True)
    json.dump(righe, open(f"{OUT}/esito{os.environ.get('PARTE', '').replace('/', '_')}.json", "w"), indent=1, ensure_ascii=False)
