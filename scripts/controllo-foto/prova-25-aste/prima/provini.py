import json,glob,os,collections
from PIL import Image,ImageDraw,ImageFont
D=glob.glob(os.path.expanduser("~/Library/CloudStorage/GoogleDrive-*/Il mio Drive/00_CENTRO_PROGETTI_DANIELE/01_PROGETTI/14_SAAS_ASTE_IMMOBILIARI/03_LAVORI_IN_CORSO/2026-12-27_PROVA_FOTO_PVP_25_ASTE_V3"))[0]
r=json.load(open('classifica3.json'))
g=collections.defaultdict(list)
for x in r:
    if x['esito'] in('proposta','ritoccata'): g[x['asta']].append(x)
A=sorted(g); T=150; F=ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc',14)
for k in range(0,len(A),5):
    blk=A[k:k+5]; W=130+20*(T+6); H=len(blk)*(T+26)
    im=Image.new('RGB',(W,H),'white'); d=ImageDraw.Draw(im)
    for i,a in enumerate(blk):
        y=i*(T+26); d.text((4,y+60),a,fill='black',font=F)
        for j,x in enumerate(sorted(g[a],key=lambda x:x['ordine'])):
            p=D+'/'+x['nella_cartella']
            try: t=Image.open(p).convert('RGB'); t.thumbnail((T,T)); im.paste(t,(130+j*(T+6),y))
            except Exception as e: d.text((130+j*(T+6),y+40),'??',fill='red',font=F)
            d.text((130+j*(T+6),y+T+4),f"{x['ordine']} {x['tipo'][:10]}",fill='blue',font=F)
    im.save(f'prima/provini_{k//5+1}.jpg',quality=80); print(f'prima/provini_{k//5+1}.jpg',blk)
