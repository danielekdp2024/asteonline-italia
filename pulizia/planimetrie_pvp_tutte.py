"""Planimetrie degli atti del PVP per la Scheda Analisi, su tutte le aste (Daniele 21/12: metodo approvato sulle 14
della prova; prima il Lazio; bassa priorità; nel dubbio la planimetria resta fuori).

Legge l'elenco (id, asta, prov, regione, drive, ext) e le copie locali in AstePulizia/atti_pvp/<asta>/<id>.<ext>
(originali interni, mai pubblicati né modificati). Scrive le pagine pulite in
pulite/pvp/<PROV>/<asta>/planimetria-N_sK.jpg (1100 px), il formato concordato con il servizio (servizio/planimetrie.py),
e un registro a parte: pulite/registro_planimetrie_pvp.tsv. Riprende da dove era rimasto.

Uso: nice -n 19 python pulizia/planimetrie_pvp_tutte.py elenco.tsv
"""
import csv, os, sys, time
import planimetrie_pvp as P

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
        try:
            esito, det, pagine = P.pulisci(src)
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
    main(sys.argv[1])
