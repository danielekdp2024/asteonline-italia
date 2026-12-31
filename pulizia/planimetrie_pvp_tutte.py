"""Planimetrie degli atti del PVP per la Scheda Analisi, su tutte le aste (Daniele 21/12: metodo approvato sulle 14
della prova; prima il Lazio; bassa priorità; nel dubbio la planimetria resta fuori).

Legge l'elenco (id, asta, prov, regione, drive, ext; facoltativa «pagine»: «15,16», solo quelle pagine del file) e le
copie locali in AstePulizia/atti_pvp/<asta>/<id>.<ext>
(originali interni, mai pubblicati né modificati). Scrive le pagine pulite in
pulite/pvp/<PROV>/<asta>/planimetria-N_sK.jpg (1100 px), il formato concordato con il servizio (servizio/planimetrie.py),
e un registro a parte: pulite/registro_planimetrie_pvp.tsv. Riprende da dove era rimasto.

Uso: nice -n 19 python pulizia/planimetrie_pvp_tutte.py elenco.tsv
     python pulizia/planimetrie_pvp_tutte.py --scegli allegati.tsv elenco.tsv
         dall'elenco di tutti gli allegati (stesse colonne più «nome») tiene quelli che dal nome sono planimetrie
"""
import csv, os, re, sys, time
import planimetrie_pvp as P

# Che cosa, dal nome del file, è una planimetria. Il 22/12 si prendeva solo «planimetria»: restavano fuori «Plan.»,
# «Piantina», «Foto e planimetrie» (Pomezia 4651124: «Foto e plan.»). Non lo sono l'elaborato planimetrico (l'elenco dei
# subalterni del palazzo) e l'estratto di mappa.
_PLANIMETRIA = re.compile(r"planim|piantin|(?<![a-z])piant[ae](?![a-z])|(?<![a-z])plan(?![a-z])|(?<![a-z])pln(?![a-z])", re.I)
_NON_PLANIMETRIA = re.compile(r"elaborato[ _.-]*planimetric|estratto[ _.-]*(di[ _.-]*)?mappa|planimetria[ _.-]*generale", re.I)


def sembra_planimetria(nome: str) -> bool:
    """Vero se dal nome il file è una planimetria: «Planimetria sub 3.pdf», «Plan. catastale», «Foto e plan..pdf»,
    «Piantina», «Foto e planimetrie», «PLN_1.pdf». Falso per «Elaborato planimetrico», «Estratto di mappa», perizie,
    avvisi, visure. Dentro un «foto e planimetrie» le foto le scarta poi la pulizia, pagina per pagina."""
    nome = os.path.splitext(nome or "")[0].replace("_", " ")
    return bool(_PLANIMETRIA.search(nome)) and not _NON_PLANIMETRIA.search(nome)


def scegli(allegati: str, elenco: str) -> int:
    """Dall'elenco di tutti gli allegati (colonna «nome») scrive l'elenco delle sole planimetrie. Ritorna quante."""
    righe = list(csv.DictReader(open(allegati, newline=""), delimiter="\t"))
    tenute = [r for r in righe if sembra_planimetria(r.get("nome", "")) and (r.get("ext") or "").lower() in ("pdf", "jpg", "jpeg", "png", "tif", "tiff")]
    campi = [c for c in (righe[0].keys() if righe else ["id", "asta", "prov", "regione", "drive", "ext"]) if c != "nome"]
    with open(elenco, "w", newline="") as f:
        w = csv.DictWriter(f, campi, delimiter="\t", extrasaction="ignore")
        w.writeheader()
        w.writerows(tenute)
    return len(tenute)

BASE = os.path.expanduser("~/Library/Application Support/AstePulizia")
PULITE = os.path.join(BASE, "pulite")
REG = os.path.join(PULITE, "registro_planimetrie_pvp.tsv")
CAMPI = ["id", "asta", "prov", "regione", "esito", "dettaglio", "pagine", "file"]


def fatti():
    if not os.path.exists(REG):
        return {}
    return {r["id"]: r for r in csv.DictReader(open(REG, newline=""), delimiter="\t")}


def main(elenco):
    gia = fatti()
    nuovo = not os.path.exists(REG)
    out = open(REG, "a", newline="")
    w = csv.DictWriter(out, CAMPI, delimiter="\t")
    if nuovo:
        w.writeheader()
    righe = list(csv.DictReader(open(elenco, newline=""), delimiter="\t"))
    n_asta = {}
    for r in gia.values():                       # numerazione N per asta, continua dopo una ripresa
        if r["esito"] == "pulita":
            n_asta[r["asta"]] = n_asta.get(r["asta"], 0) + 1
    t0, fatte = time.time(), 0
    for r in righe:
        if r["id"] in gia:
            continue
        src = os.path.join(BASE, "atti_pvp", r["asta"], f'{r["id"]}.{r["ext"]}')
        if not os.path.exists(src):
            continue                             # non ancora scaricato: lo prende il giro dopo
        solo = {int(x) for x in re.findall(r"\d+", r.get("pagine") or "")} or None
        try:
            esito, det, pagine = P.pulisci(src, solo)
        except Exception as e:                   # file rotto o formato strano: fuori
            esito, det, pagine = "scartata", "errore di lettura: " + type(e).__name__, []
        file = []
        if esito == "pulita" and pagine:
            n = n_asta.get(r["asta"], 0) + 1
            n_asta[r["asta"]] = n
            cart = os.path.join(PULITE, "pvp", r["prov"] or "XX", r["asta"])
            os.makedirs(cart, exist_ok=True)
            for k, im in enumerate(pagine, 1):
                f = os.path.join(cart, f"planimetria-{n}_s{k}.jpg")
                P.leggera(im).save(f, quality=55, optimize=True)
                file.append(os.path.relpath(f, PULITE))
        w.writerow(dict(id=r["id"], asta=r["asta"], prov=r["prov"], regione=r["regione"], esito=esito,
                        dettaglio=det, pagine=len(file), file=" ".join(file)))
        out.flush()
        fatte += 1
        if fatte % 25 == 0:
            print(f"{time.strftime('%H:%M')} fatte {fatte} ({(time.time() - t0) / fatte:.0f} s l'una)", flush=True)
    print("fine: fatte", fatte, flush=True)


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "--scegli":
        print("planimetrie scelte:", scegli(sys.argv[2], sys.argv[3]))
    elif len(sys.argv) == 2:
        main(sys.argv[1])
    else:
        print(__doc__)
        sys.exit(2)
