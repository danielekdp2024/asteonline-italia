import glob, os, json, shutil, csv, re
base=glob.glob(os.path.expanduser("~/Library/CloudStorage/GoogleDrive-*/Il mio Drive/00_CENTRO_PROGETTI_DANIELE/01_PROGETTI/14_SAAS_ASTE_IMMOBILIARI/03_LAVORI_IN_CORSO"))[0]
D=os.path.join(base,"2026-12-26_PROVA_FOTO_PVP_25_ASTE"); os.makedirs(D,exist_ok=True)
rows=json.load(open('classifica.json')); aste=json.load(open('aste.json')); sel=json.load(open('scelte.json'))
SUB={'proposta':'1_PROPOSTE','da sistemare':'2_DA_SISTEMARE','da decidere':'3_DA_DECIDERE','scartata':'4_SCARTATE'}
def cart(a):
    l,cat,tip,com,pr,dv,st=aste[a]; t=tip.strip('{}').split(',')[0]
    return f"{a}_{re.sub(r'[^A-Za-z]','',com)[:20]}_{t}"
for r in rows:
    dst=os.path.join(D,cart(r['asta']),SUB[r['esito']]); os.makedirs(dst,exist_ok=True)
    shutil.copy2(f"out/{r['asta']}/{r['file']}",os.path.join(dst,r['file']))
    r['cartella']=f"{cart(r['asta'])}/{SUB[r['esito']]}"
for a in sel:
    os.makedirs(os.path.join(D,cart(a)),exist_ok=True)
json.dump(rows,open('classifica.json','w'),indent=1)
print(D); print(len(rows))
