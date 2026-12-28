import csv, json, glob, collections, re
sel=json.load(open('scelte.json')); q=json.load(open('q25.json')); estr=json.load(open('estratte.json'))
G=collections.defaultdict(list)
for f in sorted(glob.glob('rev/giudizi_?.tsv'))+['rev2/giudizi.tsv']+sorted(glob.glob('rev3/giudizi_?.tsv')):
    for r in csv.DictReader(open(f),delimiter='\t'):
        for p in r['problema'].replace(';',',').split(','):
            p=p.strip().lower()
            if p: G[(r['asta'],r['file'])].append((p,r['nota'].strip()))
G[('4659864','12697844_p039_1.jpg')]=[]
G[('4659864','12697844_p004_8.jpg')].append(('persona','uomo sul balcone in fondo (segnalato da Daniele il 26/12)'))
G[('4659864','12697844_p039_1.jpg')].append(('persona','uomo sul balcone in fondo (segnalato da Daniele il 26/12)'))
# regola del colore (27/12): la copia a colori tenuta eredita i giudizi della copia grande in bianco e nero
for a,col,bn in json.load(open('colori.json')): G[(a,col)]=G.get((a,col),[])+G.get((a,bn),[])
ROT={(l.split('\t')[0],l.split('\t')[1]) for l in open('rot_list.tsv')}
PREF={'persona':'Persona','targa':'Targa leggibile','dati':'Dati personali','mappa':'Mappa o vista satellitare','aerea':"Vista dall'alto",
 'streetview':'Street View','disegno':'Disegno o pagina, non una foto','confronto':"Casa di confronto, non è l'immobile in asta",'marchio':'Filigrana di un sito da togliere',
 'ruotata':'Foto girata','altro':'Da decidere'}
SCARTA=['confronto','persona','targa','dati','streetview','aerea','mappa','disegno']
OKSEGNI=re.compile(r'contorno|linea|linee|freccia|riquadro rosso|data/ora|fotocamera',re.I)
def al(a,i): return next(y for y in q[a]['allegati'] if str(y[0])==i)
rows=[]
def riga(a,x,esito,motivo,testo):
    y=al(a,x['allegato'])
    rows.append(dict(asta=a,esito=esito,motivo=motivo,perche=testo,file=x['file'],allegato=x['allegato'],nome_allegato=y[2],pagina=x['pagina'],
        w=x['w'],h=x['h'],link_allegato_pvp=y[4],archivio_drive=f"https://drive.google.com/file/d/{y[5]}/view"))
for a,v in sel.items():
    for x in v['foto']:
        pr=G.get((a,x['file']),[])
        # segni del perito e data della fotocamera: vanno bene (regole 21-22/12)
        pr=[(p,n) for p,n in pr if not (p=='marchio' and OKSEGNI.search(n) and not re.search('filigran|immobiliare|logo',n,re.I))]
        if 'doppione' in ' '.join(n for _,n in pr).lower() and not any(p in SCARTA for p,_ in pr):
            riga(a,x,'scartata','doppione','Doppione: '+'; '.join(n for _,n in pr)); continue
        ps=[p for p,_ in pr]
        s=next((p for p in SCARTA if p in ps),None)
        if s:
            n='; '.join(dict.fromkeys(n for p,n in pr if p==s)) or ''
            riga(a,x,'scartata',s,f"{PREF[s]}: {n}".rstrip(': ')); continue
        if 'marchio' in ps:
            riga(a,x,'da sistemare','marchio',PREF['marchio']+': '+'; '.join(n for p,n in pr if p=='marchio')); continue
        if (a,x['file']) in ROT:
            riga(a,x,'ritoccata','raddrizzata',"Foto capovolta nella pagina originale: girata di 180° (prima e dopo affiancate)" if a=='4660983' else "Foto girata nella pagina originale: raddrizzata di 90° in senso orario (prima e dopo affiancate)"); continue
        if ps:
            riga(a,x,'da decidere','altro','Da decidere: '+'; '.join(n for _,n in pr)); continue
        riga(a,x,'proposta','','')
# scarti automatici che contano: case di confronto
for x in estr:
    if x['scarto'].startswith('casa di confronto') and x['w']>=200 and x['h']>=200:
        riga(x['asta'],x,'scartata','confronto',"Casa di confronto, non è l'immobile in asta: "+x['scarto'].split(': ',1)[1])
# copie più piccole tolte
for a,f in json.load(open('doppie_tolte.json')):
    x=next(e for e in estr if e['asta']==a and e['file']==f)
    pr=[(p,n) for p,n in G.get((a,f),[]) if p in SCARTA]
    if pr:
        riga(a,x,'scartata',pr[0][0],f"{PREF[pr[0][0]]}: {pr[0][1]} (era anche una copia più piccola)"); continue
    riga(a,x,'copia tolta','copia',"Copia più piccola di una foto tenuta: si tiene sempre la più grande")
json.dump(rows,open('classifica2.json','w'),indent=1)
print(collections.Counter(r['esito'] for r in rows))
print(collections.Counter(r['motivo'] for r in rows if r['esito']=='scartata'))
