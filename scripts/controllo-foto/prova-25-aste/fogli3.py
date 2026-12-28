import json, os, glob, textwrap, shutil
from PIL import Image, ImageDraw, ImageFont
rows=json.load(open('classifica3.json')); aste=json.load(open('aste.json'))
B=glob.glob(os.path.expanduser("~/Library/CloudStorage/GoogleDrive-*/Il mio Drive/00_CENTRO_PROGETTI_DANIELE/01_PROGETTI/14_SAAS_ASTE_IMMOBILIARI/03_LAVORI_IN_CORSO"))[0]
D=os.path.join(B,"2026-12-27_PROVA_FOTO_PVP_25_ASTE_V3"); os.makedirs(D,exist_ok=True)
F=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial.ttf',15); FB=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Bold.ttf',22)
COL={'galleria':(0,130,0),'oltre il limite':(0,80,200),'quasi doppione':(150,100,0),'scartata':(200,0,0),'copia tolta':(110,110,110)}
TIT={'galleria':'GALLERIA, nell\'ordine del sito','oltre il limite':'OLTRE IL LIMITE (pronte, non in galleria)','quasi doppione':'QUASI DOPPIONI TOLTI','scartata':'SCARTATE','copia tolta':'COPIE TOLTE'}
SUB={'galleria':'1_GALLERIA','oltre il limite':'2_OLTRE_IL_LIMITE','quasi doppione':'3_QUASI_DOPPIONI','scartata':'4_SCARTATE','copia tolta':'5_COPIE_TOLTE'}
def gruppo(r): return 'galleria' if r['esito'] in ('proposta','ritoccata') else r['esito']
def cart(a):
    l,cat,tip,com,pr,dv,st=aste[a]; return f"{a}_{''.join(c for c in com if c.isalpha())[:20]}_{tip.strip('{}').split(',')[0]}"
per={}
for r in rows: per.setdefault(r['asta'],[]).append(r)
for a,rs in per.items():
    if os.environ.get("SOLO") and a not in os.environ["SOLO"].split(","): continue
    base=os.path.join(D,cart(a)); 
    if os.path.isdir(base): shutil.rmtree(base)
    for r in rs:
        g=gruppo(r); sub=os.path.join(base,SUB[g]); os.makedirs(sub,exist_ok=True)
        src=f"out/{a}/{r['file']}"; dopo=r.get('dopo_src')
        nome=(f"{r['ordine']:02d}_{r['tipo']}_" if g=='galleria' else '')+r['file']
        shutil.copy2(dopo or src, os.path.join(sub,nome))
        if dopo:
            os.makedirs(os.path.join(sub,'prima_del_ritocco'),exist_ok=True); shutil.copy2(src,os.path.join(sub,'prima_del_ritocco',nome))
        r['nella_cartella']=f"{cart(a)}/{SUB[g]}/{nome}"
    T=300; C=5; W=C*T; dis=[]; y=10
    for g in TIT:
        L=[r for r in rs if gruppo(r)==g]
        if g=='galleria': L.sort(key=lambda r:r['ordine'])
        if not L: continue
        dis.append(('t',g,y)); y+=36; x=0; hm=0
        for r in L:
            due=bool(r.get('dopo_src')) and g in ('galleria',)
            cw=2 if due else 1
            if x+cw*T>W: y+=hm; x=0; hm=0
            testo=r['perche'] if (g!='galleria' or due or r.get('in_fondo') or 'Righe' in r['perche']) else ''
            righe=textwrap.wrap(testo,width=38*cw)[:6]
            h=T+20+18*max(1,len(righe))+8; dis.append(('i',(r,righe,cw,g),(x,y))); x+=cw*T; hm=max(hm,h)
        y+=hm+10
    S=Image.new('RGB',(W,y+10),'white'); d=ImageDraw.Draw(S); com=aste[a][3]
    for k,v,p in dis:
        if k=='t': d.text((8,p),f"{TIT[v]} — asta {a}, {com}",fill=COL[v],font=FB); continue
        r,righe,cw,g=v; x,yy=p
        if cw==2:
            p1=Image.open(f"out/{a}/{r['file']}"); p1.thumbnail((T-8,T-8)); p2=Image.open(r['dopo_src']); p2.thumbnail((T-8,T-8))
            S.paste(p1,(x+4,yy+4)); S.paste(p2,(x+T+4,yy+4)); d.text((x+6,yy+6),'PRIMA',fill='white',font=FB); d.text((x+T+6,yy+6),'DOPO',fill='white',font=FB)
        else:
            im=Image.open(r.get('dopo_src') or f"out/{a}/{r['file']}"); im.thumbnail((T-8,T-8)); S.paste(im,(x+4,yy+4))
        d.rectangle([x+2,yy+2,x+cw*T-3,yy+T-3],outline=COL[g],width=3)
        lab=(f"{r['ordine']}. {r['tipo_nome']} — " if g=='galleria' else '')+r['file']
        d.text((x+4,yy+T),lab,fill='black',font=F)
        for i,t in enumerate(righe): d.text((x+4,yy+T+18+18*i),t,fill=COL[g],font=F)
    S.save(os.path.join(base,f"2026-12-27_FOGLIO_{a}.jpg"),quality=80)
json.dump(rows,open('classifica3.json','w'),indent=1)
print(D,len(per))
