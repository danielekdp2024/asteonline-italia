"""Foto online prima e dopo un giro (Daniele, 2/1/2027, unione della correzione foto, punto 4).

Legge solo l'indice pubblico del sito (dati/indice.json, lo stesso che legge il rapporto del sito), nessun segreto.
  python3 confronto_foto_online.py salva <cartella>      → salva AAAA-MM-GG_ORA_FOTO_ONLINE.json (id → numero di foto)
  python3 confronto_foto_online.py confronta <cartella>  → confronta l'indice di adesso con l'ultima foto salvata e
                                                           scrive AAAA-MM-GG_ORA_CONFRONTO_FOTO_ONLINE.md
Regola (29/12/2026): ogni asta già online deve avere lo stesso numero di foto. Le aste nuove o uscite si contano a parte.
"""
import datetime as dt
import glob
import json
import os
import sys
import urllib.request

SITO = os.environ.get("SITO_URL", "https://www.asteonlineitalia.it")


def indice():
    with urllib.request.urlopen(f"{SITO}/dati/indice.json", timeout=90) as r:
        d = json.load(r)
    lista = d if isinstance(d, list) else next(v for v in d.values() if isinstance(v, list))
    return {str(a["id"]): int(a.get("foto") or 0) for a in lista}


def main():
    azione, cartella = sys.argv[1], sys.argv[2]
    ora = dt.datetime.now().strftime("%Y-%m-%d_%H-%M")
    adesso = indice()
    if azione == "salva":
        p = os.path.join(cartella, f"{ora}_FOTO_ONLINE.json")
        json.dump(adesso, open(p, "w"), separators=(",", ":"))
        print(f"salvate {len(adesso)} aste, {sum(adesso.values())} foto, {sum(1 for v in adesso.values() if v)} con foto → {p}")
        return
    prima_p = sorted(glob.glob(os.path.join(cartella, "*_FOTO_ONLINE.json")))[-1]
    prima = json.load(open(prima_p))
    comuni = prima.keys() & adesso.keys()
    cambiate = sorted((i, prima[i], adesso[i]) for i in comuni if prima[i] != adesso[i])
    nuove = sorted(adesso.keys() - prima.keys())
    uscite = sorted(prima.keys() - adesso.keys())
    righe = [
        f"# Foto online: confronto ({ora.replace('_', ' ore ')})", "",
        f"- Prima: `{os.path.basename(prima_p)}`. Adesso: indice del sito letto ora.",
        f"- Aste presenti prima e adesso: {len(comuni)}. **Con un numero di foto diverso: {len(cambiate)}.**",
        f"- Aste nuove: {len(nuove)} (con foto: {sum(1 for i in nuove if adesso[i])}). Aste uscite: {len(uscite)}.",
        f"- Foto totali: prima {sum(prima.values())}, adesso {sum(adesso.values())}.", "",
    ]
    if cambiate:
        righe += ["| Asta | Foto prima | Foto adesso | Pagina |", "|---|---|---|---|"]
        righe += [f"| {i} | {a} | {b} | {SITO}/#asta/{i} |" for i, a, b in cambiate]
    else:
        righe.append("Nessuna asta già online ha cambiato numero di foto.")
    if nuove and any(adesso[i] for i in nuove):
        righe += ["", "Aste nuove con foto (da guardare: con A spenta e SITO_SENZA_FOTO=true non dovrebbero esserci):"]
        righe += [f"- {i}: {adesso[i]} foto, {SITO}/#asta/{i}" for i in nuove if adesso[i]]
    p = os.path.join(cartella, f"{ora}_CONFRONTO_FOTO_ONLINE.md")
    open(p, "w").write("\n".join(righe) + "\n")
    print("\n".join(righe[:6]))
    print("→", p)


if __name__ == "__main__":
    main()
