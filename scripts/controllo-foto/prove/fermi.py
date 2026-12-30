import json,sys,os,glob
from PIL import Image
B,out=sys.argv[1],sys.argv[2]
L={x['id']:x['path'] for x in json.load(open(f"{B}/lista.json"))}
ims=[]
for l in open(f"{B}/esiti.jsonl"):
    e=json.loads(l)
    if e['stato']!='da_guardare': continue
    n=e['id'].replace('/','_')
    fs=sorted(glob.glob(f"{B}/dopo*/{n}*.jpg"))
    f=fs[-1] if fs else L[e['id']]
    a=Image.open(L[e['id']]).convert('RGB'); b=Image.open(f).convert('RGB')
    for im in (a,b): im.thumbnail((700,520))
    W=Image.new('RGB',(a.width+b.width+10,max(a.height,b.height)),'white'); W.paste(a,(0,0)); W.paste(b,(a.width+10,0)); ims.append((e['id'],os.path.basename(f),W))
for i in range(0,len(ims),3):
    g=ims[i:i+3]; H=sum(w.height+10 for _,_,w in g); M=Image.new('RGB',(1420,H),'white'); y=0
    for k,f,w in g: M.paste(w,(0,y)); y+=w.height+10; print(i//3,k,f)
    M.save(f"{out}_{i//3}.jpg",quality=85)
