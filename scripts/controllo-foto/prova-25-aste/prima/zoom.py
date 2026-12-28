import json,glob,os,sys
from PIL import Image,ImageDraw,ImageFont
D=glob.glob(os.path.expanduser("~/Library/CloudStorage/GoogleDrive-*/Il mio Drive/00_CENTRO_PROGETTI_DANIELE/01_PROGETTI/14_SAAS_ASTE_IMMOBILIARI/03_LAVORI_IN_CORSO/2026-12-27_PROVA_FOTO_PVP_25_ASTE_V3"))[0]
r=json.load(open('classifica3.json')); F=ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc',20)
C=[a.split(':') for a in sys.argv[2:]]; T=360
rows=[(a,[int(n) for n in ns.split(',')]) for a,ns in C]
im=Image.new('RGB',(150+4*(T+8),len(rows)*(T+30)),'white'); d=ImageDraw.Draw(im)
for i,(a,ns) in enumerate(rows):
    y=i*(T+30); d.text((4,y+150),a,fill='black',font=F)
    g={x['ordine']:x for x in r if x['asta']==a and x['esito'] in('proposta','ritoccata')}
    for j,n in enumerate(ns):
        t=Image.open(D+'/'+g[n]['nella_cartella']).convert('RGB'); t.thumbnail((T,T)); im.paste(t,(150+j*(T+8),y))
        d.text((150+j*(T+8),y+T+4),f"{n} {g[n]['tipo']}",fill='blue',font=F)
im.save(sys.argv[1],quality=80)
