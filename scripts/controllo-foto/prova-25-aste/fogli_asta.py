import json, os, glob
from PIL import Image, ImageDraw, ImageFont
rows=json.load(open('classifica.json'))
D=glob.glob(os.path.expanduser("~/Library/CloudStorage/GoogleDrive-*/Il mio Drive/00_CENTRO_PROGETTI_DANIELE/01_PROGETTI/14_SAAS_ASTE_IMMOBILIARI/03_LAVORI_IN_CORSO/2026-12-26_PROVA_FOTO_PVP_25_ASTE"))[0]
F=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial.ttf',14)
COL={'proposta':(0,130,0),'da sistemare':(200,120,0),'da decidere':(0,80,200),'scartata':(200,0,0)}
ORD=['proposta','da sistemare','da decidere','scartata']
per={}
for r in rows: per.setdefault(r['asta'],[]).append(r)
for a,rs in per.items():
    rs.sort(key=lambda r:(ORD.index(r['esito']),r['file'])); T=300; C=5; R=(len(rs)+C-1)//C
    S=Image.new('RGB',(C*T,R*(T+36)),'white'); d=ImageDraw.Draw(S)
    for i,r in enumerate(rs):
        im=Image.open(f"out/{a}/{r['file']}"); im.thumbnail((T-8,T-8)); x=(i%C)*T; y=(i//C)*(T+36)
        S.paste(im,(x+4,y+4)); d.rectangle([x+2,y+2,x+T-3,y+T-3],outline=COL[r['esito']],width=3)
        d.text((x+4,y+T),f"{r['esito'].upper()} {r['motivo']}"[:40],fill=COL[r['esito']],font=F)
        d.text((x+4,y+T+16),r['file'][:40],fill='black',font=F)
    S.save(os.path.join(D,rs[0]['cartella'].split('/')[0],f"2026-12-26_FOGLIO_{a}.jpg"),quality=80)
print(len(per))
