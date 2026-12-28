"""Prova sulle 604 foto della V3: persone (Apple Vision), veicoli (etichette Apple Vision), targhe (YuNet LPD).
Uso: python valuta_veicoli_targhe.py <cartella prova_v3>"""
import json, glob, sys, collections
B = sys.argv[1]
R = {x['id']: x for x in json.load(open(f'{B}/riferimento.json'))}
V = {}
for f in glob.glob(f'{B}/v_0*.jsonl'):
    for l in open(f): d = json.loads(l); V[d['id']] = d
T = {json.loads(l)['id']: json.loads(l) for l in open(f'{B}/targhe.jsonl')}
VEIC = {'automobile', 'vehicle', 'car', 'van', 'motorcycle', 'scooter', 'truck', 'sportscar', 'license_plate'}
ids = [i for i in R if i in V and i in T]
def tab(n, p, v):
    tp = sum(1 for i in ids if p(i) and v(i)); fn = sum(1 for i in ids if not p(i) and v(i)); fp = sum(1 for i in ids if p(i) and not v(i))
    print(f'{n:55s} trovate {sum(1 for i in ids if p(i)):3d} | giuste {tp:3d} mancate {fn:3d} falsi allarmi {fp:3d}')
pers = lambda i: any(c >= 0.5 for c in V[i]['faces_conf'] + V[i]['t_faces_conf'] + V[i]['hum_conf'] + V[i]['t_hum_conf'])
vp = lambda i: R[i]['scarto'] == 'persona' or 'persona_piccola' in R[i]['ritocchi']
print('foto', len(ids))
tab('persone (Apple Vision) vs persone+figure V3', pers, vp)
vt = lambda i: 'targa' in R[i]['ritocchi']
for s in (0.3, 0.5):
    veic = lambda i, s=s: any(x['l'] in VEIC and x['c'] >= s for x in V[i].get('labels', []))
    tab(f'veicolo (etichetta Vision >= {s}) vs targhe V3', veic, vt)
    print('   foto con veicolo:', [i for i in ids if veic(i)])
for s in (0.7, 0.8, 0.9, 0.95):
    tg = lambda i, s=s: any(x['score'] >= s for x in T[i].get('targhe', []))
    tab(f'targa YuNet LPD (soglia {s}, intera+4 parti)', tg, vt)
    tgi = lambda i, s=s: any(x['score'] >= s and x['parte'] == 'intera' for x in T[i].get('targhe', []))
    tab(f'targa YuNet LPD (soglia {s}, solo foto intera)', tgi, vt)
print('secondi YuNet per foto', sum(T[i]['sec'] for i in ids) / len(ids))
