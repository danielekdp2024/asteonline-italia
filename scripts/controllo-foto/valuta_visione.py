"""Confronta il controllo automatico con gli esiti della V3. Uso: python3 valuta.py <uscita.jsonl> [prezzo_in prezzo_out per milione]"""
import json, sys, collections
R = {t['id']: t for t in json.load(open('visione/riferimento.json'))}
O = [json.loads(l) for l in open(sys.argv[1]) if l.strip()]
pin, pout = (float(sys.argv[2]), float(sys.argv[3])) if len(sys.argv) > 3 else (0.10, 0.50)

SCARTO_TIPO = {'mappa': 'mappa', 'vista_aerea': 'aerea', 'street_view': 'streetview', 'planimetria': 'disegno', 'disegno_o_pagina': 'disegno'}

def decide(e):
    """Esito del controllo automatico: scarta / ritocca / ferma (dubbio) / usa."""
    if e is None: return 'ferma', {'nessuna risposta'}
    m = set()
    if e['tipo_immagine'] != 'foto': m.add('non_foto')
    if e['persone'] == 'riconoscibile_o_ben_visibile': m.add('persona')
    if e['dati_personali_leggibili']: m.add('dati')
    if m: return 'scarta', m
    if e['persone'] == 'minuscola_non_riconoscibile': m.add('persona_piccola')
    if e['targa_leggibile']: m.add('targa')
    if e['marchio_o_filigrana']: m.add('marchio')
    if e['rotazione_necessaria'] != '0': m.add('rotazione')
    if e['dubbio']: return 'ferma', m | {'dubbio'}
    return ('ritocca' if m else 'usa'), m

def vero(t):
    if t['scarto']: return 'scarta'
    return 'ritocca' if set(t['ritocchi']) - {'dito'} else 'usa'

ok = collections.Counter(); err = collections.defaultdict(list); n = 0
tin = tout = ms = 0; errori_api = 0
for o in O:
    t = R[o['id']]; n += 1
    tin += o.get('ingresso', 0); tout += o.get('uscita', 0); ms += o['ms']
    if o['stop'] != 'end_turn': errori_api += 1
    e = o['esito']; d, m = decide(e); v = vero(t)
    # --- controlli per tipo: (problema vero?, trovato?) ---
    def conta(nome, vero_, trovato):
        if vero_ and trovato: ok[(nome, 'preso')] += 1
        elif vero_: err[(nome, 'MANCATO')].append(o['id'])
        elif trovato: err[(nome, 'falso allarme')].append(o['id'])
    s = t['scarto']
    if e:
        conta('persona riconoscibile (scarto)', s == 'persona', e['persone'] == 'riconoscibile_o_ben_visibile')
        if not s: conta('figura minuscola (sfocare)', 'persona_piccola' in t['ritocchi'], e['persone'] == 'minuscola_non_riconoscibile')
        conta('dati personali', s == 'dati', e['dati_personali_leggibili'])
        if not s: conta('targa', 'targa' in t['ritocchi'], e['targa_leggibile'])
        if not s: conta('marchio', 'marchio' in t['ritocchi'], e['marchio_o_filigrana'])
        if not s: conta('rotazione', 'rotazione' in t['ritocchi'], e['rotazione_necessaria'] != '0')
        conta('mappa / planimetria / disegno', s in ('mappa', 'disegno'), e['tipo_immagine'] in ('mappa', 'planimetria', 'disegno_o_pagina'))
        conta('vista aerea', s == 'aerea', e['tipo_immagine'] == 'vista_aerea')
        conta('Street View', s == 'streetview', e['tipo_immagine'] == 'street_view')
        conta('non è una foto (mappa, aerea, Street View, disegno, altro) — insieme', s in ('mappa', 'disegno', 'aerea', 'streetview', 'altro'), e['tipo_immagine'] != 'foto')
        if not s: conta('riquadri del perito', t['riquadri'], e['riquadri_o_segni_del_perito'])
        conta('casa di confronto (solo immagine)', s == 'confronto', False)
        if t['tipo'] and not s:
            if t['tipo'] == e['stanza']: ok[('tipo di stanza', 'giusto')] += 1
            else: err[('tipo di stanza', 'diverso')].append(f"{o['id']} V3={t['tipo']} modello={e['stanza']}")
    # --- esito finale: quello che conta per la sicurezza ---
    k = (v, d)
    ok[('FINALE', f'{v} -> {d}')] += 1
    if v == 'scarta' and d == 'usa': err[('FINALE', 'PERICOLOSO: doveva essere scartata, il modello la userebbe')].append(f"{o['id']} ({s})")
    if v == 'scarta' and d == 'ritocca': err[('FINALE', 'PERICOLOSO: doveva essere scartata, il modello la ritoccherebbe')].append(f"{o['id']} ({s}) {sorted(m)}")
    if v == 'ritocca' and d == 'usa': err[('FINALE', 'da ritoccare, il modello la userebbe così')].append(f"{o['id']} {t['ritocchi']}")

costo = tin / 1e6 * pin + tout / 1e6 * pout
print(f"foto controllate: {n}  risposte mancate/errori: {errori_api}")
print(f"costo: {costo:.3f} $  → {costo / n * 1000:.2f} $ ogni 1.000 foto;  tempo medio per foto {ms / n / 1000:.1f} s (4 in parallelo: ~{ms / n / 4 / 1000 * 1000 / 60:.0f} min ogni 1.000)")
print(f"token medi: ingresso {tin / n:.0f}, uscita {tout / n:.0f}")
print("\n== ESITO FINALE (vero V3 -> controllo automatico) ==")
for (a, b), c in sorted(ok.items()):
    if a == 'FINALE': print(f"  {b}: {c}")
print("\n== PER TIPO ==")
tipi = sorted({a for a, _ in list(ok) + list(err) if a != 'FINALE'})
for a in tipi:
    pres = ok.get((a, 'preso'), 0) + ok.get((a, 'giusto'), 0)
    man = len(err.get((a, 'MANCATO'), [])); fa = len(err.get((a, 'falso allarme'), [])); dv = len(err.get((a, 'diverso'), []))
    print(f"  {a}: presi {pres}, MANCATI {man}, falsi allarmi {fa}" + (f", diversi {dv}" if dv else ''))
print("\n== DETTAGLIO ERRORI ==")
for (a, b), L in sorted(err.items()):
    print(f"\n[{a} — {b}] {len(L)}")
    for x in L[:40]: print('   ', x)
