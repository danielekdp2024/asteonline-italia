import json, os, glob, textwrap
from PIL import Image, ImageDraw, ImageFont
rows=json.load(open('classifica2.json')); aste=json.load(open('aste.json'))
B=glob.glob(os.path.expanduser("~/Library/CloudStorage/GoogleDrive-*/Il mio Drive/00_CENTRO_PROGETTI_DANIELE/01_PROGETTI/14_SAAS_ASTE_IMMOBILIARI/03_LAVORI_IN_CORSO"))[0]
D=os.path.join(B,"2026-12-26_PROVA_FOTO_PVP_25_ASTE_V2")
F=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial.ttf',15); FB=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Bold.ttf',22)
COL={'proposta':(0,130,0),'ritoccata':(120,0,160),'da sistemare':(200,120,0),'da decidere':(0,80,200),'scartata':(200,0,0),'copia tolta':(110,110,110)}
TIT={'proposta':'PROPOSTE','ritoccata':'RITOCCATE (prima | dopo): da approvare','da sistemare':'DA SISTEMARE','da decidere':'DA DECIDERE','scartata':'SCARTATE','copia tolta':'COPIE PIÙ PICCOLE TOLTE'}
SUB={'proposta':'1_PROPOSTE','ritoccata':'2_RITOCCATE','da sistemare':'3_DA_SISTEMARE','da decidere':'4_DA_DECIDERE','scartata':'5_SCARTATE','copia tolta':'6_COPIE_TOLTE'}
ORD=list(TIT)
def cart(a):
    l,cat,tip,com,pr,dv,st=aste[a]; return f"{a}_{''.join(c for c in com if c.isalpha())[:20]}_{tip.strip('{}').split(',')[0]}"
def src(r): return f"out/{r['asta']}/{r['file']}"
per={}
for r in rows: per.setdefault(r['asta'],[]).append(r)
for a,rs in per.items():
    os.makedirs(os.path.join(D,cart(a)),exist_ok=True)
    for r in rs:
        sub=os.path.join(D,cart(a),SUB[r['esito']]); os.makedirs(sub,exist_ok=True)
        if r['esito']=='ritoccata':
            Image.open(f"ritoccate/{a}__{r['file']}").save(os.path.join(sub,r['file'].replace('.jpg','_raddrizzata.jpg')),quality=92)
            r['file_dopo']=f"{cart(a)}/{SUB[r['esito']]}/"+r['file'].replace('.jpg','_raddrizzata.jpg')
        else:
            Image.open(src(r)).save(os.path.join(sub,r['file']),quality=95) if False else __import__('shutil').copy2(src(r),os.path.join(sub,r['file']))
            r['file_dopo']=f"{cart(a)}/{SUB[r['esito']]}/{r['file']}"
    # foglio
    T=300; C=5; blocchi=[]
    for e in ORD:
        g=[r for r in rs if r['esito']==e]
        if not g: continue
        cw=2 if e=='ritoccata' else 1
        celle=[]; 
        for r in g:
            if e=='ritoccata':
                p=Image.open(src(r)); p.thumbnail((T-8,T-8)); q2=Image.open(f"ritoccate/{a}__{r['file']}"); q2.thumbnail((T-8,T-8))
                im=Image.new('RGB',(2*T,T),'white'); im.paste(p,(4,4)); im.paste(q2,(T+4,4))
            else:
                im=Image.open(src(r)); im.thumbnail((T-8,T-8))
            righe=[] if e=='proposta' else textwrap.wrap(r['perche'],width=38*cw)[:5]
            celle.append((im,r,righe,cw))
        blocchi.append((e,celle))
    # impaginazione
    rows_px=[]; y=10; W=C*T; disegni=[]
    for e,celle in blocchi:
        disegni.append(('tit',e,y)); y+=36; x=0; hmax=0
        for im,r,righe,cw in celle:
            if x+cw*T>W: y+=hmax; x=0; hmax=0
            h=T+20+18*max(1,len(righe))+8
            disegni.append(('img',(im,r,righe,cw),(x,y))); x+=cw*T; hmax=max(hmax,h)
        y+=hmax+10
    S=Image.new('RGB',(W,y+10),'white'); d=ImageDraw.Draw(S)
    l,cat,tip,com,pr,dv,st=aste[a]
    for k,v,pos in disegni:
        if k=='tit': d.text((8,pos),f"{TIT[v]} — asta {a}, {com}",fill=COL[v],font=FB); continue
        im,r,righe,cw=v; x,yy=pos
        S.paste(im,(x+4,yy+4)); d.rectangle([x+2,yy+2,x+cw*T-3,yy+T-3],outline=COL[r['esito']],width=3)
        d.text((x+4,yy+T),r['file'],fill='black',font=F)
        for i,t in enumerate(righe): d.text((x+4,yy+T+18+18*i),t,fill=COL[r['esito']],font=F)
    S.save(os.path.join(D,cart(a),f"2026-12-26_FOGLIO_{a}.jpg"),quality=80)
    for r in rs: r['cartella']=cart(a)
json.dump(rows,open('classifica2.json','w'),indent=1)
print(D, len(per))
