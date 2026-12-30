import json,sys,os
from PIL import Image
B,k,x0,y0,x1,y1,out=sys.argv[1],sys.argv[2],*map(float,sys.argv[3:7]),sys.argv[7]
d={json.loads(l)['id']:json.loads(l) for l in open(f"{B}/decisioni.jsonl")}
lista={x['id']:x for x in json.load(open(f"{B}/lista.json"))}
v=d[k]; o=Image.open(lista[k]['path']).convert('RGB')
f=v['copia'] if v['copia']!='originale' else lista[k]['path']
f=f if os.path.isabs(f) else os.path.join(B,f)
a=Image.open(f).convert('RGB')
ims=[]
for im in (o,a):
    W,H=im.size; c=im.crop((int(x0*W),int(y0*H),int(x1*W),int(y1*H))); c=c.resize((c.width*3,c.height*3)) if c.width<400 else c; ims.append(c)
W=Image.new('RGB',(sum(i.width for i in ims)+10,max(i.height for i in ims)),'white'); W.paste(ims[0],(0,0)); W.paste(ims[1],(ims[0].width+10,0)); W.save(out); print(v['stato'],v.get('copia'),o.size,a.size)
