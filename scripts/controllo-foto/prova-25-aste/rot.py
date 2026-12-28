import csv, glob
from PIL import Image, ImageDraw
rs=[]
for f in sorted(glob.glob('rev/giudizi_?.tsv')):
    for r in csv.DictReader(open(f),delimiter='\t'):
        if 'ruotata' in r['problema'] and r['asta'] not in ('4660983','4676809'): rs.append((r['asta'],r['file'],r['nota']))
T=220; S=Image.new('RGB',(4*T+120,len(rs)*(T+4)),'white'); d=ImageDraw.Draw(S)
for i,(a,f,n) in enumerate(rs):
    im=Image.open(f'out/{a}/{f}')
    for j,ang in enumerate([0,-90,90,180]):  # 0, 90 orario, 90 antiorario, 180
        t=im.rotate(ang,expand=True); t.thumbnail((T-4,T-4)); S.paste(t,(120+j*T,i*(T+4)))
    d.text((2,i*(T+4)+5),f"{i+1} {a}\n{f[:16]}",fill='black')
S.save('s_rot2.jpg',quality=75); print(len(rs))
open('rot_list.tsv','w').write('\n'.join('\t'.join(x) for x in rs))
