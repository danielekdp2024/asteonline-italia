import json, re, collections
from PIL import Image
r=json.load(open('estratte.json')); q=json.load(open('q25.json'))
NO=re.compile(r'mappa|planim|frazionament|visur|estratto|individuazione|aerofotogramm|copertina|ordinanz|avviso|1302507s|26581535s|approfondimento|chiarimenti|PRG', re.I)
def tipo(a,al): return next(x[1] for x in q[a]['allegati'] if str(x[0])==al)
def dh(p):
    im=Image.open(p).convert('L').resize((9,8)); px=list(im.get_flattened_data()) if hasattr(im,'get_flattened_data') else list(im.getdata())
    return sum(1<<i for i in range(64) if px[(i//8)*9+i%8] > px[(i//8)*9+i%8+1])
per=collections.defaultdict(list)
for x in r:
    if not x['scarto']: per[x['asta']].append(x)
sel={}; tolte=[]
for a in q:
    xs=per.get(a,[])
    perizia=[x for x in xs if tipo(a,x['allegato']) in ('PERIZ','STIMA')]
    prim=[x for x in xs if x not in perizia and (not NO.search(x['nome']) or re.search('foto',x['nome'],re.I))]
    fonte='PDF/PNG di foto sul PVP' if prim else ('foto dentro la perizia' if perizia else 'nessuna foto sul PVP')
    cand=prim+perizia if prim else perizia
    for x in cand: x['h_']=dh(f"out/{a}/{x['file']}")
    ordn=sorted(cand,key=lambda x:-x['w']*x['h'])
    ten=[]
    for x in ordn:
        g=next((t for t in ten if bin(t['h_']^x['h_']).count('1')<=6),None)
        if g: tolte.append((a,x['file'],g['file'])); continue
        ten.append(x)
    # dalla perizia entrano solo copie più grandi di foto già nel PDF di foto
    if prim:
        ok=[]
        for x in ten:
            if x in perizia:
                if any(bin(x['h_']^y['h_']).count('1')<=6 for y in prim): ok.append(x)
            else: ok.append(x)
        ten=ok
    ten.sort(key=lambda x:(x['allegato'],x['pagina'],x['pos']))
    for x in ten: x.pop('h_',None)
    sel[a]={'fonte':fonte,'foto':ten}
    print(a,fonte,len(ten))
json.dump(sel,open('scelte.json','w'),indent=1); json.dump(tolte,open('doppie_tolte.json','w'),indent=0)
print('totale',sum(len(v['foto']) for v in sel.values()),'copie piccole tolte',len(tolte))
