import json,sys,os
from PIL import Image
B,S=sys.argv[1:3]; os.makedirs(S,exist_ok=True)
d={json.loads(l)['id']:json.loads(l) for l in open(f"{B}/decisioni.jsonl")}
lista={x['id']:x for x in json.load(open(f"{B}/lista.json"))}
nomi=[]
for k,v in sorted(d.items()):
    if v['stato']!='approvata': continue
    n=k.replace('/','_'); orig=lista[k]['path']
    fin=[r if os.path.isabs(r) else os.path.join(B,r) for r in v['ritagli']] if v.get('ritagli') else ([orig] if v['copia']=='originale' else [os.path.join(B,v['copia'])])
    ims=[Image.open(orig).convert('RGB')]+[Image.open(f).convert('RGB') for f in fin]
    for im in ims: im.thumbnail((1100,1100))
    W=Image.new('RGB',(sum(i.width for i in ims)+10*len(ims),max(i.height for i in ims)),'white');x=0
    for im in ims: W.paste(im,(x,0)); x+=im.width+10
    W.save(f"{S}/{n}.jpg",quality=85); nomi.append(n)
fs=nomi
for g in range(0,len(fs),3):
    ims=[Image.open(f"{S}/{f}.jpg") for f in fs[g:g+3]]
    for im in ims: im.thumbnail((1600,560))
    W=Image.new('RGB',(1600,sum(i.height+10 for i in ims)),'white');y=0
    for im in ims: W.paste(im,(0,y));y+=im.height+10
    W.save(f"{S}/_g{g//3:02d}.jpg",quality=88); print(g//3,fs[g:g+3])
