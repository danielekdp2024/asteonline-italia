import numpy as np, cv2, sys, glob, os
def g(p,w): 
    im=cv2.imread(p,cv2.IMREAD_GRAYSCALE); h=int(im.shape[0]*w/im.shape[1]); return cv2.resize(im,(w,h),interpolation=cv2.INTER_AREA).astype(np.float32)
def contiene(grande, piccola):
    """la piccola (eventualmente ritagliata) sta dentro la grande? miglior NCC su più scale"""
    best=0
    G=g(grande,96)
    for k in np.linspace(0.55,1.0,10):
        w=int(96*k); P=g(piccola,w)
        if P.shape[0]>G.shape[0] or P.shape[1]>G.shape[1]: continue
        r=cv2.matchTemplate(G,P,cv2.TM_CCOEFF_NORMED); best=max(best,r.max())
    return best
A='out/4659864/'
small=['12697844_p004_1.jpg','12697844_p004_2.jpg','12697844_p004_8.jpg']
for s in small:
    sc=sorted(((contiene(A+b,A+s),b) for b in os.listdir(A) if b.startswith('12697844_p03') or b.startswith('12697844_p04')),reverse=True)[:3]
    print(s,[(round(x,3),b) for x,b in sc])
