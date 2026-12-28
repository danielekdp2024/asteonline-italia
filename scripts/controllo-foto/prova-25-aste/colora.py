import json, cv2, numpy as np
cop=json.load(open('colori.json')); res=[]
def ist_match(src, ref):
    s=src.ravel(); r=ref.ravel()
    sv,si,sc=np.unique(s,return_inverse=True,return_counts=True); rv,rc=np.unique(r,return_counts=True)
    sq=np.cumsum(sc)/s.size; rq=np.cumsum(rc)/r.size
    return np.interp(sq,rq,rv)[si].reshape(src.shape)
for a,col,bn in cop:
    C=cv2.imread(f'out/{a}/{col}'); B=cv2.imread(f'out/{a}/{bn}',0)
    cg=cv2.cvtColor(C,cv2.COLOR_BGR2GRAY)
    best=(-1,None,None)
    # la piccola a colori, ingrandita, cercata dentro la grande (lavoro a 1/2 per velocità)
    Bs=cv2.resize(B,None,fx=.5,fy=.5,interpolation=cv2.INTER_AREA)
    for k in np.linspace(.6,1.0,17):
        w=int(Bs.shape[1]*k); h=int(cg.shape[0]*w/cg.shape[1])
        if h>Bs.shape[0] or w<20: continue
        T=cv2.resize(cg,(w,h),interpolation=cv2.INTER_CUBIC)
        m=cv2.matchTemplate(Bs,T,cv2.TM_CCOEFF_NORMED); _,v,_,loc=cv2.minMaxLoc(m)
        if v>best[0]: best=(v,(loc[0]*2,loc[1]*2,w*2,h*2),k)
    v,(x,y,w,h),k=best
    Bc=B[y:y+h,x:x+w]; h,w=Bc.shape
    Cu=cv2.resize(C,(w,h),interpolation=cv2.INTER_CUBIC)
    lab=cv2.cvtColor(Cu,cv2.COLOR_BGR2LAB).astype(np.float32)
    L=ist_match(Bc.astype(np.float32), lab[...,0])  # dettaglio dalla grande, toni dalla piccola
    # colori sfumati appena (la piccola è a bassa risoluzione)
    ab=cv2.GaussianBlur(lab[...,1:],(0,0),max(1,w/C.shape[1]))
    out=cv2.cvtColor(np.dstack([L,ab]).clip(0,255).astype(np.uint8),cv2.COLOR_LAB2BGR)
    # controllo: struttura della colorata contro la piccola ingrandita
    chk=cv2.matchTemplate(cv2.cvtColor(out,cv2.COLOR_BGR2GRAY).astype(np.float32),cv2.cvtColor(Cu,cv2.COLOR_BGR2GRAY).astype(np.float32),cv2.TM_CCOEFF_NORMED)[0,0]
    nome=col.replace('.jpg','_colorata.jpg'); cv2.imwrite(f'colorate/{a}__{nome}',out,[cv2.IMWRITE_JPEG_QUALITY,92])
    res.append(dict(asta=a,colore=col,bn=bn,file=nome,allineamento=round(float(v),3),controllo=round(float(chk),3),w=w,h=h,wc=C.shape[1],hc=C.shape[0]))
json.dump(res,open('colorate.json','w'),indent=1)
import statistics
print(len(res), 'allineamento min/med', min(r['allineamento'] for r in res), statistics.median(r['allineamento'] for r in res))
print(sorted((r['allineamento'],r['colore']) for r in res)[:8])
