"""Planimetrie per il Dossier: che cosa dice l'avviso dell'immobile in vendita (Daniele, 01/01/2027).

Prepara il file degli avvisi che «planimetrie_dossier.py --avvisi» usa per decidere se una pianta è «pronta»: è pronta
solo se è certo che sia la casa in vendita, cioè se foglio, particella e subalterno scritti sulla scheda del catasto
sono quelli dell'avviso.

Ingresso: il risultato di pulizia/planimetrie_avvisi.sql salvato in JSON (una lista di righe; il database si legge e
basta). Per ogni asta scrive una riga con:
- catasto: gli immobili in vendita, «foglio/particella/subalterno; …», presi dai dati catastali che il PVP dà per ogni
  bene e dai testi dell'avviso («Fg. 31, Part. 288, Sub. 3»);
- piani: i piani della casa nominati nell'avviso (e quello letto dall'analisi della perizia già nel database);
- piani_pertinenze: quelli, tra i piani, che l'avviso nomina solo per la cantina, la soffitta o il box: se sulla
  pianta non si vedono, alla casa non manca niente;
- perizia: «non concorda» se l'analisi della perizia già fatta dice che il lotto non è quello dell'avviso, oppure se
  nella perizia in archivio (il suo testo, letto in locale) non c'è nessuno degli immobili dell'avviso; «concorda» se
  almeno uno c'è; vuoto se non si può dire (perizia che manca, o fatta di sole immagini);
- comune: per non scartare il nome del paese scritto sul disegno;
- via: l'indirizzo della casa scritto nell'avviso: dopo «vico», «salita» e «rione» sulla pianta passa solo quel nome.

Non va in rete, non usa l'AI, non scrive nel database né nell'archivio. Non stampa mai testi: solo numeri del catasto.

Uso (con il Python di AstePulizia/venv):
    python pulizia/planimetrie_avvisi.py avvisi.json > avvisi.tsv
    … --archivio CARTELLA   dove stanno gli allegati («…/AsteOnline Italia/allegati»): <PROV>/<asta>/PERIZ-….pdf
    … --solo elenco.txt      solo le aste di questo elenco (un numero per riga)
    … --senza-perizie        non apre le perizie (più veloce: resta solo l'esito dell'analisi già nel database)
"""
from __future__ import annotations

import csv
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import planimetrie_dossier as pd  # noqa: E402

ARCHIVIO = Path.home() / "Library/CloudStorage/GoogleDrive-daniele962@gmail.com/Il mio Drive/AsteOnline Italia/allegati"
CAMPI = ["asta", "comune", "catasto", "perizia", "piani", "termine", "fonte", "piani_pertinenze", "via"]
_SIGLE = {"t": "terra", "pt": "terra", "terra": "terra", "r": "rialzato", "pr": "rialzato", "rialzato": "rialzato",
          "s": "interrato", "int": "interrato", "interrato": "interrato", "seminterrato": "seminterrato",
          "sottotetto": "sottotetto", "attico": "attico", "ammezzato": "ammezzato"}


def piani_della_sigla(v: str) -> list[str]:
    """«T-1-S1», «terra e primo», «2°», «4° (5° f.t.)» → i nomi dei piani. Quello che non si capisce si salta."""
    out = []
    v = pd.piano(v or "")
    v = re.sub(r"\(.*?\)", " ", v)                      # «(5° f.t.)» è lo stesso piano contato da terra
    for pezzo in re.split(r"[\s,;/\-]+", v.replace("°", " ").replace("^", " ")):
        if not pezzo or pezzo in ("e", "ed", "piano", "piani", "p"):
            continue
        if pezzo in _SIGLE:
            out.append(_SIGLE[pezzo])
        elif re.fullmatch(r"s\d", pezzo):
            out.append("interrato")
        elif pezzo.isdigit() and int(pezzo) <= 12:
            out.append("terra" if pezzo == "0" else pd._ORDINALI[int(pezzo) - 1])
        elif pezzo in pd._ORDINALI:
            out.append(pezzo)
    return out


_NOME = "(?:%s)" % pd._PIANI_A_PAROLE
_UN_PEZZO = r"p?\.?(?:t|s\d?|\d{1,2})"
# «piano T-1-2», «piani S1/T/1»: la sigla con più piani                 «piano terra e primo», «piani primo, secondo e terzo»
_PIU_SIGLE = re.compile(r"\bpian[oi]\s+(%s(?:\s*[-/]\s*%s)+)(?![a-z0-9])" % (_UN_PEZZO, _UN_PEZZO))
_PIU_NOMI = re.compile(r"\bpian[oi]\s+(%s(?:\s*(?:,|\be\b|\bed\b)\s*%s)+)\b" % (_NOME, _NOME))
# «al primo e secondo piano»
_PIU_NOMI_PRIMA = re.compile(r"\b(%s(?:\s*(?:,|\be\b|\bed\b)\s*%s)+)\s+pian[oi]\b" % (_NOME, _NOME))


_ORD = r"(?:\d{1,2}\s*[°^º]?|%s)" % "|".join(pd._ORDINALI)
_SOTTO_TERRA = r"(?:interrato|seminterrato|sottostrada|sotterraneo|entro terra)"
# «1° piano interrato», «piano primo sottostrada», «piano 2° sotterraneo»: è un piano sotto terra, non il primo o il secondo
_N_SOTTO_TERRA = re.compile(r"\b(?:piano\s+%s|%s\s+piano)\s+(%s)\b" % (_ORD, _ORD, _SOTTO_TERRA))


def sotto_terra(testo: str) -> str:
    """Il testo con «1° piano interrato» e simili riscritti «piano interrato»: il numero conta i piani sotto terra."""
    return _N_SOTTO_TERRA.sub(lambda m: "piano " + ("seminterrato" if m.group(1) == "seminterrato" else "interrato"), pd.piano(testo or ""))


def piani_del_testo(testo: str) -> set:
    """I piani nominati nel testo di un avviso. Oltre a quelli che legge pd.piani_letti («piano primo», «2° piano»),
    gli elenchi: «piano T-1-2», «piano terra e primo», «al primo e secondo piano» (Corleone: si leggeva solo l'ultimo)."""
    t = sotto_terra(testo)
    trovati = set(pd.piani_letti([t]))
    for m in _PIU_SIGLE.finditer(t):
        trovati.update(piani_della_sigla(m.group(1).replace("p", " ").replace(".", " ")))
    for rx in (_PIU_NOMI, _PIU_NOMI_PRIMA):
        for m in rx.finditer(t):
            trovati.update(pd._nome_piano(v) for v in re.findall(_NOME, m.group(1)))
    return trovati - {pd.DUBBIO}


def testo_del_pdf(percorso: Path, massimo: int = 400) -> str:
    """Il testo scritto dentro un PDF (niente lettori: una perizia fatta di sole immagini torna vuota)."""
    import pypdfium2 as pdfium
    try:
        d = pdfium.PdfDocument(str(percorso))
    except Exception:
        return ""
    pezzi = []
    try:
        for i in range(min(len(d), massimo)):
            try:
                pezzi.append(d[i].get_textpage().get_text_range())
            except Exception:
                continue
    finally:
        d.close()
    return "\n".join(pezzi)


def perizia_concorda(avviso: set, cartella: Path) -> str:
    """«concorda» se nel testo di una perizia dell'asta c'è almeno uno degli immobili dell'avviso; «non concorda» se la
    perizia nomina degli immobili e nessuno è dell'avviso; vuoto se non si può dire."""
    if not avviso or not cartella.is_dir():
        return ""
    nominati = set()
    for f in sorted(cartella.iterdir()):
        if f.name.startswith("PERIZ-") and f.suffix.lower() == ".pdf":
            nominati |= pd.identificativi(testo_del_pdf(f))
    if not nominati:
        return ""
    if any(pd.confronta_catasto({v}, nominati) == "uguali" for v in avviso):
        return "concorda"
    return "non concorda"


def riga_di(r: dict, archivio: Path | None) -> dict:
    beni = r.get("beni") or []
    if isinstance(beni, str):
        beni = json.loads(beni)
    testi = [r.get("descrizione") or ""] + [b.get("descrizione") or "" for b in beni]
    catasto = set()
    for b in beni:
        catasto |= pd.identificativi_del_pvp(b.get("dati_catastali"))
    # da dove vengono: «pvp» se il PVP li dà nei suoi campi (l'elenco è quello del lotto), «testo» se si leggono solo
    # nella descrizione, che può nominare anche le parti comuni e i confini e non elencare tutto
    fonte = "pvp" if catasto else ""
    for t in testi:
        catasto |= pd.identificativi(t)
    catasto = pd._senza_doppioni(catasto)
    fonte = fonte or ("testo" if catasto else "")
    del_testo = set()
    for t in testi:
        del_testo |= piani_del_testo(t)
    della_sigla = set(piani_della_sigla(r.get("piano") or ""))
    in_ordine = lambda v: sorted(v, key=lambda x: pd._ORDINE_PIANI.index(x) if x in pd._ORDINE_PIANI else 99)
    piani = in_ordine(del_testo | della_sigla)
    # un piano è di una pertinenza solo se il testo lo nomina sempre e soltanto per cantina, soffitta o box
    pertinenze = in_ordine(set(pd.piani_delle_pertinenze([sotto_terra(t) for t in testi])) & set(piani))
    perizia = ""
    if str(r.get("lotto_trovato")).lower() == "false" or r.get("lotto_esito") == "discordante":
        perizia = "non concorda"
    elif archivio is not None:
        perizia = perizia_concorda(catasto, archivio / str(r.get("prov") or "") / str(r["asta"]))
    return {"asta": str(r["asta"]), "comune": r.get("comune") or "", "catasto": pd.scrivi_catasto(catasto),
            "perizia": perizia, "piani": ", ".join(piani), "termine": r.get("termine") or "", "fonte": fonte,
            "piani_pertinenze": ", ".join(pertinenze), "via": " ".join((r.get("indirizzo") or "").split())}


def main(argv: list[str]) -> int:
    archivio, solo, ingresso = ARCHIVIO, None, None
    arg = list(argv)
    while arg:
        a = arg.pop(0)
        if a == "--archivio":
            archivio = Path(arg.pop(0))
        elif a == "--senza-perizie":
            archivio = None
        elif a == "--solo":
            solo = {x.split("\t")[0].strip() for x in open(arg.pop(0))}
        elif ingresso is None and not a.startswith("--"):
            ingresso = a
        else:
            print(__doc__)
            return 2
    if not ingresso:
        print(__doc__)
        return 2
    righe = json.load(open(ingresso))
    w = csv.DictWriter(sys.stdout, CAMPI, delimiter="\t", lineterminator="\n")
    w.writeheader()
    for r in righe:
        if solo is None or str(r["asta"]) in solo:
            w.writerow(riga_di(r, archivio))
            sys.stdout.flush()
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
