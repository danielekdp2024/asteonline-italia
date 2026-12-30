import json,os,sys
import numpy as np,cv2 as cv
from PIL import Image
R=os.path.expanduser("~/Library/Application Support/AsteControlloFoto/prova_difficili")
E=json.load(open("strutture_esito.json"))
tiles=[]
for k,s in E.items():
    if not s: continue
    g,n,i=k.split("|"); nf=i.replace("/","_").replace("#","_r"); B=f"{R}/{g}"
    a=np.array(Image.open(f"{B}/ritagli/{nf}.jpg" if "#" in i else f"{B}/prima/{nf}.jpg").convert("RGB")); b=np.array(Image.open(f"{B}/dopo{n}/{nf}.jpg").convert("RGB"))
    H,W=a.shape[:2]
    for x0,y0,x1,y1,_ in s[:3]:
        cx,cy=(x0+x1)//2,(y0+y1)//2; r=max(60,int(1.2*max(abs(x1-x0),abs(y1-y0))))
        X0,Y0,X1,Y1=max(0,cx-r),max(0,cy-r),min(W,cx+r),min(H,cy+r)
        pa=a[Y0:Y1,X0:X1].copy(); pb=b[Y0:Y1,X0:X1].copy()
        cv.line(pa,(x0-X0,y0-Y0),(x1-X0,y1-Y0),(255,0,0),1)
        pa=cv.resize(pa,(300,300)); pb=cv.resize(pb,(300,300))
        t=np.full((330,610,3),255,np.uint8); t[30:,:300]=pa; t[30:,310:]=pb
        cv.putText(t,f"{g[-5:]} {n} {i}",(5,20),cv.FONT_HERSHEY_SIMPLEX,0.5,(0,0,0),1)
        tiles.append(t)
for j in range(0,len(tiles),6):
    g=tiles[j:j+6]
    while len(g)<6: g.append(np.full((330,610,3),255,np.uint8))
    rows=[np.hstack(g[r*2:r*2+2]) for r in range(3)]
    Image.fromarray(np.vstack(rows)).save(f"porte/seg_{j//6}.jpg")
print(len(tiles))
