import json, csv, glob, os, collections
rows=json.load(open('classifica.json')); aste=json.load(open('aste.json')); ids=json.load(open('ids.json')); sel=json.load(open('scelte.json'))
D=glob.glob(os.path.expanduser("~/Library/CloudStorage/GoogleDrive-*/Il mio Drive/00_CENTRO_PROGETTI_DANIELE/01_PROGETTI/14_SAAS_ASTE_IMMOBILIARI/03_LAVORI_IN_CORSO/2026-12-26_PROVA_FOTO_PVP_25_ASTE"))[0]
fl=lambda k: f"https://drive.google.com/drive/folders/{ids[k]}" if ids.get(k) else ""
fi=lambda k: f"https://drive.google.com/file/d/{ids[k]}/view" if ids.get(k) else ""
with open(os.path.join(D,'2026-12-26_ELENCO_FOTO.tsv'),'w',newline='') as f:
    w=csv.writer(f,delimiter='\t')
    w.writerow(['asta','comune','tipologia','vendita','esito','motivo','nota','foto (dopo)','link foto','pagina','px','allegato','link allegato PVP','originale archiviato (prima)','link asta PVP'])
    for r in sorted(rows,key=lambda r:(r['asta'],['proposta','da sistemare','da decidere','scartata'].index(r['esito']),r['file'])):
        l,cat,tip,com,pr,dv,st=aste[r['asta']]
        k=f"{r['cartella']}/{r['file']}"
        w.writerow([r['asta'],com,tip.strip('{}'),dv,r['esito'],r['motivo'],r['nota'],k,fi(k),r['pagina'],f"{r['w']}x{r['h']}",r['nome_allegato'],r['link_allegato_pvp'],r['archivio_drive'],l])
c=collections.Counter(); 
for r in rows: c[(r['asta'],r['esito'])]+=1
with open(os.path.join(D,'2026-12-26_RIEPILOGO_ASTE.tsv'),'w',newline='') as f:
    w=csv.writer(f,delimiter='\t')
    w.writerow(['asta','comune','tipologia','vendita','stato','fonte usata','proposte','da sistemare','da decidere','scartate','cartella','link cartella','link asta PVP'])
    for a in sorted(sel, key=lambda a: aste[a][5]):
        l,cat,tip,com,pr,dv,st=aste[a]
        cart=next((r['cartella'].split('/')[0] for r in rows if r['asta']==a), None)
        if not cart: cart=[x for x in os.listdir(D) if x.startswith(a)][0]
        fonte=sel[a]['fonte']
        if a=='4671688': fonte='terreno: nessuna foto sul PVP (perizia senza foto); sito collegato spazioaste.it non usato per la regola sui terreni'
        w.writerow([a,com,tip.strip('{}'),dv,st,fonte]+[c[(a,e)] for e in ['proposta','da sistemare','da decidere','scartata']]+[cart,fl(cart),l])
print('ok', sum(1 for r in rows if ids.get(f"{r['cartella']}/{r['file']}")), len(rows))
