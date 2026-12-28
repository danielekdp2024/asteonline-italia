import json,glob,re,sys,collections
R={x['id']:x for x in json.load(open('../visione/riferimento.json'))}
V={}
for f in glob.glob('v_*.jsonl'):
    for l in open(f):
        try: d=json.loads(l); V[d['id']]=d
        except: pass
ids=[i for i in R if i in V]
PL=re.compile(r'\b([A-Z]{2})\s?[-·.]?\s?(\d{3})\s?[-·.]?\s?([A-Z]{2})\b')
def area(b): return b[2]*b[3]
def esito(d, F=0.5, Hc=0.5, tile=True, minA=0.0):
    fac=[b for b,c in zip(d['faces'],d['faces_conf']) if c>=F]
    hum=[b for b,c in zip(d['humans'],d['hum_conf']) if c>=Hc]
    if tile:
        fac+= [b for b,c in zip(d['t_faces'],d['t_faces_conf']) if c>=F]
        hum+= [b for b,c in zip(d['t_humans'],d['t_hum_conf']) if c>=Hc]
    pers=[b for b in fac+hum if area(b)>=minA]
    return pers
def targa(d):
    for t in d['text']:
        s=t['s'].upper().replace('O','0') 
        s2=t['s'].upper()
        if PL.search(s2) or re.search(r'\b[A-Z]{2}\s?\d{3}\s?[A-Z]{2}\b',s2): return t['s']
    return None
def rot(d, k=2.0, cls=0.0):
    r=d['rot']; base=r['0']
    best=None
    for a in ('90','180','270'):
        x=r[a]
        sc=0
        if x['txt']>max(3,k*base['txt']): sc+=1
        if x['faces']>base['faces']: sc+=1
        if x['hum']>base['hum']+0.3 and x['hum']>0.5: sc+=1
        if cls and x['top'] and base['top'] and x['top'][0]['c']>base['top'][0]['c']+cls: sc+=1
        if sc and (best is None or sc>best[1]): best=(a,sc)
    return best
def tabella(nome, pred, vero):
    tp=sum(1 for i in ids if pred(i) and vero(i)); fn=sum(1 for i in ids if not pred(i) and vero(i)); fp=sum(1 for i in ids if pred(i) and not vero(i))
    return f"{nome:40s} presi {tp:3d}  mancati {fn:3d}  falsi allarmi {fp:3d}"
vp=lambda i: R[i]['scarto']=='persona'; vpp=lambda i: 'persona_piccola' in R[i]['ritocchi']
vt=lambda i: 'targa' in R[i]['ritocchi']; vr=lambda i: 'rotazione' in R[i]['ritocchi']
print('foto analizzate',len(ids))
for F,Hc,tile in [(0.5,0.5,False),(0.5,0.5,True),(0.7,0.7,True),(0.8,0.8,True),(0.6,0.9,True)]:
    P={i:esito(V[i],F,Hc,tile) for i in ids}
    print(f'-- persone soglia volto {F} corpo {Hc} parti={tile}')
    print(tabella(' persona riconoscibile (da scartare)',lambda i:bool(P[i]),vp))
    print(tabella(' figura minuscola (da ritoccare)',lambda i:bool(P[i]),vpp))
    print(tabella(' persona o figura, insieme',lambda i:bool(P[i]),lambda i:vp(i) or vpp(i)))
T={i:targa(V[i]) for i in ids}
print(tabella('targa (testo con formato targa)',lambda i:bool(T[i]),vt)); print([ (i,T[i]) for i in ids if T[i]][:20])
for k,cls in [(2,0),(3,0),(2,0.15),(5,0)]:
    print(tabella(f'rotazione k={k} cls={cls}',lambda i:bool(rot(V[i],k,cls)),vr))
sec=[V[i]['sec'] for i in ids]; print('secondi medi per foto (un processo)',sum(sec[1:])/max(1,len(sec)-1))
