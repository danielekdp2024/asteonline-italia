import glob,os,json,sys,collections
from PIL import Image
S=sys.argv[1]
root=glob.glob(os.path.expanduser("~/Library/CloudStorage/GoogleDrive-*/Il mio Drive/ARCHIVIO INTERNO PORTALI*/fallcoaste.it"))[0]
A=json.load(open(S+"/esterne_aste.json"))
out={}
for a in A:
    for f in glob.glob(f"{root}/*/{a}/*"):
        try:
            im=Image.open(f).convert("L").resize((9,8)); p=list(im.getdata())
            h=0
            for y in range(8):
                for x in range(8):
                    if p[y*9+x]>p[y*9+x+1]: h|=1<<(y*8+x)
            out[f"{a}|{os.path.basename(f)}"]=h
        except Exception as e: out[f"{a}|{os.path.basename(f)}"]=None
json.dump(out,open(S+"/dhash_fallco.json","w"))
print(len(out))
