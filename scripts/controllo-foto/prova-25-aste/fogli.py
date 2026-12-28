import json, os
from PIL import Image, ImageDraw, ImageFont
sel=json.load(open('scelte.json')); os.makedirs('rev',exist_ok=True)
items=[(a,x['file']) for a,v in sel.items() for x in v['foto']]
T=380; C=4; N=16
try: F=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial.ttf',15)
except: F=None
idx=open('rev/indice.tsv','w')
for s in range(0,len(items),N):
    ch=items[s:s+N]; R=(len(ch)+C-1)//C
    S=Image.new('RGB',(C*T,R*(T+22)),'white'); d=ImageDraw.Draw(S)
    for i,(a,f) in enumerate(ch):
        k=s+i+1; im=Image.open(f'out/{a}/{f}'); im.thumbnail((T-8,T-8))
        x=(i%C)*T; y=(i//C)*(T+22); S.paste(im,(x+4,y+4))
        d.text((x+4,y+T-2),f'#{k}  {a} {f[:22]}',fill='blue',font=F)
        idx.write(f'{k}\t{a}\t{f}\n')
    S.save(f'rev/f_{s//N+1:02d}.jpg',quality=82)
print(len(items), (len(items)+N-1)//N)
