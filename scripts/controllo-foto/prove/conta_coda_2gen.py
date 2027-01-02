"""Quante foto entrano nella coda della correzione con acceso solo A (Daniele, 2/1/2027, «VISI, UN BUCO DA CHIUDERE»,
punto 4). Database in sola lettura: nessuna scrittura. La coda è CODA_SQL di src/foto/correzione.ts, stampata con tsx
in un file (argomento 1) e usata così com'è, senza limite. Aste con foto online: dall'indice pubblico del sito.
Uso (da ~/asteonline-abbinamento-lavori, PYTHONPATH=.): conta_coda_2gen.py coda.sql [uscita.json]"""
import json, re, sys, urllib.request
import psycopg
from servizio.coda import url_database

sql = open(sys.argv[1]).read()
sql = re.sub(r"limit \$1\s*$", "", sql.strip())
indice = json.load(urllib.request.urlopen("https://www.asteonlineitalia.it/dati/indice.json", timeout=60))
online = [int(a["id"]) for a in indice["aste"] if int(a.get("foto") or 0) > 0]
out = {"aste_con_foto_online": len(online)}
with psycopg.connect(url_database()) as c:
    c.read_only = True
    q = f"with coda as ({sql}) "
    par = {"p2": [], "p3": online, "p4": True, "p5": False}   # $2 elenchi B, $3 con foto online, $4 A acceso, $5 B spento
    qq = re.sub(r"\$(\d)", r"%(p\1)s", q)
    def uno(x):
        return c.execute(qq + x, par).fetchall()
    out["coda_A"] = None
    for nome, b in (("coda_A", False), ("coda_A_e_B", True)):
        par["p5"] = b
        out[nome] = uno("""select count(*), count(distinct id_annuncio),
        count(*) filter (where categoria = 'residenziale'), count(distinct id_annuncio) filter (where categoria = 'residenziale'),
        count(*) filter (where vendita::date <= current_date + 30), count(distinct id_annuncio) filter (where vendita::date <= current_date + 30),
        count(*) filter (where vendita::date <= current_date + 60), count(distinct id_annuncio) filter (where vendita::date <= current_date + 60),
        count(*) filter (where categoria = 'residenziale' and vendita::date <= current_date + 30),
        count(distinct id_annuncio) filter (where categoria = 'residenziale' and vendita::date <= current_date + 30),
        count(*) filter (where categoria = 'residenziale' and vendita::date <= current_date + 60),
        count(distinct id_annuncio) filter (where categoria = 'residenziale' and vendita::date <= current_date + 60)
        from coda""")[0]
        out[nome + "_per_categoria"] = uno("select categoria, count(*), count(distinct id_annuncio) from coda group by 1 order by 2 desc")
    par["p5"] = False
    out["coda_A_per_categoria"] = uno("select categoria, count(*), count(distinct id_annuncio) from coda group by 1 order by 2 desc")
    out["coda_A_prime_aste"] = uno("select id_annuncio, categoria, vendita, count(*) from coda group by 1,2,3 order by min(case categoria when 'residenziale' then 0 when 'terreni' then 2 else 1 end), 3, 1 limit 10")
    # tutte le foto PVP «da controllare» (senza i limiti della coda), per confronto con le 42.000
    out["da_controllare_pvp"] = c.execute("""select count(*), count(*) filter (where a.categoria = 'residenziale'
        and a.data_ora_vendita >= (now() at time zone 'Europe/Rome')), count(*) filter (where a.data_ora_vendita >= (now() at time zone 'Europe/Rome'))
        from immagini i join aste a on a.id_annuncio = i.id_annuncio
        where i.stato = 'da_controllare' and i.fonte = 'pvp' and i.drive_file_id is not null""").fetchone()
    out["stati_immagini"] = c.execute("select stato, fonte, count(*) from immagini group by 1,2 order by 3 desc").fetchall()
    out["tabelle_spesa"] = c.execute("""select table_name from information_schema.tables where table_schema = 'public'
        and (table_name ~* 'spes|cost|uso|token|ai_|haiku|anthrop')""").fetchall()
res = json.dumps(out, default=str, indent=1, ensure_ascii=False)
print(res)
if len(sys.argv) > 2:
    open(sys.argv[2], "w").write(res)
