PRIMA=__import__('json').load(open('prima/prima_foto.json'))
import json, csv, collections, os, shutil
from PIL import Image
import importlib.util
spec=importlib.util.spec_from_file_location('sf','sfoca.py'); sf=importlib.util.module_from_spec(spec); spec.loader.exec_module(sf)
r=json.load(open('classifica2.json')); aste=json.load(open('aste.json'))
estr={(x['asta'],x['file']):x for x in json.load(open('estratte.json'))}
col=json.load(open('colori.json')); colz={(x['asta'],x['colore']):x for x in json.load(open('colorate.json'))}
bn2col={(a,bn):c for a,c,bn in col}; col2bn={(a,c):bn for a,c,bn in col}
R={(x['asta'],x['file']):x for x in r}
def imposta(a,f,esito,motivo,perche,dopo=None):
    x=R[(a,f)]; x.update(esito=esito,motivo=motivo,perche=perche)
    if dopo: x['dopo_src']=dopo
    elif 'dopo_src' in x and esito not in ('ritoccata',): x.pop('dopo_src')
# ritoccate già esistenti (raddrizzate): immagine dopo
for x in r:
    if x['esito']=='ritoccata': x['dopo_src']=f"ritoccate/{x['asta']}__{x['file']}"
# 1. colore: copia a colori tenuta + colori riportati sulla grande in bianco e nero
for (a,c),z in colz.items():
    if (a,c) not in R or R[(a,c)]['esito']!='proposta': continue
    if z['allineamento']>=0.88:
        shutil.copy(f"colorate/{a}__{z['file']}", f"ritoccate/{a}__{c}")
        imposta(a,c,'ritoccata','colori',f"Colori riportati dalla copia piccola a colori ({z['wc']}x{z['hc']}) sulla copia grande in bianco e nero ({z['w']}x{z['h']}): si vede più grande e a colori",f"ritoccate/{a}__{c}")
    else:
        R[(a,c)]['perche']="Copia a colori tenuta così: la copia grande in bianco e nero non combacia bene"
for x in r:  # le copie in bianco e nero tolte per una a colori
    if (x['asta'],x['file']) in bn2col and x['esito'] in ('copia tolta','scartata') and 'copia più piccola' in x['perche']+' ' or ((x['asta'],x['file']) in bn2col and x['esito']=='copia tolta'):
        x.update(esito='copia tolta',motivo='copia',perche="Copia in bianco e nero: si usa quella a colori (eventualmente con i colori riportati sulla grande)")
# 2-5. persone
pe={}
for row in csv.DictReader(open('persone_esito.tsv'),delimiter='\t'): pe[(row['asta'],row['file'])]=row
pe[('4669930','12747198_p002_4.jpg')]=None
for k,row in pe.items():
    if row is None: continue
    a,f=k; box=[[int(v) for v in b.split(',')] for b in row['riquadri'].split(';')] if row['riquadri'].strip() else []
    if row['N']=='12': row['decisione']='scartare'; row['nota']+=' — scartata per prudenza: busto e braccio ben visibili'
    targets=[(a,f,box,f"out/{a}/{f}")]
    if k in bn2col:  # 4673206: la copia a colori tenuta (colorata) è un ritaglio della grande
        c=bn2col[k]; z=colz.get((a,c))
        if z and z['allineamento']>=0.88: targets=[(a,c,[[b[0]-z['x'],b[1]-z['y'],b[2]-z['x'],b[3]-z['y']] for b in box],f"colorate/{a}__{z['file']}")]
        else: targets=[(a,c,None,None)]
    for a2,f2,b2,src in targets:
        if (a2,f2) not in R: continue
        if row['decisione']=='sfocare' and b2 is not None:
            dst=f"ritoccate/{a2}__{f2}"; sf.sfoca(src,dst,b2)
            imposta(a2,f2,'ritoccata','sfocata',f"Figura minuscola sullo sfondo sfocata: {row['nota']}",dst)
        else:
            imposta(a2,f2,'scartata','persona',f"Persona: {row['nota']}")
for f,n in [('12641971_p002_2.jpg','persona in piedi in fondo a sinistra (jeans, scarpe, busto), testa coperta dal riquadro del perito'),
            ('12641971_p004_2.jpg','persona intera nel vano della porta in fondo, volto coperto dal riquadro nero'),
            ('12641971_p007_2.jpg','persona vicina di spalle oltre la porta, giacca scura e cartellina')]:
    imposta('4647069',f,'scartata','persona',f"Persona (segnalata da Daniele il 27/12): {n}")
# ricontrollo ritoccate e da decidere: sfocature e taglio del dito
for row in csv.DictReader(open('ricontrollo_esito.tsv'),delimiter='\t'):
    a,f=row['asta'],row['file']
    if 'scart' in row['problema'] or f in ('12641971_p002_2.jpg','12641971_p004_2.jpg','12641971_p007_2.jpg'): continue
    if f=='12701697_p009_4.jpg': continue
    box=[[int(v) for v in b.split(',')] for b in row['riquadri'].split(';') if b.strip()]
    src=R[(a,f)].get('dopo_src') or f"out/{a}/{f}"; dst=f"ritoccate/{a}__{f}"
    if 'dito' in row['nota']:
        im=Image.open(src); h=max(b[3] for b in box); im.crop((0,h,im.size[0],im.size[1])).save(dst,quality=92)
        R[(a,f)]['ritocco_extra']=f"tolta la striscia in alto con il dito del fotografo"
    else:
        sf.sfoca(src,dst,box); R[(a,f)]['ritocco_extra']=f"sfocata una piccola sagoma: {row['nota'][:120]}"
    R[(a,f)]['dopo_src']=dst
# 3. girate 4643400
for f in ['12641943_p006_1.jpg','12641943_p007_1.jpg']:
    imposta('4643400',f,'ritoccata','raddrizzata',"Foto girata nella pagina originale: raddrizzata di 90° in senso orario (segnalata da Daniele il 27/12)",f"ritoccate/4643400__{f}")
# 4. targhe
for f in ['12701697_p013_2.jpg','12701697_p013_4.jpg','12701697_p001_5.jpg','12701697_p011_9.jpg']:
    imposta('4660616',f,'ritoccata','targa',"Targa sfocata (regola di Daniele del 27/12): la foto si usa",f"ritoccate/4660616__{f}")
# 6. da decidere già decisi
for x in r:
    if x['esito']!='da decidere': continue
    a,f=x['asta'],x['file']
    if f=='12701697_p009_4.jpg': imposta(a,f,'scartata','altro',"Foto dall'interno di un'auto sotto la pioggia: non mostra l'immobile (deciso da Daniele il 27/12)")
    elif 'righe grigie' in x['perche']: imposta(a,f,'proposta','',"Righe grigie già nella pagina originale: si usa (deciso da Daniele il 27/12)")
    else: imposta(a,f,'proposta','riquadro',"Riquadro di oscuramento del perito: si usa, in fondo alla galleria (deciso da Daniele il 27/12)"); x['in_fondo']=True
for x in r:
    if x.get('ritocco_extra'):
        if x['esito']=='proposta': x['esito']='ritoccata'; x['motivo']=x['motivo'] or 'sfocata'
        x['perche']=(x['perche']+'; ' if x['perche'] else '')+x['ritocco_extra'].capitalize()
# 9. Ronciglione da spazioaste
SCELTE_R=['01','07','13','14','19','22','27','36']
for n in [f'{i:02d}' for i in range(1,38)]:
    f=f'spazioaste_{n}.jpg'; w,h=Image.open(f'out/4671688/{f}').size
    base=dict(asta='4671688',file=f,allegato='spazioaste B2442683',nome_allegato='spazioaste.it, asta B2442683 (foto Astalegale)',pagina=int(n),w=w,h=h,
              link_allegato_pvp='https://www.spazioaste.it/Aste/Dettaglio/B2442683',archivio_drive='')
    if n=='02': base.update(esito='scartata',motivo='mappa',perche='Mappa catastale, non una foto')
    else: base.update(esito='ritoccata',motivo='marchio',perche="Tolta la scritta di Astalegale in basso (tagliata la striscia di 70 px)",dopo_src=f'ritoccate/4671688__{f}',tipo='esterno',qualita=3)
    r.append(base); R[('4671688',f)]=base
# 8. tipo di stanza, quasi doppioni, ordine e limite
T={}
for fn in ['stanze/tipi_a.tsv','stanze/tipi_b.tsv']:
    for row in csv.DictReader(open(fn),delimiter='\t'):
        k=(row['asta'],row['file']); T[k]=row
        if k in bn2col: T.setdefault(bn2col[k],row)
ORD_R=['esterno','soggiorno','cucina','camera','bagno','balcone_vista','pertinenza','interno','dettaglio']
ORD_A=['esterno','interno','pertinenza','balcone_vista','bagno','cucina','soggiorno','camera','dettaglio']
NOMI={'esterno':'esterno','soggiorno':'soggiorno','cucina':'cucina','camera':'camera','bagno':'bagno','balcone_vista':'balcone e vista','pertinenza':'pertinenza','interno':'interno','dettaglio':'dettaglio'}
per=collections.defaultdict(list)
for x in r:
    if x['esito'] in ('proposta','ritoccata'): per[x['asta']].append(x)
for a,L in per.items():
    res=aste[a][1]=='residenziale'; lim=20 if res else 8; ordn=ORD_R if res else ORD_A
    for x in L:
        t=T.get((a,x['file'])) or T.get((a,col2bn.get((a,x['file']),'')),{})
        x['tipo']=x.get('tipo') or t.get('tipo','dettaglio'); x['qualita']=int(x.get('qualita') or t.get('qualita') or 2); x['gruppo']='' if x['motivo']=='targa' else t.get('gruppo_doppione','')  # le targhe sfocate le ha volute Daniele
        x['area']=x['w']*x['h']
    if a=='4671688':
        for x in L:
            if x['file'][11:13] not in SCELTE_R: x.update(esito='oltre il limite',motivo='limite',perche='Oltre le 8 foto per i terreni: foto simile ad altre già scelte')
        L=[x for x in L if x['esito']!='oltre il limite']
    # quasi doppioni: resta la migliore
    gr=collections.defaultdict(list)
    for x in L:
        if x['gruppo']: gr[x['gruppo']].append(x)
    for g,M in gr.items():
        M.sort(key=lambda x:(-x['qualita'],-x['area']))
        for x in M[1:]: x.update(esito='quasi doppione',motivo='doppione',perche=f"Quasi doppione di {M[0]['file']}: stessa stanza dallo stesso punto, si tiene la migliore")
    L=[x for x in L if x['esito'] in ('proposta','ritoccata')]
    # limite: a giro per tipo di stanza (così restano tutti gli ambienti), riquadri del perito per ultimi
    pool=collections.defaultdict(list)
    for x in L: pool[x['tipo']].append(x)
    for v in pool.values(): v.sort(key=lambda x:(bool(x.get('in_fondo')),x['motivo']!='targa',-x['qualita'],-x['area']))  # prima le foto che Daniele ha chiesto di usare
    scelte=[]
    while len(scelte)<lim and any(pool.values()):
        for t in ordn:
            if pool[t] and len(scelte)<lim:
                # prima i normali; i riquadri del perito solo quando non resta altro
                if pool[t][0].get('in_fondo') and any(v and not v[0].get('in_fondo') for v in pool.values()): continue
                scelte.append(pool[t].pop(0))
    for v in pool.values():
        for x in v:
            prima=x['perche'] if x['esito']=='ritoccata' else ''
            x.update(esito='oltre il limite',motivo='limite',perche=f"Oltre il limite di {lim} foto ({'abitazioni' if res else 'altre categorie'}): resta pronta ma non va in galleria"+(f". Già ritoccata: {prima}" if prima else ''))
    scelte.sort(key=lambda x:(bool(x.get('in_fondo')),ordn.index(x['tipo']),-x['qualita'],-x['area']))
    # prima foto (quella degli elenchi), scelta a parte a occhio: facciata o edificio riconoscibile, altrimenti la stanza migliore, mai riquadri
    pf=PRIMA.get(a)
    if pf:
        k=[x for x in scelte if x['file']==pf]; assert k, (a,pf)
        scelte.remove(k[0]); scelte.insert(0,k[0]); k[0]['prima_foto']=True
    for i,x in enumerate(scelte,1): x['ordine']=i; x['tipo_nome']=NOMI[x['tipo']]
json.dump(r,open('classifica3.json','w'),indent=1)
print(collections.Counter(x['esito'] for x in r))
