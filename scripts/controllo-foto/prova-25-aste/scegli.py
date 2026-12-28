import json, re, os, collections
from PIL import Image
r=json.load(open('estratte.json')); q=json.load(open('q25.json'))
NO=re.compile(r'mappa|planim|frazionament|visur|estratto|individuazione|aerofotogramm|copertina|ordinanz|avviso|1302507s|26581535s|approfondimento|chiarimenti|PRG', re.I)
def tipo(a,al): return next(x[1] for x in q[a]['allegati'] if str(x[0])==al)
def dh(p):
    im=Image.open(p).convert('L').resize((9,8)); px=list(im.getdata())
    return sum(1<<i for i in range(64) if px[(i//8)*9+i%8] > px[(i//8)*9+i%8+1])
sel={}
per=collections.defaultdict(list)
for x in r:
    if x['scarto']: continue
    per[x['asta']].append(x)
for a in q:
    xs=per.get(a,[])
    prim=[x for x in xs if tipo(a,x['allegato']) not in ('PERIZ','STIMA') and not NO.search(x['nome'])]
    fonte='PDF/PNG di foto sul PVP'
    if not prim:
        prim=[x for x in xs if tipo(a,x['allegato']) in ('PERIZ','STIMA')]; fonte='foto dentro la perizia'
    vis=[]; out=[]
    for x in sorted(prim,key=lambda x:(x['allegato'],x['pagina'],x['pos'])):
        h=dh(f"out/{a}/{x['file']}")
        if any(bin(h^g).count('1')<=4 for g in vis): x['doppia']=1; continue
        vis.append(h); out.append(x)
    sel[a]={'fonte':fonte if out else 'nessuna foto sul PVP','foto':out}
    print(a, sel[a]['fonte'], len(out), len(prim)-len(out),'doppie')
json.dump(sel,open('scelte.json','w'),indent=1)
print(sum(len(v['foto']) for v in sel.values()))
