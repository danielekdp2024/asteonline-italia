"""Scelta delle foto «difficili» per la seconda prova del giro (Daniele, 30/12/2026), solo con i rivelatori locali
(nessuna chiamata a pagamento): visi e corpi con Apple Vision, scritte con l'OCR del Mac, targhe con l'OCR, marchi dei
portali con i modelli (marchi.py) e con le scritte dei portali (correzione.marchi).

Uso: python scegli_difficili.py <uscita.jsonl> <lista.json> [<lista.json> ...]
Ogni lista: [{"id","path","id_img",...}]. Scrive una riga per foto con quello che ha visto; la scelta finale si fa
leggendo le righe (e guardando le foto), non a caso.
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(__file__))
import correzione as C  # noqa: E402
import marchi as M  # noqa: E402

USCITA, *LISTE = sys.argv[1:]
fatti = set()
if os.path.exists(USCITA):
    fatti = {json.loads(l)["id_img"] for l in open(USCITA) if l.strip()}
COGNOME = re.compile(r"\b[A-Z][A-Z']{3,}\b")
CITOFONO = re.compile(r"citofon|campanell|interno\s*\d|sig\.|famiglia", re.I)
DATI = re.compile(r"codice fiscale|nato a|nata a|residente|c\.f\.|via .* n\.|foglio\s*\d|particella|sub\.?\s*\d|mappale", re.I)
with open(USCITA, "a") as fo:
    for lj in LISTE:
        for x in json.load(open(lj)):
            if x["id_img"] in fatti or not os.path.exists(x["path"]):
                continue
            try:
                a = C.carica(x["path"])
                volti, corpi, _, _ = C.vision(a)
                righe = C.righe_ocr(a)
                testo = " | ".join(t for t, _ in righe)
                r = {
                    "id_img": x["id_img"], "id": x["id"], "path": x["path"], "asta": x.get("asta"),
                    "volti": len(volti), "corpi": len(corpi),
                    "marchi_modelli": [c["modello"] for c in M.trova(a)],
                    "marchi_scritte": len(C.marchi(a)),
                    "targhe": len(C.targhe(a)),
                    "google": bool(re.search(r"google|street\s*view|©\s*20\d\d", testo, re.I)),
                    "cognomi": len(COGNOME.findall(testo)), "citofono": bool(CITOFONO.search(testo)),
                    "dati_personali": bool(DATI.search(testo)), "righe_testo": len(righe),
                    "testo": testo[:300],
                }
            except Exception as err:  # una foto illeggibile non ferma la scelta
                r = {"id_img": x["id_img"], "id": x["id"], "errore": str(err)[:120]}
            fo.write(json.dumps(r, ensure_ascii=False) + "\n")
            fo.flush()
print("fatto")
