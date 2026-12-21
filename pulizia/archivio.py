"""Pulizia di tutto l'archivio interno dei portali (Daniele 21/12/2026): crea le VERSIONI PULITE in una cartella separata.

  python pulizia/archivio.py [--portale fallcoaste.it|astalegale.net] [--limite N] [--prova]

- legge «ARCHIVIO INTERNO PORTALI – NON PUBBLICARE/<portale>/<PROV>/<asta>/<file>» (gli originali NON si toccano);
- scrive le versioni pulite sul disco del Mac mini, «~/Library/Application Support/AstePulizia/pulite/<portale>/<PROV>/
  <asta>/<file>.jpg|.pdf» (planimetrie: anche le pagine _p1.jpg, _p2.jpg… e la versione leggera _s1.jpg… per la Scheda Analisi), e il registro «registro_pulizia.tsv»
  (una riga per file: esito pulita | invariata | scartata, con il motivo). Su Drive le porta `npm run pulite:carica`
  (cartella «ARCHIVIO PORTALI – VERSIONI PULITE», creata dal programma così che anche la raccolta su GitHub la legga);
- incrementale: un file già nel registro con la stessa impronta non si rifà (le foto nuove dello scarico passano di qui);
- Aste Giudiziarie NON si tratta (solo archivio interno finché non c'è l'accordo);
- priorità bassa (nice) e precedenza al servizio: ogni 50 file, se ci sono richieste di clienti in coda, aspetta.
Solo le versioni «pulita» e «invariata» possono andare online; le «scartata» restano fuori (elenco nel registro).
"""
from __future__ import annotations

import argparse
import csv
import glob
import hashlib
import os
import subprocess
import sys
import time
from collections import Counter
from datetime import datetime

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import metodi  # noqa: E402

DRIVE = glob.glob(os.path.expanduser("~/Library/CloudStorage/GoogleDrive-*/Il mio Drive"))
ORIGINALI = "ARCHIVIO INTERNO PORTALI – NON PUBBLICARE"
PULITE = os.path.expanduser("~/Library/Application Support/AstePulizia/pulite")
PORTALI = ("fallcoaste.it", "astalegale.net")
CAMPI = ["portale", "tipo", "originale", "sha256", "esito", "dettaglio", "pulito", "larghezza", "altezza", "il", "testo"]
# testo = «ok» quando la foto pulita ha passato il controllo delle scritte (metodi.scritte_vietate): senza «ok» una
# foto NON è pubblicabile (src/sito/pulite.ts). Le righe scritte prima del controllo si rifanno con --ricontrolla-testo.
SEGNAPOSTO = 5   # stessa immagine in almeno 5 file: è un segnaposto del portale, non una foto dell'immobile
SERVIZIO_PY = os.path.expanduser("~/Library/Application Support/AsteServizio/venv/bin/python")
ABBINAMENTO = os.path.expanduser("~/asteonline-abbinamento")


def richieste_in_coda() -> int:
    """Richieste di clienti in lavorazione nel servizio (sola lettura). -1 se non si riesce a leggere."""
    sql = ("select count(*) from richieste_annuncio "
           "where stato in ('in_coda','in_lettura','in_ricerca_perizia')")
    codice = ("import psycopg\nfrom servizio.coda import url_database\n"
              "with psycopg.connect(url_database(), prepare_threshold=None, connect_timeout=20) as c:\n"
              "    c.execute('set default_transaction_read_only = on')\n"
              f"    print(c.execute({sql!r}).fetchone()[0])\n")
    try:
        r = subprocess.run([SERVIZIO_PY, "-c", codice], cwd=ABBINAMENTO, capture_output=True, text=True, timeout=60,
                           env={**os.environ, "PYTHONPATH": ABBINAMENTO})
        return int(r.stdout.strip())
    except Exception:
        return -1


def cedi_al_servizio():
    attese = 0
    while True:
        n = richieste_in_coda()
        if n == 0 or (n < 0 and attese >= 2):
            return
        if attese == 0:
            print(f"   ⏸️  {n if n > 0 else '?'} richieste di clienti in coda: aspetto", flush=True)
        attese += 1
        time.sleep(30)


def impronta(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def leggi_registro(f):
    if not os.path.exists(f):
        return {}
    with open(f, newline="") as fh:
        return {(r["originale"], r["sha256"]): {**{c: "" for c in CAMPI}, **{k: v or "" for k, v in r.items() if k in CAMPI}}
                for r in csv.DictReader(fh, delimiter="\t")}


def scrivi_registro(f, reg):
    tmp = f + ".tmp"
    with open(tmp, "w", newline="") as fh:
        w = csv.DictWriter(fh, CAMPI, delimiter="\t")
        w.writeheader()
        for k in sorted(reg):
            w.writerow(reg[k])
    os.replace(tmp, f)


def controlla_testo(riga, radice_p):
    """Scritte di portali o con possibili nomi nella foto pulita: la foto diventa scartata (il file resta, non si usa)."""
    motivo = metodi.scritte_vietate(Image.open(os.path.join(radice_p, riga["pulito"])).convert("RGB"))
    if motivo:
        riga.update(esito="scartata", dettaglio=f"scritte nella foto: {motivo}", pulito="", testo="")
    else:
        riga["testo"] = "ok"


LOTTO_TESTO = 100


def _da_controllare(reg):
    return [r for r in reg.values() if r.get("tipo") == "foto" and r.get("esito") in ("pulita", "invariata")
            and r.get("pulito") and r.get("testo") != "ok"]


def ricontrolla_testo(reg, radice_p, f_reg):
    """Vision va in abort, ogni tanto, nei giri lunghi (21/12): il controllo gira a lotti in processi figli e il padre
    riparte da dove erano arrivati. Una foto che fa cadere Vision due volte di fila resta fuori (scartata, col motivo)."""
    if os.environ.get("PULIZIA_FIGLIO"):
        return _lotto_testo(reg, radice_p, f_reg)
    import subprocess
    t0, cadute, prima = time.time(), 0, None
    while True:
        reg = leggi_registro(f_reg)
        resto = _da_controllare(reg)
        if not resto:
            break
        print(f"🔎 controllo delle scritte: {len(resto)} foto da fare ({time.time() - t0:.0f} s)", flush=True)
        cedi_al_servizio()
        esito = subprocess.run([sys.executable, os.path.abspath(__file__), "--ricontrolla-testo"] + (["--uscita", radice_p] if radice_p != PULITE else []),
                               env={**os.environ, "PULIZIA_FIGLIO": "1"})
        if esito.returncode == 0:
            cadute = 0
            continue
        dopo = _da_controllare(leggi_registro(f_reg))
        if dopo and prima == dopo[0]["originale"]:
            cadute += 1
        else:
            cadute, prima = 1, (dopo[0]["originale"] if dopo else None)
        if cadute >= 2 and dopo:
            r = leggi_registro(f_reg)
            k = (dopo[0]["originale"], dopo[0]["sha256"])
            r[k].update(esito="scartata", dettaglio="controllo delle scritte non riuscito", pulito="", testo="")
            scrivi_registro(f_reg, r)
            print(f"   ⚠️  {dopo[0]['originale']}: controllo non riuscito due volte, resta fuori", flush=True)
            cadute = 0
    riepilogo(leggi_registro(f_reg), radice_p)


def _lotto_testo(reg, radice_p, f_reg):
    for i, r in enumerate(_da_controllare(reg)[:LOTTO_TESTO]):
        try:
            controlla_testo(r, radice_p)
        except Exception as e:
            r.update(esito="scartata", dettaglio=f"errore nel controllo delle scritte: {e}"[:200], pulito="", testo="")
        scrivi_registro(f_reg, reg)   # dopo OGNI foto: se Vision cade, la prima rimasta è proprio quella


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--portale", choices=PORTALI)
    ap.add_argument("--limite", type=int, default=0)
    ap.add_argument("--prova", action="store_true", help="scrive in una cartella temporanea, non su Drive")
    ap.add_argument("--uscita")
    ap.add_argument("--ricontrolla-testo", action="store_true", help="solo il controllo delle scritte sulle foto già pulite")
    a = ap.parse_args()
    if not DRIVE:
        sys.exit("Google Drive non trovato")
    radice_o = os.path.join(DRIVE[0], ORIGINALI)
    radice_p = a.uscita or (tempfile_dir() if a.prova else PULITE)
    os.makedirs(radice_p, exist_ok=True)
    f_reg = os.path.join(radice_p, "registro_pulizia.tsv")
    reg = leggi_registro(f_reg)
    if a.ricontrolla_testo:
        return ricontrolla_testo(reg, radice_p, f_reg)
    fatti = 0
    t0 = time.time()
    for portale in ([a.portale] if a.portale else PORTALI):
        files = sorted(p for p in glob.glob(os.path.join(radice_o, portale, "*", "*", "*"))
                       if os.path.isfile(p) and not os.path.basename(p).startswith("."))
        print(f"🧽 {portale}: {len(files)} file nell'archivio", flush=True)
        imp = {}
        for p in files:
            imp[p] = impronta(p)
        conta = Counter(imp.values())
        for i, p in enumerate(files):
            rel = os.path.relpath(p, radice_o)
            sha = imp[p]
            if (rel, sha) in reg:
                continue
            if a.limite and fatti >= a.limite:
                break
            if fatti % 50 == 0:
                cedi_al_servizio()
            base, est = os.path.splitext(rel)
            est = est.lower()
            riga = {"portale": portale, "originale": rel, "sha256": sha, "pulito": "", "larghezza": "", "altezza": "",
                    "il": datetime.now().strftime("%Y-%m-%d %H:%M")}
            try:
                if est == ".pdf":
                    riga["tipo"] = "planimetria"
                    dst = os.path.join(radice_p, base + ".pdf")
                    os.makedirs(os.path.dirname(dst), exist_ok=True)
                    esito, det, pagine = metodi.pulisci_planimetria(p, dst)
                    for k, im in enumerate(pagine):
                        im.thumbnail((1600, 1600))
                        im.save(os.path.join(radice_p, f"{base}_p{k + 1}.jpg"), quality=85)
                        # versione leggera per il PDF della Scheda Analisi (che deve restare sotto i 500 KB)
                        s = im.copy()
                        s.thumbnail((1100, 1100))
                        s.save(os.path.join(radice_p, f"{base}_s{k + 1}.jpg"), quality=55, optimize=True)
                    riga.update(esito=esito, dettaglio=det, pulito=os.path.relpath(dst, radice_p),
                                larghezza=pagine[0].size[0], altezza=pagine[0].size[1])
                else:
                    riga["tipo"] = "foto"
                    img = np.asarray(Image.open(p).convert("RGB"))
                    if conta[sha] >= SEGNAPOSTO:
                        out, esito, det = None, "scartata", f"immagine segnaposto ripetuta ({conta[sha]} file)"
                    elif portale == "fallcoaste.it":
                        out, esito, det = metodi.pulisci_fallco(img)
                    else:
                        out, esito, det = metodi.pulisci_astalegale_foto(img)
                    if out is not None and metodi.disegno(out):
                        out, esito, det = None, "scartata", "planimetria o pagina di documento"
                    riga.update(esito=esito, dettaglio=det)
                    if out is not None:
                        dst = os.path.join(radice_p, base + ".jpg")
                        os.makedirs(os.path.dirname(dst), exist_ok=True)
                        Image.fromarray(np.ascontiguousarray(out)).save(dst, quality=92)
                        riga.update(pulito=os.path.relpath(dst, radice_p), larghezza=out.shape[1], altezza=out.shape[0])
                        controlla_testo(riga, radice_p)
            except Exception as e:  # un file rotto non ferma il giro: resta fuori, col motivo
                riga.update(tipo=riga.get("tipo", "?"), esito="scartata", dettaglio=f"errore: {e}"[:200])
            reg[(rel, sha)] = riga
            fatti += 1
            if fatti % 200 == 0:
                scrivi_registro(f_reg, reg)
                print(f"   {portale}: {i + 1}/{len(files)} ({time.time() - t0:.0f} s)", flush=True)
    scrivi_registro(f_reg, reg)
    riepilogo(reg, radice_p)
    print(f"✅ {fatti} file trattati in {time.time() - t0:.0f} s; registro: {f_reg}")


def pubblicabile(r) -> bool:
    """Stessa regola di src/sito/pulite.ts: Fallco solo «pulita» (watermark tolto); le Fallco «invariata» (intere) restano
    FUORI (Daniele, 21/12 sera: alcune hanno sigilli di altri portali e l'accordo con Fallco potrebbe non coprirle);
    astalegale «pulita» o «invariata». Le foto solo se il controllo delle scritte (anche ingrandito) dice «ok»."""
    if not r.get("pulito"):
        return False
    if r["portale"] == "fallcoaste.it" and r["esito"] != "pulita":
        return False
    if r["esito"] not in ("pulita", "invariata"):
        return False
    return r["tipo"] != "foto" or r.get("testo") == "ok"


def riepilogo(reg, radice_p):
    righe = list(reg.values())
    with open(os.path.join(radice_p, "scartate.tsv"), "w", newline="") as fh:
        w = csv.writer(fh, delimiter="\t")
        w.writerow(["portale", "originale", "motivo"])
        for r in sorted(righe, key=lambda r: r["originale"]):
            if r["esito"] == "scartata":
                w.writerow([r["portale"], r["originale"], r["dettaglio"]])
    for portale in PORTALI:
        rr = [r for r in righe if r["portale"] == portale]
        if not rr:
            continue
        c = Counter((r["tipo"], r["esito"]) for r in rr)
        aste = {}
        for r in rr:
            if r["tipo"] != "foto":
                continue
            asta = r["originale"].split(os.sep)[2]
            aste.setdefault(asta, False)
            if pubblicabile(r):
                aste[asta] = True
        senza = sum(1 for v in aste.values() if not v)
        print(f"📊 {portale}: " + ", ".join(f"{t} {e} {n}" for (t, e), n in sorted(c.items()))
              + f"; aste con foto nell'archivio {len(aste)}, di cui senza nessuna foto pubblicabile {senza}")


def tempfile_dir():
    import tempfile
    return tempfile.mkdtemp(prefix="pulizia-prova-")


if __name__ == "__main__":
    main()
