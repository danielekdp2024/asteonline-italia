"""Fogli del controllo foto appartamenti: un PDF per motivo, più urgenti a parte, campione di 60 buone, riepilogo.
Uso: python fogli_appartamenti.py <cartella_lavoro> <cartella_drive>
Legge: lista.json, haiku_appartamenti.jsonl, vis_*.jsonl (Apple Vision), targhe.jsonl (YuNet LPD)."""
import json, os, sys, glob, random, subprocess, html, collections, re
RITR = re.compile(r'ritratt|quadr|appes|dipint|affresc|riflesso|riflessa|riflesse|riflessi|cornic|poster|calendario|santin|icona|statu|manichin|stampa', re.I)
from PIL import Image
A, OUT = sys.argv[1:3]
SITO = "https://www.asteonlineitalia.it/#asta/"
L = json.load(open(f"{A}/lista.json")); X = {x['id']: x for x in L}
H = {}
for l in open(f"{A}/haiku_appartamenti.jsonl"):
    d = json.loads(l)
    if d.get('stop') != 'errore': H[d['id']] = d
V = {}
for f in glob.glob(f"{A}/vis_*.jsonl"):
    for l in open(f):
        d = json.loads(l); V[d['id']] = d
T = {}
for f in glob.glob(f"{A}/targhe_0*.jsonl"):
    for l in open(f):
        d = json.loads(l); T[d['id']] = d
SOGLIA_TARGA = float(os.environ.get('SOGLIA_TARGA', '0.9'))
VEICOLI = {'automobile', 'vehicle', 'car', 'van', 'motorcycle', 'scooter', 'truck', 'sportscar', 'license_plate'}

def locale(i):
    """Segnali del controllo gratuito: persona, veicolo/targa, rotazione."""
    d = V.get(i); s = {}
    if d:
        fac = [c for c in d['faces_conf'] + d['t_faces_conf'] if c >= 0.5]
        hum = [c for c in d['hum_conf'] + d['t_hum_conf'] if c >= 0.5]
        if fac or hum: s['persona'] = f"volti {len(fac)}, corpi {len(hum)}"
        lab = {x['l']: x['c'] for x in d.get('labels', [])}
        v = {k: round(c, 2) for k, c in lab.items() if k in VEICOLI and c >= 0.3}
        if v: s['veicolo'] = ', '.join(v)
        r = d['rot']; sc = {a: sum(e['c'] for e in r[a]['top']) for a in r}
        b = max(('90', '270', '180'), key=lambda a: sc[a])
        if sc[b] > sc['0'] + 1.0: s['rotazione'] = b
    t = T.get(i)
    if t and any(x['score'] >= SOGLIA_TARGA for x in t.get('targhe', [])): s['targa'] = max(x['score'] for x in t['targhe'])
    return s

ROT = {'90_orario': 'girarla di 90° in senso orario', '90_antiorario': 'girarla di 90° in senso antiorario', '180': 'capovolta, girarla di 180°'}
M = collections.defaultdict(list)  # motivo -> [(id, testo, urgente)]
buone = []
for x in L:
    i = x['id']; h = H.get(i); e = h and h.get('esito'); s = locale(i); nota = (e or {}).get('nota', '') if e else ''
    if not e:
        vuoto = os.path.exists(x['path']) and os.path.getsize(x['path']) == 0
        M['da guardare'].append((i, 'File VUOTO (0 byte) nel nostro archivio Drive: sul sito la foto non si vede' if vuoto else 'Haiku non ha risposto: da guardare a mano', False)); continue
    tocca = False
    t = e['tipo_immagine']
    if e['persone'] == 'riconoscibile_o_ben_visibile':
        if RITR.search(nota): M['persone'].append((i, 'Volto in un ritratto, foto appesa, quadro o riflesso' + (f' — {nota}' if nota else ''), True, 'ritratti'))
        else: M['persone'].append((i, 'Persona riconoscibile o ben visibile' + (f' — {nota}' if nota else ''), True, 'vere'))
        tocca = True
    elif e['persone'] == 'minuscola_non_riconoscibile':
        M['persone'].append((i, 'Figura piccola, non riconoscibile: da sfocare' + (f' — {nota}' if nota else ''), False)); tocca = True
    elif 'persona' in s:
        M['persone'].append((i, f"Possibile persona vista solo dal controllo gratuito ({s['persona']}); Haiku non la vede", False)); tocca = True
    if e['targa_leggibile']:
        M['targhe'].append((i, 'Targa leggibile' + (f' — {nota}' if nota else ''), True)); tocca = True
    elif 'targa' in s or 'veicolo' in s:
        M['targhe'].append((i, 'Possibile targa o veicolo visto solo dal controllo gratuito' + (f" (veicolo: {s['veicolo']})" if 'veicolo' in s else '') + (f" (riquadro targa {s['targa']:.2f})" if 'targa' in s else ''), False)); tocca = True
    if e['dati_personali_leggibili']:
        M['dati personali'].append((i, 'Nomi, telefoni o documenti leggibili' + (f' — {nota}' if nota else ''), True, 'foto' if t == 'foto' else 'pagine')); tocca = True
    if e['marchio_o_filigrana']:
        M['marchi'].append((i, 'Logo o scritta di un sito/agenzia sulla foto' + (f' — {nota}' if nota else ''), False)); tocca = True
    if t in ('mappa', 'vista_aerea', 'street_view'):
        M['mappe o Street View'].append((i, {'mappa': 'Mappa, catastale o satellitare', 'vista_aerea': 'Vista aerea', 'street_view': 'Immagine di Google Street View'}[t] + (f' — {nota}' if nota else ''), t == 'street_view')); tocca = True
    if t == 'planimetria':
        M['planimetrie'].append((i, 'Planimetria' + (f' — {nota}' if nota else ''), False)); tocca = True
    if t in ('disegno_o_pagina', 'non_mostra_immobile'):
        M['pagine, disegni, non mostrano la casa'].append((i, {'disegno_o_pagina': 'Disegno, pagina o schermata', 'non_mostra_immobile': "Non mostra l'immobile"}[t] + (f' — {nota}' if nota else ''), False)); tocca = True
    hr = e['rotazione_necessaria'] != '0'; lr = 'rotazione' in s
    if hr or lr:
        if hr and lr: tx = f"Storta: {ROT[e['rotazione_necessaria']]} (lo dicono sia Haiku sia il controllo gratuito)"
        elif hr: tx = f"Storta secondo Haiku: {ROT[e['rotazione_necessaria']]} (il controllo gratuito non la vede)"
        else: tx = "Forse storta: la vede solo il controllo gratuito"
        M['da raddrizzare'].append((i, tx, False)); tocca = True
    if e.get('sfocata'):
        M['sfocate'].append((i, 'Molto sfocata, mossa o scura' + (f' — {nota}' if nota else ''), False)); tocca = True
    if e['dubbio'] and not tocca:
        M['da guardare'].append((i, 'Haiku ha un dubbio' + (f': {nota}' if nota else ''), False)); tocca = True
    if not tocca: buone.append(i)

os.makedirs(f"{A}/mini", exist_ok=True)
def mini(i):
    p = f"{A}/mini/{i.replace('/', '_')}.jpg"
    if not os.path.exists(p):
        try: im = Image.open(X[i]['path']); im = im.convert('RGB'); im.thumbnail((360, 360))
        except Exception: im = Image.new('RGB', (360, 270), (200, 200, 200))
        im.save(p, quality=78)
    return p
def cella(i, testo, urg, *_):
    x = X[i]; cl = ' urg' if urg else ''
    return (f'<div class="c{cl}"><img src="file://{html.escape(mini(i))}"><div class="t"><b>Asta {x["asta"]}</b> · foto {x["n"]}'
            f'{" · ONLINE" if x["online"] else " · non online"} · vendita {x["vendita"][:10]}<br>{html.escape(testo)}<br>'
            f'<a href="{x["drive_link"]}">foto originale</a> · <a href="{SITO}{x["asta"]}">scheda sul sito</a></div></div>')
CSS = """<style>body{font-family:Helvetica,Arial;margin:18px;color:#111} h1{font-size:20px;margin:0 0 4px} h2{font-size:16px;margin:16px 0 6px;color:#a00}
p{font-size:11px;margin:2px 0 10px} .g{display:flex;flex-wrap:wrap;gap:8px} .c{width:180px;border:1px solid #ccc;padding:4px;break-inside:avoid;font-size:9px}
.c img{width:180px;height:135px;object-fit:contain;background:#eee} .urg{border:2px solid #c00} a{color:#05c}</style>"""
def ordina(v): return sorted(v, key=lambda r: (not r[2], not X[r[0]]['online'], X[r[0]]['vendita'], r[0]))
def pdf(nome, titolo, sotto, blocchi):
    h = f"<html><head><meta charset='utf-8'>{CSS}</head><body><h1>{html.escape(titolo)}</h1><p>{html.escape(sotto)}</p>"
    for tt, righe in blocchi:
        if not righe: continue
        h += f"<h2>{html.escape(tt)} ({len(righe)})</h2><div class='g'>" + ''.join(cella(*r) for r in righe) + "</div>"
    h += "</body></html>"
    hp = f"{A}/{nome}.html"; open(hp, 'w').write(h)
    subprocess.run(['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '--headless=new', '--disable-gpu', '--allow-file-access-from-files',
                    '--no-pdf-header-footer', f'--print-to-pdf={OUT}/{nome}.pdf', f'file://{hp}'], capture_output=True, timeout=600)
SOTTO = "Controllo automatico (Haiku + controlli gratuiti sul Mac). Nessuna foto è stata tolta o modificata. Bordo rosso = urgente. Ordine: urgenti, poi online, poi vendite più vicine."
urg = [r for k in ('persone', 'targhe', 'dati personali') for r in M[k] if r[2]] + [r for r in M['mappe o Street View'] if r[2]]
pdf('0_PIU_URGENTI', 'Le più urgenti: persone riconoscibili, targhe leggibili, nomi e dati personali, Street View', SOTTO,
    [('Persone vere riconoscibili o ben visibili', ordina([r for r in M['persone'] if r[2] and r[3] == 'vere'])), ('Targhe leggibili', ordina([r for r in M['targhe'] if r[2]])),
     ('Nomi e dati personali su foto', ordina([r for r in M['dati personali'] if r[3] == 'foto'])),
     ('Nomi e dati personali su pagine, planimetrie o catastali pubblicate come foto', ordina([r for r in M['dati personali'] if r[3] == 'pagine'])),
     ('Volti in ritratti, foto appese, quadri o riflessi', ordina([r for r in M['persone'] if r[2] and r[3] == 'ritratti'])), ('Immagini di Google Street View', ordina([r for r in M['mappe o Street View'] if r[2]]))])
NOMI = ['persone', 'targhe', 'dati personali', 'marchi', 'mappe o Street View', 'da raddrizzare', 'sfocate', 'planimetrie', 'pagine, disegni, non mostrano la casa', 'da guardare']
for k, nome in enumerate(NOMI, 1):
    if M[nome]: pdf(f"{k}_{re.sub(r'[^A-Z0-9]+', '_', nome.upper()).strip('_')}", f"Motivo: {nome}", SOTTO, [(nome, ordina(M[nome]))])
random.seed(28); camp = random.sample(buone, min(60, len(buone)))
pdf('99_CAMPIONE_60_BUONE', 'Campione di 60 foto giudicate buone (da verificare a occhio)', 'Scelte a caso tra quelle senza nessun motivo.', [('Buone', ordina([(i, 'Nessun problema trovato', False) for i in camp]))])
cnt = {k: (len(v), sum(1 for r in v if r[2]), sum(1 for r in v if X[r[0]]['online'])) for k, v in M.items()}
json.dump({'motivi': cnt, 'buone': len(buone), 'controllate': len(H), 'totale': len(L), 'senza_locale': sum(1 for i in X if i not in V)}, open(f"{OUT}/conteggi.json", 'w'), indent=1, ensure_ascii=False)
with open(f"{OUT}/ELENCO_FOTO_SEGNALATE.tsv", 'w') as f:
    f.write('motivo\turgente\tasta\tfoto n.\tonline\tvendita\tcosa\tfoto originale\tscheda sul sito\n')
    for k in NOMI:
        for i, t, u, *_ in ordina(M[k]):
            x = X[i]; f.write(f"{k}\t{'sì' if u else ''}\t{x['asta']}\t{x['n']}\t{'sì' if x['online'] else 'no'}\t{x['vendita'][:10]}\t{t}\t{x['drive_link']}\t{SITO}{x['asta']}\n")
print(json.dumps(cnt, ensure_ascii=False), 'buone', len(buone))
