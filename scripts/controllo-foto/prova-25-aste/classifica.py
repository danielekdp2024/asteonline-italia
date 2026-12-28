import csv, json, collections, glob, re
sel=json.load(open('scelte.json')); q=json.load(open('q25.json'))
g={}
for f in sorted(glob.glob('rev/giudizi_?.tsv')):
    for r in csv.DictReader(open(f),delimiter='\t'):
        k=(r['asta'],r['file']); g.setdefault(k,[]).append((r['problema'].strip(),r['nota'].strip()))
SCARTA={'persona','targa','dati','mappa','aerea','streetview','disegno'}
rows=[]; cnt=collections.Counter()
for a,v in sel.items():
    for x in v['foto']:
        pr=g.get((a,x['file']),[])
        probs=set(p for pp,_ in pr for p in pp.split(','))
        nota='; '.join(n for _,n in pr)
        # ruotate nei PDF di 4660983/4676809: raddrizzate in automatico dopo la revisione
        if a in('4660983','4676809') and 'ruotata' in probs and re.search(r'_p0\d\d_1',x['file']):
            probs.discard('ruotata'); nota=(nota+'; raddrizzata in automatico (rotazione della pagina)').strip('; ')
        if 'doppione' in nota.lower() or 'doppione' in ' '.join(probs): esito='scartata'; mot='doppione'
        elif probs & SCARTA: esito='scartata'; mot=','.join(sorted(probs & SCARTA))
        elif 'marchio' in probs or 'ruotata' in probs:
            esito='da sistemare'; mot=','.join(sorted(probs & {'marchio','ruotata'}))
        elif probs: esito='da decidere'; mot=','.join(sorted(probs))
        else: esito='proposta'; mot=''
        al=next(y for y in q[a]['allegati'] if str(y[0])==x['allegato'])
        rows.append(dict(asta=a,esito=esito,motivo=mot,nota=nota,file=x['file'],allegato=x['allegato'],nome_allegato=al[2],
            pagina=x['pagina'],w=x['w'],h=x['h'],fonte=v['fonte'],link_allegato_pvp=al[4],
            archivio_drive=f"https://drive.google.com/file/d/{al[5]}/view"))
        cnt[(a,esito)]+=1
json.dump(rows,open('classifica.json','w'),indent=1)
T=collections.Counter(r['esito'] for r in rows); print(T)
for a in sel: print(a, sel[a]['fonte'], {e:cnt[(a,e)] for e in ['proposta','da sistemare','da decidere','scartata'] if cnt[(a,e)]})
