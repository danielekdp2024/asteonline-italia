import json,glob,os
from PIL import Image,ImageDraw,ImageFont
D=glob.glob(os.path.expanduser("~/Library/CloudStorage/GoogleDrive-*/Il mio Drive/00_CENTRO_PROGETTI_DANIELE/01_PROGETTI/14_SAAS_ASTE_IMMOBILIARI/03_LAVORI_IN_CORSO/2026-12-27_PROVA_FOTO_PVP_25_ASTE_V3"))[0]
r=json.load(open('classifica3.json')); P=json.load(open('prima/prima_foto.json'))
F=ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc',18); Fb=ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc',26)
A=sorted({x['asta'] for x in r}); T=300; C=3  # per riga: nuova grande + vecchia piccola
def img(x):
    src=x.get('dopo_src') or f"out/{x['asta']}/{x['file']}"; t=Image.open(src).convert('RGB'); return t
cells=[]
for a in A:
    g={x['ordine']:x for x in r if x['asta']==a and x['esito'] in('proposta','ritoccata')}
    nuova=g[1]; vecchia=None
    if a in P:
        # la vecchia prima foto: quella che era 1 prima della scelta = la prima della lista senza la scelta
        vecchia=g[2]
    cells.append((a,nuova,vecchia))
W=C*(2*T+40); H=((len(cells)+C-1)//C)*(T+70)+60
im=Image.new('RGB',(W,H),'white'); d=ImageDraw.Draw(im)
d.text((10,10),"PRIMA FOTO (quella degli elenchi) — 25 aste. A sinistra la nuova; a destra, se cambiata, quella di prima.",fill='black',font=Fb)
for i,(a,n,v) in enumerate(cells):
    x0=(i%C)*(2*T+40)+10; y0=60+(i//C)*(T+70)
    t=img(n); t.thumbnail((T,T)); im.paste(t,(x0,y0))
    d.text((x0,y0+T+4),f"{a}: {n['tipo_nome']}"+("  — CAMBIATA" if v else "  — confermata"),fill='darkgreen' if v else 'black',font=F)
    if v:
        t=img(v); t.thumbnail((T*2//3,T*2//3)); im.paste(t,(x0+T+10,y0+T//3))
        d.text((x0+T+10,y0+T//3-22),"prima era:",fill='gray',font=F)
im.save(os.path.join(D,'2026-12-27_PRIME_FOTO_25_ASTE.jpg'),quality=82); im.save('prima/prime.jpg',quality=60); print('ok')
