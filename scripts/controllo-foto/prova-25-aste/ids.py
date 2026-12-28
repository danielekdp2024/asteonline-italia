import glob, os, subprocess, json, sys
D=glob.glob(os.path.expanduser("~/Library/CloudStorage/GoogleDrive-*/Il mio Drive/00_CENTRO_PROGETTI_DANIELE/01_PROGETTI/14_SAAS_ASTE_IMMOBILIARI/03_LAVORI_IN_CORSO/2026-12-26_PROVA_FOTO_PVP_25_ASTE"))[0]
def iid(p):
    r=subprocess.run(["xattr","-p","com.google.drivefs.item-id#S",p],capture_output=True)
    return r.stdout.decode().strip() if r.returncode==0 else None
out={}
for p in glob.glob(D+"/*")+glob.glob(D+"/*/*")+glob.glob(D+"/*/*/*.jpg"):
    out[os.path.relpath(p,D)]=iid(p)
json.dump(out,open('ids.json','w'),indent=0)
print(sum(1 for v in out.values() if v), len(out))
