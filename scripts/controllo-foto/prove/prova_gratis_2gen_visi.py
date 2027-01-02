"""Prova gratis sui visi (Daniele, 2/1/2027, «VISI, UN BUCO DA CHIUDERE», punto 2). Nessuna chiamata a Haiku: si usano
le risposte già salvate. Si ripassano tutte le foto (o ritagli) in cui un controllo o un ricontrollo di un giro
precedente ha visto una persona, un ritratto o una foto appesa, ciascuna con il giro più recente che l'ha vista; stessa
correzione e stesso giudizio della prova delle 09:12 (prova_gratis_2gen_0912.una). In più, per ogni foto, l'elenco delle
persone viste dai controlli (tipo, riconoscibile, larghezza del riquadro di Haiku in pixel) per il PDF.
uso: python prova_gratis_2gen_visi.py <cartella_correzione_v4> <uscita>   (PARTE=k/n per dividere il lavoro)"""
import glob
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import prova_gratis_2gen_0912 as P  # noqa: E402

V = P.V
ORDINE = ["prova12bis_giro12", "prova12_giro12", "prova11_giro11", "prova10_giro10", "prova8_giro2", "prova8_giro1",
          "prova7_giro2", "prova7_giro1", "prova6_giro2", "prova6_giro1", "prova5_giro3", "prova3_giro2", "prova3_giro1",
          "prova2", "prova", "prova_alto"]
RICHIESTE = ["4664139/8714", "4637499/16468", "4680433/41627", "4631828/42660", "4674514/37239", "4659004/1773"]
TIPI = ("persona_vera", "foto_di_famiglia", "ritratto_in_cornice", "quadro_poster_o_statua")


def leggi(f):
    return V.leggi_jsonl(f) if os.path.exists(f) else []


def persone_viste(g, i):
    cart = f"{P.BASE}/{g}"
    out = []
    for nome in ["controllo_prima.jsonl", "controllo_ritagli.jsonl"] + [f"ricontrollo{k}.jsonl" for k in (1, 2, 3)]:
        for d in leggi(f"{cart}/{nome}"):
            if d["id"] == i:
                out += [dict(p, fonte=nome.split(".")[0]) for p in (d.get("esito") or {}).get("persone") or []
                        if p.get("tipo") in TIPI]
    return out


def unita():
    giri = [g for g in ORDINE if os.path.exists(f"{P.BASE}/{g}/controllo_prima.jsonl")]
    scelta = {}
    for g in giri:
        es = {}
        for d in leggi(f"{P.BASE}/{g}/esiti.jsonl"):
            es[d["id"]] = d
        for nome in ["controllo_prima.jsonl", "controllo_ritagli.jsonl"] + [f"ricontrollo{k}.jsonl" for k in (1, 2, 3)]:
            for d in leggi(f"{P.BASE}/{g}/{nome}"):
                pp = [p for p in (d.get("esito") or {}).get("persone") or [] if p.get("tipo") in TIPI]
                if not pp:
                    continue
                i = d["id"]
                figli = (es.get(i) or {}).get("figli") or []
                for u in ([f["id"] for f in figli] if figli else [i]):
                    scelta.setdefault(u, g)          # il giro più recente vince (ORDINE)
    return sorted(scelta.items(), key=lambda x: (x[0].split("#")[0] not in RICHIESTE, x[0]))


if __name__ == "__main__":
    uu = unita()
    if os.environ.get("SOLO"):
        uu = [u for u in uu if u[0] in os.environ["SOLO"].split(",")]
    if os.environ.get("PARTE"):
        k, n = map(int, os.environ["PARTE"].split("/"))
        uu = uu[k::n]
    dati, righe = {}, []
    for i, g in uu:
        if g not in dati:
            dati[g] = P.carica_giro(g)
        r, a, b = P.una(g, dati[g], i)
        if a is not None:
            P.salva(i, g, a, b)
            H, W = a.shape[:2]
        else:
            H = W = None
        viste = []
        for p in persone_viste(g, i):
            w = None
            if H and p.get("viso"):
                x0, _, x1, _ = V.box_px(p["viso"], H, W, 1.0)
                w = x1 - x0
            viste.append({"fonte": p["fonte"], "tipo": p.get("tipo"), "riconoscibile": p.get("viso_riconoscibile"),
                          "zoom": p.get("zoom"), "sicuro": p.get("sicuro"), "di_spalle": p.get("di_spalle"),
                          "aspetto": p.get("aspetto_fotografico"), "px": w})
        r["persone_viste"] = viste
        righe.append(r)
        print(g[:12], i, r["stato"], "| coperture", len(r.get("coperture", [])), "|",
              "; ".join(r.get("problemi", []))[:150], "|", r.get("s"), "s", flush=True)
    json.dump(righe, open(f"{P.OUT}/esito{os.environ.get('PARTE', '').replace('/', '_')}.json", "w"), indent=1,
              ensure_ascii=False)
