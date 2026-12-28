import sys, os, glob
from PIL import Image, ImageDraw
out, files = sys.argv[1], sys.argv[2:]
T=300; cols=5; rows=(len(files)+cols-1)//cols
S=Image.new("RGB",(cols*T, rows*(T+18)),"white"); d=ImageDraw.Draw(S)
for i,f in enumerate(files):
    im=Image.open(f); w,h=im.size; im.thumbnail((T-6,T-6))
    x=(i%cols)*T; y=(i//cols)*(T+18)
    S.paste(im,(x+3,y+3))
    d.text((x+3,y+T),f"{os.path.basename(f)[:34]} {w}x{h}",fill="red" if "SCARTO" in f else "black")
S.save(out, quality=85)
