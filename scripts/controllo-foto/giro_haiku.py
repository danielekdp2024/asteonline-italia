"""Giro di Haiku sulle foto di un elenco, a blocchi di 40, nell'ordine dell'elenco.
- Prima di ogni blocco: se il servizio Schede ha richieste in coda o in lavorazione, aspetta (le Schede hanno la precedenza).
- Tetto di spesa: TETTO_USD (controllato da controllo_haiku.mts a ogni foto). Al primo errore del conto si ferma.
- Dopo ogni blocco copia le risposte complete su Drive (cartella passata come terzo argomento).
Uso: python giro_haiku.py <lista.json> <uscita.jsonl> <cartella_drive>"""
import json, os, subprocess, sys, time, shutil, tempfile
sys.path.insert(0, os.path.expanduser('~/asteonline-abbinamento'))
from servizio.coda import url_database
import psycopg
lista, uscita, drive = sys.argv[1:4]
L = json.load(open(lista))
QUI = os.path.dirname(os.path.abspath(__file__)); REPO = os.path.dirname(os.path.dirname(QUI))
def schede_in_corso():
    with psycopg.connect(url_database()) as c:
        c.execute("set default_transaction_read_only = on")
        return c.execute("select count(*) from richieste_annuncio where stato in ('in_coda','in_lettura','in_ricerca_perizia')").fetchone()[0]
def fatte():
    if not os.path.exists(uscita): return set()
    return {json.loads(l)['id'] for l in open(uscita) if l.strip() and json.loads(l).get('stop') != 'errore'}
B = 40
while True:
    f = fatte(); manca = [x for x in L if x['id'] not in f]
    if not manca: print('finito'); break
    resto = []
    for x in manca:
        if not os.path.exists(x['path']): break
        resto.append(x)
    if not resto: time.sleep(30); continue
    n = schede_in_corso()
    while n:
        print(time.strftime('%H:%M'), f'Schede in corso: {n}, aspetto 60 s', flush=True); time.sleep(60); n = schede_in_corso()
    with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False, dir=os.path.dirname(uscita)) as t:
        json.dump(resto[:B], t); tn = t.name
    r = subprocess.run(['npx', 'tsx', 'scripts/controllo-foto/controllo_haiku.mts', tn, uscita], cwd=REPO, capture_output=True, text=True)
    os.unlink(tn)
    print(time.strftime('%H:%M'), r.stdout.strip().splitlines()[-1] if r.stdout.strip() else r.stderr[-300:], flush=True)
    shutil.copy2(uscita, os.path.join(drive, os.path.basename(uscita)))
    if r.returncode == 3 or 'FERMO' in r.stdout: print('FERMATO'); break
    if r.returncode not in (0, 3): print('errore del programma', r.stderr[-500:]); break
