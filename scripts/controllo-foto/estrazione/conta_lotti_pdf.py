import glob,os,json,re,hashlib,collections,sys
S=sys.argv[1]
base=glob.glob(os.path.expanduser("~/Library/CloudStorage/GoogleDrive-*/Il mio Drive/AsteOnline Italia/allegati"))[0]
aste=json.load(open(S+"/pdf_foto_aste.json")); info=json.load(open(S+"/pdf_info.json"))
righe=[]
for a,d in aste.items():
    i=info[a]
    for ida,nome,arch in d["pdf"]:
        f=glob.glob(f"{base}/{i['prov'] or '*'}/{a}/*-{ida}-*") or glob.glob(f"{base}/*/{a}/*-{ida}-*")
        sz=os.stat(f[0]).st_size if f else None
        righe.append(dict(asta=a,ida=ida,nome=nome,file=f[0] if f else None,size=sz))
# stesso contenuto: prima per dimensione, poi hash solo dove la dimensione si ripete tra aste diverse
per=collections.defaultdict(set)
for r in righe:
    if r["size"]: per[r["size"]].add(r["asta"])
for r in righe:
    r["hash"]=None
    if r["size"] and len(per[r["size"]])>1:
        r["hash"]=hashlib.sha1(open(r["file"],"rb").read()).hexdigest()
perh=collections.defaultdict(set)
for r in righe:
    if r["hash"]: perh[r["hash"]].add(r["asta"])
def lotti_nome(n):
    n=n.lower()
    m=re.findall(r"lott[oi][\s_\-.]*(?:n[°.\s]*)?((?:\d+[\s,e\-y/+]*)+)",n)
    return [int(x) for g in m for x in re.findall(r"\d+",g) if int(x)<200]
def num(l):
    m=re.search(r"\d+",str(l or "")); return int(m.group()) if m else None
for r in righe:
    i=info[r["asta"]]; r["condiviso"]=len(perh[r["hash"]]) if r["hash"] else 1
    ln=lotti_nome(r["nome"]); mio=num(i["lotto"]); r["lotti_nome"]=ln; r["lotti_proc"]=i["lotti"]
    if r["condiviso"]>1: r["caso"]="condiviso"
    elif ln and ln==[mio]: r["caso"]="certo_nome"
    elif ln and mio not in ln: r["caso"]="altro_lotto"
    elif ln: r["caso"]="piu_lotti_nome"
    elif (i["lotti"] or 1)<=1: r["caso"]="unico_lotto"
    else: r["caso"]="proc_piu_lotti"
json.dump(righe,open(S+"/pdf_lotti.json","w"),ensure_ascii=False)
c=collections.Counter(r["caso"] for r in righe); print("PDF per caso:",dict(c))
certi={"certo_nome","unico_lotto"}
asta_ok=collections.defaultdict(bool); asta_cas=collections.defaultdict(set)
for r in righe:
    asta_ok[r["asta"]] |= r["caso"] in certi; asta_cas[r["asta"]].add(r["caso"])
inc=[a for a in aste if not asta_ok[a]]
print("aste:",len(aste)," con almeno un PDF di lotto certo dal nome:",sum(asta_ok.values())," incerte:",len(inc))
print("  incerte con PDF condiviso:",sum(1 for a in inc if "condiviso" in asta_cas[a]))
print("  incerte, procedura con più lotti e nome senza lotto:",sum(1 for a in inc if "proc_piu_lotti" in asta_cas[a] and "condiviso" not in asta_cas[a]))
print("  incerte, nome con più lotti o altro lotto:",sum(1 for a in inc if asta_cas[a]&{"piu_lotti_nome","altro_lotto"} and not asta_cas[a]&{"condiviso","proc_piu_lotti"}))
case=[a for a in inc if aste[a]["cat"]=="residenziale"]; print("  di cui case:",len(case),"entro 28/2:",sum(1 for a in case if aste[a]["entro"]))
print("gruppi di PDF uguali:",sum(1 for v in perh.values() if len(v)>1),"aste coinvolte:",len(set().union(*[v for v in perh.values() if len(v)>1])))
print("aste con PDF condiviso (qualunque):",sum(1 for a in aste if "condiviso" in asta_cas[a]))
print("file non trovati:",sum(1 for r in righe if not r["file"]))
