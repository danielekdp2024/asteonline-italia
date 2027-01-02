"""Planimetria per il Dossier: secondo controllo e ritaglio (Daniele, 30-31/12/2026 e 01/01/2027).

Da dove parte. Le planimetrie degli atti del PVP sono già state pulite una prima volta (pulizia/planimetrie_pvp.py, PR #118):
la pagina intera, con nomi e codici fiscali coperti di nero, sta in
«~/Library/Application Support/AstePulizia/pulite/pvp/<PROV>/<asta>/planimetria-N_sK.jpg» (1100 px) e l'esito in
«pulite/registro_planimetrie_pvp.tsv». Il Dossier però vuole un'immagine sola, «planimetrie_approvate/<numero>.png», con
il solo disegno, leggibile nella mezza colonna di pagina 4 (come Pomezia 4651124, fatta a mano il 30/12).

Che cosa fa questo programma, per ogni asta:
1. prende le pagine già pulite e, se c'è l'originale interno (atti_pvp/<asta>/<id>.<ext>), lo rilegge più grande e ci
   riporta sopra le stesse coperture nere: il disegno resta nitido anche ingrandito;
2. RITAGLIO: tiene solo il riquadro del disegno (via cornici, intestazioni, fasce del modulo, margini);
3. SECONDO CONTROLLO sul ritaglio, cioè su quello che finirebbe davvero nel Dossier: due lettori diversi (Vision e
   Tesseract), quattro rotazioni, immagine ingrandita. Si scarta se resta un codice fiscale (anche a pezzi), la parola
   richiedente/intestatario/ditta, un titolo o «proprietà» seguiti da un nome, tecnico, firma, timbro, il marchio di un
   sito, un telefono, una scritta che non è una parola da planimetria (potrebbe essere un nome), una scritta che i
   lettori non riescono a leggere, uno scarabocchio che può essere una firma, un cerchio che può essere un timbro.
   Due scritte affiancate si giudicano una per una («proprietà» e, staccato, un nome: il nome non passa). Il nome di
   una strada passa solo accanto a «via», «piazza»…; il nome del paese solo se è quello dell'asta (--comuni).
   Si scarta anche se una copertura nera grande cade sul disegno, o se nel ritaglio non c'è una pianta (nessuna
   stanza chiusa, nessuna scritta da casa: è una mappa, una foto, un pezzo di modulo).
   Nel dubbio si scarta: il Dossier dice allora dove trovare la planimetria, come fa oggi;
4. tra le pagine che passano sceglie quella che mostra più piani, poi quella che nomina più stanze (l'appartamento,
   non il box o il lastrico), la scrive in «AstePulizia/planimetrie_dossier/<numero>.png» (grigi, al massimo 1600 px)
   e mette una riga nel registro lì accanto: pronta, da guardare, scartata (con il motivo, pagina per pagina) o
   mancante.

Regole aggiunte il 31/12 (correzioni di Daniele prima del giro completo):
- PIÙ APPARTAMENTI. Se nella stessa pianta ci sono più cucine in punti diversi (o tre subalterni), possono essere più
  appartamenti e non si sa quale è in vendita: si scarta. Passa solo con un'INDICAZIONE certa, scritta a mano nel
  file «AstePulizia/planimetrie_dossier_indicazioni.tsv» dopo aver letto perizia e avviso: asta, pagina, riquadro
  della casa in vendita (frazioni della pagina), piano, interno e da dove viene la certezza.
- SIMBOLO DELLA FIRMA DIGITALE. La coccarda grigia non ha parole e i lettori non la vedono: si cerca dal colore
  (macchia grigia piena, compatta, isolata, da 5 a 14 mm). Se sta sul bordo il ritaglio si stringe; se sta in mezzo
  al disegno si scarta. Si tolgono anche le schegge sul bordo (il resto di una tabella tagliata).
- PIÙ PIANI. Si sceglie la pagina che mostra più piani. Le altre piante che passano il controllo si salvano accanto
  come «<numero>_2.png», «<numero>_3.png»… (non i doppioni) e il registro dice quale piano mostra ognuna.
- SCHEMA DEL PIANO. Un elaborato planimetrico, o uno schema «con individuazione dell'appartamento», disegna il piano
  intero con i numeri delle unità: non è la pianta della casa e si scarta.
- FASCIA DEL MODULO. Una copertura nera vicina al bordo (un'intestazione o un piè di pagina con un nome coperto)
  resta fuori dal ritaglio, se toglierla non porta via il disegno.
- DATI PER LA DIDASCALIA nel registro: tipo («catastale» o «disegno del perito», vuoto se non è certo), piano,
  interno (solo se scritto insieme al piano, o da indicazione), altre_piante, pagine_non_mostrate (le altre pagine
  di pianta dell'asta che nel Dossier non si vedono), indicazione. Il Dossier li leggerà: qui si preparano soltanto.

Trovate rifacendo le 80 aste e guardando ogni pronta con quattro domande (è la casa in vendita? un solo appartamento?
tutti i piani? resta un nome, una firma o un simbolo?):
- IL TITOLO PORTA IL SUO DISEGNO. Se nel ritaglio entra il titolo di un piano («PIANO SOTTOTETTO») e il disegno di
  quel piano era rimasto fuori perché lontano, entra anche lui: altrimenti il registro nomina un piano che non si vede.
- PIANTA MONCA. Se i muri del disegno finiscono sotto una copertura nera grande (la prima pulizia ha coperto una
  firma e con lei mezza stanza), alla pianta manca un pezzo: si scarta.
- PERTINENZA. Una pagina che nomina solo una pertinenza (deposito, cantina, box, soffitta, terrazza) e nessuna stanza
  non è la casa: viene dopo le altre. Se è l'unica che passa e la pagina della casa è scartata, niente candidata; se
  è l'unica pagina di pianta dell'asta, passa con l'avviso «controllare che non manchi la casa».
- DUE TEMPI. Prima legge Vision e si fa il controllo intero; Tesseract, lento, legge solo le pagine ancora in corsa
  e cerca un segnale forte in più. Se non arriva in fondo in 90 secondi (mappe fitte) la pagina non passa.
- STESSA CORNICE. Sulle schede del catasto i piani della stessa unità stanno nello stesso riquadro del disegno, anche
  lontani tra loro (Monreale: terra e primo a un terzo di pagina): un pezzo lontano entra nel ritaglio se sta dentro
  la stessa cornice del primo. Senza cornice attorno resta la regola della distanza.

Regole aggiunte il 01/01/2027 (quale casa è in vendita):
- TRE ESITI: «pronta», «da guardare», «scartata» (e «mancante»). È «pronta» solo se è certo che sia la casa in
  vendita. «Da guardare» passa lo stesso controllo sui nomi, ma serve una persona per dire se è la casa giusta: la
  sua immagine sta in «da_guardare/<numero>.png», mai tra le pronte.
- SUBALTERNO. Sulla scheda del catasto si leggono foglio, particella e subalterno (intestazione e riga sul margine;
  valgono se almeno due letture concordano) e si confrontano con quelli dell'avviso (file degli avvisi, --avvisi: lo
  prepara pulizia/planimetrie_avvisi.py dal database, in sola lettura). Uguali: può essere pronta. Diversi: è un
  altro immobile, non passa. Non si leggono, l'avviso non li dà, oppure avviso e perizia non concordano: da guardare.
- PIANI. Se si vedono solo interrato, seminterrato o pertinenze e l'avviso dice che la casa ha altri piani, la pagina
  non passa; se l'avviso non dice i piani, è da guardare. Tra più pagine buone viene prima il piano dove si abita.
  Accanto alla prima si tengono al massimo altre due piante, solo se sono dello stesso subalterno. Nel registro:
  piani_casa (quelli dell'avviso) e piani_mancanti (quelli che nelle piante mostrate non si vedono).
- PIANI CHE MANCANO (Daniele, 01/01/2027, secondo messaggio; casi: Corleone, Piraino, Fonte). Se l'avviso nomina
  piani della casa che sulle piante mostrate non si vedono, o se il piano della pianta non è certo (campo vuoto),
  l'esito è «da guardare», non «pronta». Non contano interrato e seminterrato, né i piani che l'avviso nomina solo
  per la cantina, la soffitta o il box (colonna «piani_pertinenze» del file degli avvisi). Una pagina indicata a
  mano resta «pronta», con la nota.
- DECISIONI DI DANIELE. Il file «planimetrie_dossier_decisioni.tsv» (asta, esito, nota), accanto al programma: con
  esito «da guardare» la pianta di quell'asta non esce mai «pronta» (Chiusdino).
- SUBALTERNO DEL VICINO (Daniele, 02/01/2027; Posta Fibreno 4668132). Di quale casa è la pianta lo dicono solo
  l'intestazione della scheda e la riga sul margine. Un subalterno scritto dentro il riquadro del disegno, o da solo
  lontano dall'intestazione, è di un vicino: non si attacca alla particella dell'intestazione. Conta il gruppo di
  righe che dice foglio, particella e subalterno insieme (dovunque stia) e, fuori dal disegno, quello che nomina
  il foglio o ha particella e subalterno nella stessa riga. Se l'intestazione dà un
  subalterno diverso dall'avviso è un altro immobile; se il subalterno dell'avviso si legge solo nel disegno o
  lontano dall'intestazione non si capisce da dove viene: «da guardare».
- DECISIONI, «solo la prima» (Ferentino 4650020): esce la prima pianta, senza le altre accanto.
- DECISIONI, «pronta» (Daniele, 02/01/2027, sei approvate): la pianta tagliata dal bordo resta «pronta», perché
  l'ha guardata lui e la casa è intera. Vale solo per il taglio. Con «pagina» e «riquadro» il ritaglio è quello deciso.
- NOMI DOPO LA VIA (Daniele, 02/01/2027). Il nome di una via finisce a «prop.», «propr.», «proprietà», «ditta»,
  «eredi», «fam.», «sig.» o al numero civico dopo il nome: quello che segue si controlla come ogni altra scritta.
  «Via 4 Novembre» e «Via XXV Aprile» passano. Dopo «vico», «salita», «rione» (e «discesa», «piazzetta»,
  «stradone») il nome passa solo se è quello della via della casa scritto nell'avviso (colonna «via» del file degli
  avvisi): altrimenti la pianta è «da guardare».
- ARRESTI (02/01/2027). Il processo di un'asta, consegnata la riga, si chiude con os._exit: lo smontaggio di Python
  con Apple Vision ancora vivo rompeva il processo. Se un processo si ferma prima della riga si riprova una volta,
  poi l'asta è «da guardare», mai «scartata».
- PIANO A NUMERO. «Piano II°» scritto a mano viene letto «II», «Il», «I» secondo la rotazione: un piano scritto a
  numero vale solo se almeno due letture dicono lo stesso numero e nessuna ne dice un altro. Se non è certo il campo
  resta vuoto.
- UN PROCESSO PER ASTA. Il lettore di Apple, sulle scritte a mano, legge la stessa immagine in modo diverso secondo
  che cosa ha letto prima nello stesso processo: ogni asta gira in un processo suo, e lo stesso allegato dà sempre
  lo stesso esito. Un'asta rifatta non lascia in giro le immagini del giro prima.
- RITAGLIO. Se il bordo taglia a metà una scritta (un titolo), il ritaglio si allarga a prenderla tutta. Una
  copertura nera piccola sul bordo, staccata dal disegno, diventa bianca (il quadrato nell'angolo).
- PAROLE. Aggiunte «monolocale», «rilevato», «ricovero», «passo». Il controllo sul timbro resta severo.
- TROVATE GUARDANDO LE IMMAGINI DELLA PROVA (01/01/2027):
  · il ritaglio si allarga solo se sul bordo ci sono almeno due segni tagliati (una scritta): due puntini della
    scansione non bastano, altrimenti entrava la cornice del foglio;
  · fienile, stalla, legnaia, tettoia e simili: la pagina è una pertinenza anche se nomina un ripostiglio; resta
    casa se nomina una stanza dove si abita o un w.c.;
  · un titolo scritto largo («PIANO      PRIMO») arriva dal lettore in due pezzi: si riuniscono;
  · «stato rilevato», «rilievo», «stato di fatto» dicono «disegno del perito» anche se nella pagina c'è la parola
    «catasto»; il modulo del catasto si riconosce dalle sue scritte fisse;
  · se il titolo del disegno nomina un subalterno («Piano primo – sub 4») e l'avviso non lo vende, è un altro
    immobile: non passa;
  · se l'avviso vende più immobili e sulla pianta non è scritto nessun locale di casa (può essere il box o la
    cantina, con la scritta a mano non letta), è «da guardare» anche con il catasto uguale;
  · se foglio e particella dell'avviso vengono solo dal testo della descrizione (colonna «fonte» del file degli
    avvisi), una particella diversa sulla pianta non basta a scartare: il testo può non elencarle tutte. «Da guardare».

Limiti noti. La certezza viene solo dai dati del catasto o da un'indicazione scritta a mano: un disegno del perito,
che non li porta, è sempre «da guardare», e così ogni pianta di un'asta il cui avviso non dà foglio, particella e
subalterno. I piani della casa si prendono dal testo dell'avviso, che a volte nomina anche i piani del palazzo:
«piani_mancanti» può quindi mandare tra le «da guardare» una pianta completa (mai il contrario). Un cognome uguale a una parola da pianta (Scala, Villa, Corte)
passa. Le vecchie schede girate di fianco si ritagliano larghe e quasi sempre vengono scartate. Le parole da pianta
sono un elenco: una parola giusta ma rara fa scartare. Si parte solo dalle pagine della prima pulizia: se quella non
ha visto l'allegato, qui l'asta è «mancante».

Che cosa NON fa: non scrive mai in «planimetrie_approvate» (ci entra solo quello che Daniele approva), non tocca le
pagine pulite né gli originali, non va in rete, non usa l'AI a pagamento. Il motivo di uno scarto non riporta mai il
testo letto (potrebbe essere proprio il nome).

Uso (con il Python di AstePulizia/venv):
    python pulizia/planimetrie_dossier.py 4649239 4654266          # alcune aste
    python pulizia/planimetrie_dossier.py --elenco aste.txt        # un numero per riga
    python pulizia/planimetrie_dossier.py --tutte                  # tutte quelle con planimetrie pulite (riprende)
    … --uscita CARTELLA   dove scrivere (mai planimetrie_approvate)   … --rifai   rifà anche quelle già nel registro
    … --comuni FILE       «numero<TAB>comune», dal database: il nome del paese scritto sul disegno non fa scartare
    … --indicazioni FILE  le indicazioni certe (asta, pagina, riquadro, piano, interno, fonte, tipo); se manca, quello in AstePulizia
    … --avvisi FILE       che cosa vende ogni asta (foglio/particella/subalterno, piani, perizia): senza, niente è «pronta»
    … --decisioni FILE    le decisioni di Daniele su singole aste (asta, esito, nota, pagina, riquadro); se manca, il file accanto a questo
    … --aspetta NOME      prima di ogni asta aspetta che non giri nessun processo con NOME nel comando (un altro giro
                          pesante); si può ripetere, un nome per ogni lavoro a cui cedere il passo
    … --stesso-processo   tutte le aste nello stesso processo (per le prove: gli esiti al limite possono cambiare)
    … --cerca-in-pdf FILE stampa le pagine di un PDF (una perizia) che possono essere piante di casa

Prove: python -m unittest pulizia/test_planimetrie_dossier.py   (quelle con i lettori veri girano solo sul Mac)
"""
from __future__ import annotations

import csv
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import unicodedata
from pathlib import Path

import numpy as np
from PIL import Image

BASE = Path(os.environ.get("ASTE_PULIZIA") or Path.home() / "Library/Application Support/AstePulizia")
PULITE = BASE / "pulite"
REGISTRO_PULITE = PULITE / "registro_planimetrie_pvp.tsv"
ATTI = BASE / "atti_pvp"
USCITA = BASE / "planimetrie_dossier"
VIETATA = "planimetrie_approvate"     # la cartella che legge il Dossier: qui non ci si scrive mai
CAMPI = ["asta", "esito", "motivo", "file", "pagina", "origine", "larghezza", "altezza", "scritte_mm", "pagine_viste",
         # i dati per la didascalia del Dossier (li usa chi scrive la pagina 4, non questo programma)
         "tipo", "piano", "interno", "altre_piante", "pagine_non_mostrate", "indicazione",
         # perché è certo che sia la casa in vendita, e i dati del confronto (foglio/particella/subalterno)
         "certezza", "catasto_pianta", "catasto_avviso", "piani_casa", "piani_mancanti", "quando"]
INDICAZIONI = BASE / "planimetrie_dossier_indicazioni.tsv"
CAMPI_INDICAZIONI = ["asta", "pagina", "riquadro", "piano", "interno", "fonte", "tipo"]     # tipo: facoltativo

COLONNA_MM = 82.0          # larghezza del riquadro «Planimetria» a pagina 4: mezza colonna (86,5 mm) meno bordo e margine
LARGHEZZA_MAX = 1600       # Pomezia è 1530 px
PROPORZIONE_MAX = 1.25     # altezza / larghezza: più alta di così spinge fuori pagina i dati (Pomezia è 1,22)
PESO_MAX = 400 * 1024      # il Dossier pesa già 800 KB: la planimetria non deve raddoppiarlo
MAX_PAGINE = 24            # pagine pulite guardate per asta (le foto di un «foto e planimetrie» si scartano in un attimo)
DPI_ORIGINALE = 300
COPERTO_MAX = 0.05         # quota del ritaglio coperta di nero oltre la quale il disegno è rovinato (Pomezia: una barretta)
SCRITTA_MINIMA_MM = 0.9    # sotto, nella mezza colonna le scritte non si leggono (si segnala, non si scarta)


# ================================================================ 1. le regole sul testo (senza lettori: si provano da sole)
_SPAZIATA = re.compile(r"(?<![a-z])(?:[a-z] ){3,}[a-z](?![a-z])")


def piano(t: str) -> str:
    """Minuscolo, senza accenti, e con le parole scritte a lettere staccate riunite («b a g n o» è «bagno»,
    «R O S S I» è «rossi»)."""
    s = "".join(c for c in unicodedata.normalize("NFD", t) if unicodedata.category(c) != "Mn").lower()
    return _SPAZIATA.sub(lambda m: m.group(0).replace(" ", ""), s)


# Parole che su una planimetria non dicono niente di nessuno. Tutto il resto, se è una parola intera, è «nel dubbio».
_VOCI = """
cucina cucinino cucinotto cottura angolo bagno bagni bagnetto doccia antibagno anti camera camere cameretta letto
matrimoniale singola doppia soggiorno pranzo salone sala salotto tinello ingresso ingr entrata corridoio disimpegno
disimp ripostiglio ripost lavanderia stireria studio studiolo guardaroba cabina armadio balcone balconi terrazzo
terrazza terrazzino loggia loggiato veranda portico porticato patio cantina cantine cantinola soffitta sottotetto
mansarda locale locali sgombero deposito magazzino legnaia stalla fienile garage autorimessa rimessa posto auto
scoperto scoperta coperto coperta cortile corte giardino orto area aree esterna esterno pertinenza pertinenziale
esclusiva esclusivo comune comuni condominiale condominio vano vani scala scale ascensore pianerottolo androne atrio
centrale termica caldaia tecnico tecnici intercapedine cavedio chiostrina pozzo luce lucernario vuoto tetto copertura
lastrico solare solari praticabile accessibile manutenzione pannelli negozio ufficio uffici laboratorio retro
retrobottega esposizione officina capannone tettoia serra piscina taverna tavernetta hobby palestra dispensa
spogliatoio servizi servizio igienico igienici forno camino cisterna vasca terrapieno volume volumi sgabuzzino
stenditoio soppalco bussola filtro passaggio accesso carrabile carraio pedonale rampa cancello marciapiede parcheggio
abitazione appartamento alloggio villa villino fabbricato edificio palazzina corpo lotto unita immobiliare urbana
piano piani terra terreno rialzato seminterrato interrato primo secondo terzo quarto quinto sesto settimo ottavo nono
decimo ultimo ammezzato sottostrada strada attico superattico copertura
altezza media minima massima metri metro scala orientamento nord superficie netta lorda utile calpestabile circa
planimetria planimetrie pianta piante sezione prospetto stato attuale rilievo foglio particella mappale subalterno
interno catasto fabbricati edilizio urbano nuovo agenzia entrate territorio provinciale dichiarazione protocollo data
scheda schede formato acquisizione stampa richiesto totale ultima atti situazione identificativi catastali civico
altra altre altro altri stessa stesso proprieta aliena altrui terzi confine confinante confinanti pubblica privata
comunale statale vicinale distacco fiume fosso canale ferrovia mare parco giardini pubblici spazio spazi
della dello degli delle dalla dallo sulla sullo nella nello alla allo agli alle con per non sopra sotto verso lato
fuori pavimentata pavimentato ambientali ambientale sogg disimp ripost bagn corr terr balc cant sgomb lavand
via viale vicolo piazza piazzale largo corso contrada localita lungomare frazione borgo prov provincia numero
immobile situato presentata allegata ufficio tecnico erariale ministero finanze direzione generale servizi tecnici
erariali decreto legge aprile lire modulario modello dati catastali identificativo dimostrazione grafica subalterni
elaborato planimetrico superiore inferiore linea linee colmo gronda falda falde lati lato muratura murature muro
muri tramezzo tramezzi tramezzatura tramezzature interne interni esterne esterni mancante mancanti ispezionabile
concessione edilizia sanatoria condono autorizzato autorizzata difformita difforme conforme come legenda demolire
demolizione demolito costruire costruzione costruito esistente progetto variante ampliamento apertura aperture
finestra finestre porta porte portafinestra ringhiera parapetto pilastro pilastri trave travi solaio controsoffitto
pavimento quota quote livello dislivello gradini gradino pendenza tetto piana inclinata inclinato abbaino terrapieno
scavo riporto recinzione siepe alberi prato aiuola viale vialetto ghiaia asfalto lastricato pozzetto fognatura
contatore contatori quadro elettrico idrico autoclave serbatoio stufa caminetto canna fumaria lavabo lavello bidet
vaso piatto frigo lavatrice divano tavolo armadi mobile sottoscala sopra vista dall alto zona giorno notte
ingombro proiezione sporto aggetto pensilina cornicione fabbricati adiacente adiacenti limitrofo limitrofi
esclusiva pertinenze accessorio accessori principale secondario secondaria
monolocale rilevato ricovero passo
"""
# FALSI ALLARMI (prova del 02/01/2027): parole comuni dei disegni e delle legende che fermavano piante pulite, prese
# da quelle lette più volte sulle scartate. Solo parole che non sono nomi né cognomi, e che non somigliano a un cognome
# diffuso per una lettera (per questo mancano «mappa», «corsia», «traversa», «calle», «libera», «buono», «fattore», «pratica», «leggera», «murata»).
_VOCI_IN_PIU = """
part mapp prop propr rapp conf lett tipo foto case vico salita discesa rione piazzetta stradone stradetta
originale dimensione dimensioni cornice ballatoio transitabile sottostante riservato riportato realizzata
realizzato porzione popolari padronale manovra macchina macchine luoghi living istituto indicazione estratto
dipartimento censito autorizzazione aperta aperto annotazioni andito affaccio isolamento resede
plexiglas limite distinzione graffata graffato graffate commerciale coefficiente calcolo ambiente ambienti regione
residenziale duplex soggetto utilizzabile confronto disegnato
"""
VOCI = frozenset(_VOCI.split()) | frozenset(_VOCI_IN_PIU.split())
_RADICI = frozenset(v[:-1] for v in VOCI if len(v) >= 5)
# parole che dicono «questa è la pianta di una casa»: ne serve almeno una, altrimenti può essere una mappa o altro
_AMBIENTI = frozenset("""cucina cucinino cucinotto cottura bagno bagni doccia antibagno camera camere cameretta letto
soggiorno pranzo salone sala salotto tinello ingresso corridoio disimpegno ripostiglio lavanderia studio balcone
terrazzo terrazza loggia veranda portico cantina soffitta sottotetto locale sgombero deposito magazzino garage
autorimessa cortile corte giardino vano scala piano pianta negozio ufficio laboratorio""".split())
# dopo queste parole viene il nome di una strada o di un paese (anche «via Giuseppe Garibaldi»): non è il nome di qualcuno
# le stanze di dentro: tra più pagine pronte vince quella che ne nomina di più (l'appartamento, non il lastrico o il box)
_STANZE = frozenset("""cucina cucinino cottura bagno bagni doccia camera camere cameretta letto soggiorno pranzo salone
sala salotto tinello ingresso corridoio disimpegno ripostiglio lavanderia studio""".split())
_LUOGO = re.compile(r"\b(via|viale|vicolo|piazza|piazzale|piazzetta|largo|corso|strada|stradone|contrada|localita|loc|"
                    r"lungomare|lungotevere|lungarno|salita|discesa|traversa|borgo|frazione|rione|calle|vico|"
                    r"comune\s+di|provincia\s+di|provinciale\s+di|prov|ufficio\s+di)\b\.?")
_DOPO_LUOGO = 4            # quante parole dopo la parola di luogo passano senza controllo
# NOMI DOPO LA VIA (Daniele, 02/01/2027). Il nome della via finisce prima, se si incontra una di queste parole o un
# numero civico dopo il nome: quello che segue («Via Roma prop. …», «Via Roma 3 …») si controlla come ogni altra scritta.
_FINE_VIA = re.compile(r"prop|propr|propriet[a-z]*|ditta|eredi|fam|famiglia|sig|sigg|sigra")
_ARTICOLI = frozenset("di del dei della delle degli dello dell d de da la le lo il i gli l".split())
# Dopo queste parole di luogo (quelle che la prova dei falsi allarmi ha aggiunto alle voci note) il nome passa solo
# se è quello della via della casa, scritto nell'avviso: altrimenti la pianta è «da guardare».
_LUOGO_DA_AVVISO = frozenset("vico salita rione discesa piazzetta stradone".split())

# il nome della provincia dell'asta si legge spesso sul disegno («Ufficio provinciale di Latina»): non è il nome di nessuno
PROVINCE = dict(p.split("=") for p in """AG=agrigento AL=alessandria AN=ancona AO=aosta AP=ascoli,piceno AQ=aquila AR=arezzo
AT=asti AV=avellino BA=bari BG=bergamo BI=biella BL=belluno BN=benevento BO=bologna BR=brindisi BS=brescia
BT=barletta,andria,trani BZ=bolzano CA=cagliari CB=campobasso CE=caserta CH=chieti CL=caltanissetta CN=cuneo CO=como
CR=cremona CS=cosenza CT=catania CZ=catanzaro EN=enna FC=forli,cesena FE=ferrara FG=foggia FI=firenze FM=fermo
FR=frosinone GE=genova GO=gorizia GR=grosseto IM=imperia IS=isernia KR=crotone LC=lecco LE=lecce LI=livorno LO=lodi
LT=latina LU=lucca MB=monza,brianza MC=macerata ME=messina MI=milano MN=mantova MO=modena MS=massa,carrara MT=matera
NA=napoli NO=novara NU=nuoro OR=oristano PA=palermo PC=piacenza PD=padova PE=pescara PG=perugia PI=pisa PN=pordenone
PO=prato PR=parma PT=pistoia PU=pesaro,urbino PV=pavia PZ=potenza RA=ravenna RC=reggio,calabria RE=reggio,emilia
RG=ragusa RI=rieti RM=roma RN=rimini RO=rovigo SA=salerno SI=siena SO=sondrio SP=spezia SR=siracusa SS=sassari
SU=sardegna SV=savona TA=taranto TE=teramo TN=trento TO=torino TP=trapani TR=terni TS=trieste TV=treviso UD=udine
VA=varese VB=verbania VC=vercelli VE=venezia VI=vicenza VR=verona VT=viterbo VV=vibo,valentia""".split())


class Luoghi(tuple):
    """Le parole del comune e della provincia dell'asta. In più porta `via`: le parole del nome della via della casa,
    come la scrive l'avviso (vuoto se l'avviso non la dà)."""
    via: frozenset = frozenset()


def luoghi_di(sigla: str = "", comune: str = "", via: str = "") -> tuple:
    """Le parole del comune e della provincia dell'asta, come le confronta il controllo (minuscole, senza accenti).
    via: l'indirizzo della casa scritto nell'avviso (per i nomi dopo «vico», «salita», «rione»)."""
    parole = re.findall(r"[a-z]{4,}", piano(comune)) + PROVINCE.get((sigla or "").upper(), "").split(",")
    luoghi = Luoghi(sorted({w for w in parole if w}))
    luoghi.via = frozenset(re.findall(r"[a-z]{4,}", piano(via)))
    return luoghi


_N = "0-9LMNPQRSTUVOIZBG"  # cifre, lettere dell'omocodia e lettere che un lettore scambia per cifre
_CF = re.compile(r"[A-Z]{6}[%s]{2}[A-EHLMPRST][%s]{2}[A-Z][%s]{3}[A-Z]" % (_N, _N, _N))
_CF_PEZZO = re.compile(r"[A-Z]{6}[0-9]{2}[A-EHLMPRST][0-9]{2}")      # cognome, nome, anno, mese, giorno: basta questo

_PAROLE = [
    ("la parola richiedente, intestatario o ditta", re.compile(
        r"richiedent|intestat|\bditta\b|\beredi\b|coniug|\bnat[oa]\s+(a|il)\b|\bresidente\b|cod\w*\.?\s*fisc|\bc\.\s?f\.?\s*:")),
    ("firma digitale", re.compile(r"firmat\w*\s*da|emess\w*\s*da|arubapec|serial\s*#|namirial|infocert")),
    ("tecnico, firma o timbro", re.compile(
        r"\bfirma\b|firmat|\btimbro|\bil\s+tecnico|tecnico\s+(incaricato|rilevatore|redattore|abilitato)|progettist|"
        r"redatt[oa]\s+da|compilat|dichiarant|sottoscritt|iscritt\w*\s+all|\balbo\b|ordine\s+degli|collegio\s+dei|"
        r"\bin\s+fede\b|\bdirettore\b|\bnotai|\bc\.?\s?t\.?\s?u\b|\bcustode\b|\bdelegat|\bperit[oi]\b|consulente|"
        r"architett|geometra|ingegner")),
    ("marchio o scritta di un sito", re.compile(
        r"www\.|https?:|\b[a-z0-9-]{3,}\.(it|com|net|eu|org)\b|[\w.]+@[\w.]+\.[a-z]{2,}|aste\s*giudiziarie|astegiudiziarie|"
        r"astalegale|fallco|asteannunci|\bivg\b|portale\s+delle\s+vendite|tribunal|giustizia|copyright|riproduzione\s+vietata")),
    ("telefono", re.compile(r"\b(tel|cell|fax)\b\.?\s*:?\s*\+?\d|\b3\d{2}[\s./-]?\d{6,7}\b")),
]
_TITOLO = re.compile(r"\b(geom|arch|ing|dott|dr|sig|sigg|sigra|avv|rag|prof)\b\.?\s*(?:ra\b\.?\s*|ri\b\.?\s*)?([a-z']{3,})")
_PROPRIETA = re.compile(r"propriet\w*'?\s+(?:(?:di|del|della|dei|degli|delle|dell|d)\b'?\s*)*([a-z']{3,})")
_PAROLA = re.compile(r"[a-z']{4,}")
FIDUCIA_MINIMA = 0.3       # sotto, una riga di Vision è quasi sempre un pezzo di disegno scambiato per lettere


def _distanza(a: str, b: str, tetto: int) -> int:
    """Quante lettere cambiano tra due parole (Levenshtein), fermandosi a tetto + 1."""
    if abs(len(a) - len(b)) > tetto:
        return tetto + 1
    prima = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        riga = [i]
        for j, cb in enumerate(b, 1):
            riga.append(min(prima[j] + 1, riga[j - 1] + 1, prima[j - 1] + (ca != cb)))
        if min(riga) > tetto:
            return tetto + 1
        prima = riga
    return prima[-1]


def _vicina(p: str, voci) -> bool:
    """Un lettore sbaglia una lettera («leito», «pannelui»): fino a 4 lettere deve essere uguale, da 5 ne passa una
    sbagliata, da 10 due. Così un nome corto non passa per somiglianza."""
    tetto = 0 if len(p) < 5 else 1 if len(p) < 10 else 2
    return tetto > 0 and any(_distanza(p, v, tetto) <= tetto for v in voci if len(v) >= 5)


def nota(parola: str, luoghi=()) -> bool:
    """La parola è una voce da planimetria (anche al plurale, al femminile o con una lettera letta male) oppure il
    nome del comune o della provincia dell'asta?"""
    p = parola.strip("'")
    if "'" in p:                                     # «all'ufficio», «dell'immobile»: conta quello che viene dopo
        p = p.split("'")[-1]
    return len(p) < 4 or p in VOCI or p[:-1] in _RADICI or p in luoghi or _vicina(p, VOCI)


def codice_fiscale(testo: str) -> bool:
    """Un codice fiscale, intero o a pezzi, anche scritto con gli spazi o con cifre lette come lettere."""
    s = re.sub(r"[^A-Z0-9]", "", testo.upper())
    if _CF_PEZZO.search(s):
        return True
    for m in _CF.finditer(s):
        t = m.group(0)
        if sum(c.isdigit() for c in t[6:8] + t[9:11] + t[12:15]) >= 3:
            return True
    return False


def _nomi_di_via(t: str):
    """Per ogni parola di luogo del testo (già passato da `piano`): (la parola di luogo, [(posizione, parola)] del nome
    che la segue). Il nome è lungo al massimo _DOPO_LUOGO parole e finisce prima se si incontra «prop.», «propr.»,
    «proprietà», «ditta», «eredi», «fam.», «sig.», oppure un numero civico dopo il nome («Via Roma 3 …»). Il numero
    che viene subito dopo la parola di luogo è del nome: «Via 4 Novembre», «Piazza del 25 Aprile»."""
    for m in _LUOGO.finditer(t):
        nome = []
        for p in re.finditer(r"[a-z']+|\d+", t[m.end():]):
            w = p.group(0)
            if w.isdigit():
                if any(v.strip("'") not in _ARTICOLI for _, v in nome):
                    break                            # il numero civico: la via finisce qui
                continue
            if _FINE_VIA.fullmatch(w.strip("'")):
                break
            nome.append((m.end() + p.start(), w))
            if len(nome) >= _DOPO_LUOGO:
                break
        yield m.group(1), nome


def _non_dell_avviso(testo: str, luoghi=()) -> bool:
    """Dopo «vico», «salita», «rione» (_LUOGO_DA_AVVISO) c'è un nome che non è quello della via della casa scritto
    nell'avviso (luoghi.via), né una voce da planimetria, né il paese dell'asta."""
    casa = getattr(luoghi, "via", frozenset())
    for luogo, nome in _nomi_di_via(piano(testo)):
        if luogo in _LUOGO_DA_AVVISO and any(not nota(w, luoghi) and w.strip("'").split("'")[-1] not in casa for _, w in nome):
            return True
    return False


def parole_ignote(testo: str, luoghi=()) -> list[str]:
    """Le parole intere che non sono voci da planimetria né il nome di una strada o di un paese."""
    t = piano(testo)
    libere = set()                                   # posizioni (inizio) delle parole coperte da «via …», «comune di …»
    for luogo, nome in _nomi_di_via(t):
        libere.update(dove for dove, w in nome)
    pezzi = list(re.finditer(r"[a-z']+", t))         # una parola letta a pezzi: «cu cina», «sc he da»
    for n in (2, 3):
        for k in range(len(pezzi) - n + 1):
            unita = "".join(x.group(0) for x in pezzi[k:k + n])
            if len(unita) >= 5 and (unita in VOCI or unita[:-1] in _RADICI):
                libere.update(x.start() for x in pezzi[k:k + n])
    return [m.group(0) for m in _PAROLA.finditer(t) if m.start() not in libere and not nota(m.group(0), luoghi)]


# parole vietate lunghe: valgono anche con una o due lettere lette male («riuhiedente», «geornetra»)
_VIETATE_LUNGHE = ("richiedente", "intestatario", "intestato", "intestata", "geometra", "architetto", "ingegnere",
                   "tribunale", "consulente", "dichiarante", "progettista", "sottoscritto", "compilata", "compilato")


def segnale(testo: str, luoghi=()) -> str | None:
    """Il segnale forte che fa scartare, da qualunque lettore e rotazione venga, oppure None. Mai il testo letto."""
    if codice_fiscale(testo):
        return "codice fiscale"
    t = piano(testo)
    for motivo, rx in _PAROLE:
        if rx.search(t):
            return motivo
    for p in re.findall(r"[a-z]{8,}", t):
        if p in VOCI or p[:-1] in _RADICI:
            continue
        if _vicina(p, _VIETATE_LUNGHE[:4]):
            return "la parola richiedente, intestatario o ditta"
        if _vicina(p, _VIETATE_LUNGHE[4:]):
            return "tecnico, firma o timbro"
    m = _TITOLO.search(t)
    if m and not nota(m.group(2), luoghi):
        return "titolo seguito da un nome"
    m = _PROPRIETA.search(t)
    if m and not nota(m.group(1), luoghi):
        return "proprietà seguita da un nome"
    return None


def innocua(testo: str, luoghi=()) -> bool:
    """La lettura spiega la scritta senza dubbi: nessuna parola ignota e almeno una voce nota, oppure soprattutto
    numeri e sigle («H = 2,70», «W.C.», «mq 12»). Una lettura vuota o di sole letterine non spiega niente."""
    if segnale(testo, luoghi) or parole_ignote(testo, luoghi):
        return False
    t = piano(testo)
    if any(len(p.strip("'")) >= 4 for p in _PAROLA.findall(t)):
        return True                                  # c'è almeno una parola intera, ed è nota
    lettere, cifre = sum(c.isalpha() for c in t), sum(c.isdigit() for c in t)
    return cifre >= 1 and lettere <= 2 * cifre + 3 or (2 <= lettere <= 6 and "." in t)


def motivo_riga(testo: str, fiducia: float = 1.0, parole: bool = True, luoghi=()) -> str | None:
    """Perché questa riga, letta dritta, fa scartare la planimetria, oppure None. Il motivo non riporta mai il testo."""
    m = segnale(testo, luoghi)
    if m:
        return m
    if parole and fiducia >= FIDUCIA_MINIMA and parole_ignote(testo, luoghi):
        return "scritta che non è una parola da planimetria"
    return None


def voci_di_casa(righe, luoghi=()) -> int:
    """Quante voci diverse da pianta di casa sono state lette (cucina, bagno, piano…)."""
    trovate = set()
    for testo, *_ in righe:
        for p in re.findall(r"[a-z']{4,}", piano(testo)):
            if p in _AMBIENTI or p[:-1] + "a" in _AMBIENTI or p[:-1] + "o" in _AMBIENTI:
                trovate.add(p[:-1])
    return len(trovate)


def stanze_nominate(righe) -> int:
    """Quante volte le scritte nominano una stanza di dentro (cucina, letto, bagno… anche abbreviate: «cuc.», «sogg.»)."""
    n = 0
    for testo, *_ in righe:
        for p in re.findall(r"[a-z]{3,}", piano(testo)):
            n += p in _STANZE or p[:-1] + "a" in _STANZE or p[:-1] + "o" in _STANZE or p in ("cuc", "sogg", "dis", "disimp", "rip", "ripost", "ingr")
    return n


_TESTATA = re.compile(r"agenzia del(?:le)? (?:territorio|entrate)|ufficio tecnico erariale|ufficio provinciale|"
                      r"catasto (?:edilizio|fabbricati|dei fabbricati)|ministero delle finanze|modulario|direzione generale|"
                      r"dichiarazione protocollo|identificativi catastali|ultima planimetria in atti|accertamento")


def pianta_dalle_scritte(righe) -> bool:
    """FALSI ALLARMI (prova del 02/01/2027). Il ritaglio non ha stanze chiuse (le porte sono aperte nel tratto) o la
    pianta è piccola nel ritaglio, ma le scritte dicono che è la pianta di una casa: nominano almeno due stanze di
    dentro (cucina, bagno, letto… anche «cuc.», «rip.»). Non vale se nel ritaglio c'è la testata del modulo del
    catasto: lì il ritaglio non ha trovato il disegno."""
    buone = [r for r in righe if r[2] == "vision" and r[1] >= 0.5]
    if any(_TESTATA.search(piano(r[0])) for r in buone):
        return False
    return stanze_nominate(buone) >= 2


def locali_di_casa(righe) -> bool:
    """Sulla pianta è scritto almeno un locale di casa: una stanza (anche «rip.», «dis.»), un «w.c.», o la «K» della
    cucina da sola. Serve quando l'avviso vende più immobili insieme (la casa e il box): una pianta senza nessuno di
    questi nomi può essere quella del box, anche se il subalterno è giusto (San Nazzaro Sesia 4643883: usciva
    l'autorimessa, con la scritta a mano che i lettori non leggono)."""
    if stanze_nominate(righe):
        return True
    testi = [piano(testo).strip() for testo, *_ in righe]
    return any(_WC.search(t) or t in ("k", "k.") for t in testi)


# le pertinenze: locali che si vendono insieme alla casa ma non sono la casa
_PERTINENZE = frozenset("""deposito depositi cantina cantine cantinola box garage autorimessa rimessa magazzino magazzini
soffitta soffitte sottotetto lastrico terrazza terrazzo legnaia tettoia stalla fienile pollaio porcilaia sgombero
ricovero locale""".split())


# gli annessi di campagna: se la pianta ne nomina uno e nessuna stanza dove si abita, è la pianta dell'annesso, anche
# se c'è un ripostiglio (Grosio: «ripostiglio» e «fienile»)
_RUSTICI = frozenset("fienile fienili stalla stalle pollaio porcilaia legnaia tettoia ricovero".split())
_DI_SERVIZIO = frozenset("ingresso corridoio disimpegno ripostiglio lavanderia".split())
_WC = re.compile(r"\bw\.?\s?c\b")


def solo_pertinenza(righe) -> bool:
    """Le scritte nominano una pertinenza (deposito, cantina, box, soffitta, terrazza…) e nessuna stanza di dentro
    (cucina, camera, bagno, ma anche ripostiglio o disimpegno: molte piante di appartamento scrivono solo quelli): è
    la pianta della cantina o del lastrico, non della casa. Per un annesso di campagna (fienile, stalla, legnaia…)
    ripostiglio, disimpegno, corridoio, ingresso e lavanderia non bastano: ci vuole una stanza dove si abita.
    Una pianta senza scritte non dice niente, e qui non conta."""
    testi = [piano(testo) for testo, *_ in righe]
    parole = [p for t in testi for p in re.findall(r"[a-z]{3,}", t)]
    if any(p in _RUSTICI for p in parole):
        abitata = any(_WC.search(t) for t in testi) or any(
            (p in _STANZE or p[:-1] + "a" in _STANZE or p[:-1] + "o" in _STANZE or p in ("cuc", "sogg")) and p not in _DI_SERVIZIO
            for p in parole)
        return not abitata
    if stanze_nominate(righe):
        return False
    return any(p in _PERTINENZE and p != "locale" for p in parole)


# ---------------------------------------------------------------- i dati per la didascalia e le piante con più unità
_ORDINALI = "primo secondo terzo quarto quinto sesto settimo ottavo nono decimo undicesimo dodicesimo".split()
_PIANI_A_PAROLE = ("fuori terra|terra|terreno|rialzato|seminterrato|semi interrato|interrato|sottostrada|sotto strada|sottotetto|sotto tetto|"
                   "ammezzato|mezzanino|attico|copertura|cantinato|" + "|".join(_ORDINALI))
# dopo «piano»: una parola (certa), «S1», oppure un numero, in cifre o romano. Un numero romano scritto a mano i
# lettori lo leggono una volta «II», una volta «Il», una volta «Ill»: il pezzo si prende tutto, e se non è un numero
# pulito il piano è dubbio (vedi piani_letti).
_PIANO = re.compile(r"\bpiano\s*:?\s*(%s|s\s?\d\b|[ivxl1|!]{1,5}(?![a-z0-9])|\d{1,2}\b)" % _PIANI_A_PAROLE)
# «primo piano», «2° piano»; non «interno 7 piano 2» (il 7 è l'interno): la cifra vale solo con il segno ° o ^
_PIANO_PRIMA = re.compile(r"\b(?:(%s)\s+|(\d{1,2})\s*[°^º]\s*)piano\b" % "|".join(_ORDINALI))
_PIANO_SIGLA = re.compile(r"\bp\.\s?(t|s\s?\d|\d{1,2})\b")
_PIANTA_SIGLA = re.compile(r"\bpianta\s+(s\s?\d)\b")          # «PIANTA S1 H=2,20» (Zoppola 4677508): non si leggeva
# «PIANO PRIMO SOTTOSTRADA», «1° piano interrato», «piano primo seminterrato»: il numero conta i piani sotto terra.
# È un piano sotto terra, non il primo (Lissone 4650203: usciva «primo»).
_SOTTO_TERRA = r"(?:interrato|seminterrato|semi interrato|sottostrada|sotto strada|sotterraneo|entro terra)"
_ORD_SOTTO = r"(?:\d{1,2}\s*[°^º]?|%s)" % "|".join(_ORDINALI)
_N_SOTTO_TERRA = re.compile(r"\b(?:piano\s+%s|%s\s+piano)\s+(%s)\b" % (_ORD_SOTTO, _ORD_SOTTO, _SOTTO_TERRA))
_ROMANI = {"i": 1, "ii": 2, "iii": 3, "iv": 4, "v": 5, "vi": 6, "vii": 7, "viii": 8, "ix": 9, "x": 10}
_ORDINE_PIANI = ["interrato", "seminterrato", "terra", "fuori terra", "rialzato", "ammezzato"] + _ORDINALI + ["sottotetto", "attico", "copertura"]
_PAROLE_DI_PIANO = frozenset(_PIANI_A_PAROLE.split("|"))
SOTTO = ("interrato", "seminterrato")      # i piani dove non si abita: da soli non sono la pianta della casa
DUBBIO = "?"                               # un numero di piano letto male: non si sa quale sia


def _nome_piano(p: str) -> str:
    p = re.sub(r"\s+", " ", p.strip())
    if p in ("terreno", "t"):
        return "terra"
    if p in ("semi interrato", "cantinato"):
        return "seminterrato"
    if p in ("sottostrada", "sotto strada") or re.fullmatch(r"s ?\d", p):
        return "interrato"
    if p in ("sotto tetto",):
        return "sottotetto"
    if p == "mezzanino":
        return "ammezzato"
    n = int(p) if p.isdigit() else _ROMANI.get(p)
    if n is not None:
        return "terra" if n == 0 else _ORDINALI[n - 1] if n <= len(_ORDINALI) else "%d°" % n
    if re.fullmatch(r"[ivxl1|!]+", p):                 # «il», «iil», «ill», «1l»: un numero romano letto male
        return DUBBIO
    return p


def _piani_di(testo: str) -> list[tuple[str, bool]]:
    """I piani nominati in una riga: [(nome, a parole)]. A parole («terra», «primo») è certo; a numero («II°», «2»,
    «P.1») vale solo se le letture della stessa scritta concordano. Un numero illeggibile torna come DUBBIO."""
    t0 = _N_SOTTO_TERRA.sub(lambda m: "piano " + ("seminterrato" if "semi" in m.group(1) else "interrato"), piano(testo))
    t = t0.replace("°", " ").replace("^", " ").replace("º", " ")
    out = []
    for rx, dove in ((_PIANO, t), (_PIANO_PRIMA, t0), (_PIANO_SIGLA, t), (_PIANTA_SIGLA, t)):
        for m in rx.finditer(dove):
            pezzo = next(g for g in m.groups() if g)
            nome = _nome_piano(pezzo)
            out.append((nome, re.sub(r"\s+", " ", pezzo.strip()) in _PAROLE_DI_PIANO))
    return out


def _in_fila(a, b) -> bool:
    """Due riquadri di scritta sulla stessa riga, uno dopo l'altro (anche in verticale), staccati meno di tre altezze.
    a è una parola intera («PIANO»): è più lunga che alta, e da lì si capisce in che verso corre la riga."""
    for i, j in ((1, 0), (0, 1)):                      # i: l'asse dell'altezza delle lettere; j: quello lungo cui si scrive
        ha, hb = a[i + 2] - a[i], b[i + 2] - b[i]
        if min(ha, hb) <= 0 or a[j + 2] - a[j] < ha or max(ha, hb) > 1.6 * min(ha, hb):
            continue
        if min(a[i + 2], b[i + 2]) - max(a[i], b[i]) < 0.6 * min(ha, hb):
            continue
        stacco = max(a[j], b[j]) - min(a[j + 2], b[j + 2])
        if -0.2 * min(ha, hb) <= stacco <= 3.0 * min(ha, hb):
            return True
    return False


def _titoli_divisi(testi) -> list:
    """Il titolo scritto largo («PIANO     PRIMO») i lettori lo danno in due pezzi, «PIANO» e «PRIMO», e il piano
    non si leggeva (Castel Sant'Angelo 4657566). Qui i due pezzi tornano insieme: una riga che dice solo «piano» si
    unisce alla scritta che le sta in fila, dello stesso lettore e della stessa rotazione."""
    righe = [t for t in testi if not isinstance(t, str) and len(t) >= 5]
    unite = []
    for t in righe:
        if piano(t[0]).strip(" .:-_") != "piano":
            continue
        for u in righe:
            if u is t or u[2] != t[2] or u[4] != t[4] or "pian" in piano(u[0]) or not _in_fila(t[3], u[3]):
                continue
            box = (min(t[3][0], u[3][0]), min(t[3][1], u[3][1]), max(t[3][2], u[3][2]), max(t[3][3], u[3][3]))
            unite.append(("piano " + u[0], min(t[1], u[1]), t[2], box, t[4]))
    return unite


def piani_letti(testi) -> list[str]:
    """I piani nominati nelle scritte («PIANTA PIANO TERRA», «Piano II°», «P.1», «primo piano», «PIANO S1»), con un
    nome solo per piano e dal basso verso l'alto. testi: stringhe, oppure le righe dei lettori.
    Un piano scritto a parole vale sempre. Un piano scritto a numero, quando arrivano le righe dei lettori (la stessa
    scritta letta più volte: due lettori, quattro rotazioni), vale solo se almeno due letture dicono lo stesso numero
    e nessuna ne dice un altro: «Piano II°» a mano, letto «II», «Il» e «I», non è certo e il piano resta vuoto."""
    trovati, gruppi = set(), []                        # gruppi: [riquadro, {posizione nella riga: [nomi letti]}]
    for t in list(testi) + _titoli_divisi(testi):
        riga = None if isinstance(t, str) else t
        for k, (nome, a_parole) in enumerate(_piani_di(t if riga is None else riga[0])):
            if a_parole:
                trovati.add(nome)
            elif riga is None or len(riga) < 4:
                if nome != DUBBIO:
                    trovati.add(nome)
            else:
                g = next((g for g in gruppi if max(_sovrapposto(g[0], riga[3]), _sovrapposto(riga[3], g[0])) >= 0.3), None)
                if g is None:
                    g = [riga[3], {}]
                    gruppi.append(g)
                g[1].setdefault(k, []).append(nome)
    for _, letture in gruppi:
        for nomi in letture.values():
            if len(nomi) >= 2 and len(set(nomi)) == 1 and nomi[0] != DUBBIO:
                trovati.add(nomi[0])
    return sorted(trovati, key=lambda x: _ORDINE_PIANI.index(x) if x in _ORDINE_PIANI else 99)


# nell'avviso: la cantina, la soffitta e il box hanno un piano loro, che sulla pianta della casa non c'è
_ACCESSORI = re.compile(r"\b(cantin[ae]|cantinola|soffitt[ae]|box|garage|autorimess[ae]|rimessa|post[oi] auto)\b")
# tra la pertinenza e il suo piano possono stare solo queste parole («cantina di circa 50 mq, posta al piano terra»):
# con qualunque altra in mezzo («rimessa, collegate internamente, poste al piano terra») il piano è anche della casa
_TRA_ACCESSORIO_E_PIANO = frozenset("""al a allo posto posta sito sita situato situata ubicato ubicata collocato collocata
di del della pertinenza pertinenziale esclusiva esclusivo auto coperto scoperto singolo doppio mq circa nel in non uso
ad annessa annesso sempre anche sub n nr cat categoria catastale superficie netti complessivi per un una ripostiglio
sulla corte condominiale""".split())
_SIGLE_COL_PUNTO = re.compile(r"\b(mq|sub|n|nr|cat)\.")
_DISTANZA_ACCESSORIO = 60


def piani_delle_pertinenze(testi) -> list[str]:
    """I piani che l'avviso nomina SOLO per la cantina, la soffitta o il box («cantina al piano terra», «box auto
    posto al piano S1»): se sulla pianta non si vedono, alla casa non manca niente. Un piano è di una pertinenza
    solo quando ogni volta che è nominato viene subito dopo una di quelle parole, nella stessa frase e con in mezzo
    soltanto parole di passaggio; in ogni altro caso resta un piano della casa (nel dubbio la pianta va guardata)."""
    di_pertinenza, di_casa = set(), set()
    for testo in testi:
        t0 = piano(testo if isinstance(testo, str) else testo[0])
        t = t0.replace("°", " ").replace("^", " ").replace("º", " ")
        for rx, dove in ((_PIANO, t), (_PIANO_PRIMA, t0), (_PIANO_SIGLA, t)):
            for m in rx.finditer(dove):
                nome = _nome_piano(next(g for g in m.groups() if g))
                prima = t[max(0, m.start() - _DISTANZA_ACCESSORIO):m.start()]
                parole = list(_ACCESSORI.finditer(prima))
                in_mezzo = _SIGLE_COL_PUNTO.sub(r"\1 ", prima[parole[-1].end():]) if parole else ""
                if parole and not re.search(r"[.;:\n]", in_mezzo) and all(
                        v in _TRA_ACCESSORIO_E_PIANO or v.isdigit() for v in re.findall(r"[a-z]+|\d+", in_mezzo)):
                    di_pertinenza.add(nome)
                else:
                    di_casa.add(nome)
    return sorted(di_pertinenza - di_casa - {DUBBIO}, key=lambda x: _ORDINE_PIANI.index(x) if x in _ORDINE_PIANI else 99)


_INTERNO = re.compile(r"\bint(?:erno)?\b\.?\s*(?:n\.?\s*)?(\d{1,3}\s?[a-z]?\b|[a-z]\b)")


def interno_letto(testi) -> str:
    """L'interno, ma solo se è certo che sia quello della casa in vendita: scritto sulla stessa riga del piano
    («Piano Secondo int. 7»). Un «INT. 6» da solo accanto a un muro è quasi sempre l'appartamento del vicino.
    Se le righe ne dicono più d'uno, niente."""
    trovati = set()
    for t in testi:
        t = piano(t if isinstance(t, str) else t[0])
        if _PIANO.search(t) or _PIANO_PRIMA.search(t):
            trovati.update(re.sub(r"\s", "", m.group(1)) for m in _INTERNO.finditer(t))
    return trovati.pop() if len(trovati) == 1 else ""


def piano_dell_interno(testi) -> str:
    """Il piano scritto sulla stessa riga dell'interno («Piano Secondo int. 7» → «secondo»): è quello della casa, anche
    se la pagina nomina altri piani (la cantina, il box). Vuoto se l'interno non è certo o le righe non concordano."""
    interno = interno_letto(testi)
    trovati = set()
    for t in testi if interno else []:
        t = piano(t if isinstance(t, str) else t[0])
        if any(re.sub(r"\s", "", m.group(1)) == interno for m in _INTERNO.finditer(t)):
            trovati.update(piani_letti([t]))
    return trovati.pop() if len(trovati) == 1 else ""


# il modulo del catasto (le sue intestazioni) e il disegno fatto dal perito: segni certi e segni deboli
_MODULO_CATASTO = re.compile(r"agenzia del(?:le)? (?:territorio|entrate)|ufficio tecnico erariale|ufficio provinciale|"
                             r"planimetria di u\.? ?i\.? ?u|ultima planimetria in atti|dichiarazione protocollo|"
                             r"accertamento della propriet|mod\.? ?b\b|scheda n")
_RILIEVO = re.compile(r"\brilievo\b|stato di fatto|stato dei luoghi|stato attuale|stato rilevato|restituzione grafica|"
                      r"elaborato grafico")
_CATASTALE = re.compile(r"catast|n\.? ?c\.? ?e\.? ?u\b")
_DEL_PERITO = re.compile(r"\bc\.? ?t\.? ?u\b|\bperi[tz]|esperto stimatore|\ballegato\b")


def tipo_di_pianta(testi) -> str:
    """«catastale» se la pagina porta le intestazioni del modulo del catasto; «disegno del perito» se dice rilievo,
    stato di fatto, stato rilevato…; vuoto se non è certo (la didascalia allora dice solo «Planimetria»).
    Un rilievo del perito che riporta i dati catastali («Stato rilevato», Fara in Sabina) resta un disegno del perito:
    la parola «catastale» da sola vale meno del titolo del disegno, e «allegato» o «CTU» meno di tutte."""
    tutto = " | ".join(piano(t if isinstance(t, str) else t[0]) for t in testi)
    for segno, tipo in ((_MODULO_CATASTO, "catastale"), (_RILIEVO, "disegno del perito"), (_CATASTALE, "catastale"),
                        (_DEL_PERITO, "disegno del perito")):
        if segno.search(tutto):
            return tipo
    return ""


_SCHEMA = re.compile(r"\bel\w{1,4}orato planimetric|dimostrazione grafica dei subaltern|elenco (?:dei )?subaltern|"
                     r"individuazione dell ?'?\s?(?:appartament|unita|immobil|alloggi)")


def schema_del_piano(testi) -> bool:
    """La pagina è un elaborato planimetrico o uno schema «con individuazione dell'appartamento»: disegna il piano
    intero con i numeri delle unità, non le stanze della casa in vendita. Nel Dossier non serve."""
    return bool(_SCHEMA.search(" | ".join(piano(t if isinstance(t, str) else t[0]) for t in testi)))


_CUCINA = re.compile(r"\b(cucin\w*|cottura|cuc)\b")
_SUB = re.compile(r"\bsub(?:alterno)?\b\.?\s*(\d{1,4})\b")
_RIGA_DI_TITOLO = re.compile(r"\b(?:pian[oi]|pianta|planimetria)\b")


def sub_del_titolo(righe) -> set[str]:
    """I subalterni nominati nel titolo di un disegno: una riga che dice insieme il subalterno e il piano («Pianta sub 4
    piano primo»). Il perito che disegna più unità mette una pagina per subalterno: se il titolo ne nomina uno che
    l'avviso non ha, quella pagina è di un altro immobile (4653897: in vendita il sub 3, e usciva la pianta del sub 4)."""
    trovati = set()
    for r in righe:
        if not isinstance(r, str) and (r[2] != "vision" or r[1] < 0.5):
            continue
        t = piano(r if isinstance(r, str) else r[0])
        if _RIGA_DI_TITOLO.search(t):
            trovati.update(m.group(1) for m in _SUB.finditer(t))
    return trovati


def piu_unita(righe) -> str | None:
    """Più appartamenti nella stessa pianta? Motivo dello scarto, o None.
    - due o più cucine in punti diversi (ogni appartamento ha la sua): non è certo quale sia in vendita;
    - tre o più subalterni diversi: è la pianta di un intero piano o un elenco di unità (due possono essere i vicini).
    Si esce dal dubbio solo con un'indicazione certa (file delle indicazioni)."""
    cucine, sub = [], set()
    for t, f, lettore, b, verso in righe:
        if lettore != "vision" or f < 0.5:
            continue
        tp = piano(t)
        sub.update(m.group(1) for m in _SUB.finditer(tp))
        for _ in _CUCINA.finditer(tp):
            if not any(max(_sovrapposto(b, c), _sovrapposto(c, b)) >= 0.3 for c in cucine):
                cucine.append(b)
                break
    if len(cucine) >= 2:
        return "più cucine nella stessa pianta: possono essere più appartamenti e non è certo quale sia in vendita"
    if len(sub) >= 3:
        return "più subalterni nella stessa pianta: non è la pianta di una sola casa"
    return None


# ---------------------------------------------------------------- quale casa è in vendita: foglio, particella, subalterno
_NUM = r"(?:n\.?\s*[°º]?\s*|nn\.?\s*|numero\s+)?:?\s*"
_ID = re.compile(
    r"\b(?:foglio|fogl|fg|fol)\b\.?\s*%s(?P<f>\d{1,4})\b"
    r"|\b(?:particella|particelle|part\.?\s?ll[ae]|part|p\.?lla|p\.?lle|mappale|mappali|mapp|map)\b\.?\s*%s(?P<p>\d{1,5})\b"
    r"|\b(?:subalterno|subalterni|subb?)\b\.?\s*%s(?P<s>\d{1,4}\b(?:\s*(?:,|e|ed)\s*\d{1,4}\b(?!\s*(?:vani|mq|metri|piani|euro|cat|classe)))*)" % (_NUM, _NUM, _NUM))
_LEGA = 90                  # caratteri entro cui foglio, particella e subalterno sono dello stesso immobile


def _n(v) -> str:
    """Un numero del catasto come lo si confronta: solo le cifre, senza zeri davanti («0031» è «31»); vuoto se non c'è."""
    m = re.search(r"\d+", str(v or ""))
    return str(int(m.group(0))) if m else ""


def _immobili(testo: str) -> list:
    """Come identificativi, ma ogni immobile tante volte quante è scritto (serve per contare le letture concordi)."""
    t = piano(testo or "")
    pezzi = [(m.start(), m.end(), "f" if m.group("f") else "p" if m.group("p") else "s", m) for m in _ID.finditer(t)]
    out, f, p, aperta, fine = [], "", "", False, -10 ** 6
    for i, (inizio, termine, tipo, m) in enumerate(pezzi):
        if inizio - fine > _LEGA:                        # troppo lontano da quello che precede: si ricomincia
            if aperta and f and p:
                out.append((f, p, ""))
            f, p, aperta = "", "", False
        if tipo == "f":
            if aperta and f and p:
                out.append((f, p, ""))
            nuovo = _n(m.group("f"))
            if p and not f and aperta:                   # «particella 288 del foglio 31»: il foglio arriva dopo
                f = nuovo
            else:
                f, p, aperta = nuovo, "", False
        elif tipo == "p":
            if aperta and f and p:
                out.append((f, p, ""))
            p, aperta = _n(m.group("p")), True
        elif p:
            if not f:                                    # «particella 288 sub 3 del foglio 31»
                dopo = next((q for q in pezzi[i + 1:i + 2] if q[2] == "f" and q[0] - termine <= 30), None)
                f = _n(dopo[3].group("f")) if dopo else ""
            if f:
                out.extend((f, p, _n(s)) for s in re.findall(r"\d+", m.group("s")))
                aperta = False
        fine = termine
    if aperta and f and p:
        out.append((f, p, ""))
    return out


def _senza_doppioni(immobili) -> set:
    """Toglie «foglio e particella senza subalterno» quando lo stesso foglio e la stessa particella ci sono anche con
    il subalterno: è lo stesso immobile scritto due volte, una volta per intero."""
    tutti = set(immobili or ())
    return {v for v in tutti if v[2] or not any(w[:2] == v[:2] and w[2] for w in tutti)}


def identificativi(testo: str) -> set:
    """Gli immobili nominati in un testo con i dati del catasto: {(foglio, particella, subalterno)}, il subalterno vuoto
    se non è scritto. «Fg. 31, Part. 288, Sub. 3», «foglio 16, particella 299, sub 4», «foglio 19 mappale 197
    subalterni 14 e 15», «particella n. 288 del Fg 31». Foglio, particella e subalterno valgono insieme solo se sono
    scritti vicini: un numero lontano è di un'altra frase."""
    return _senza_doppioni(_immobili(testo))


def _accanto(a, b, verso: int = 0) -> bool:
    """Due righe dei lettori stanno una sotto l'altra o una di seguito all'altra, come le voci dell'intestazione della
    scheda («Particella: 582» e, sotto, «Subalterno: 5»)? a, b: riquadri; verso: quello delle due scritte."""
    if verso in (90, 270):                               # scritte di fianco: si ragiona come se fossero dritte
        a, b = (a[1], a[0], a[3], a[2]), (b[1], b[0], b[3], b[2])
    h = max(1.0, min(a[3] - a[1], b[3] - b[1]))
    vuoto_y = max(a[1], b[1]) - min(a[3], b[3])          # negativo: si sovrappongono
    vuoto_x = max(a[0], b[0]) - min(a[2], b[2])
    return (vuoto_y <= 1.5 * h and vuoto_x < 0) or (vuoto_y <= -0.5 * h and vuoto_x <= 8 * h)


def _nel_disegno(r, disegno) -> bool:
    """La riga sta dentro il riquadro del disegno (il suo centro)?"""
    if not disegno or isinstance(r, str):
        return False
    x, y = (r[3][0] + r[3][2]) / 2, (r[3][1] + r[3][3]) / 2
    return disegno[0] <= x <= disegno[2] and disegno[1] <= y <= disegno[3]


def _voci_del_catasto(t: str) -> set:
    return {"f" if m.group("f") else "p" if m.group("p") else "s" for m in _ID.finditer(piano(t))}


def righe_dell_intestazione(righe, disegno=None) -> tuple[list, set]:
    """(le righe che dicono di quale casa è la pianta, i subalterni scritti altrove).
    Di quale casa è la pianta lo dicono solo l'intestazione della scheda, la riga sul margine e il titolo del perito
    (Daniele, 02/01/2027, Posta Fibreno 4668132: l'intestazione diceva subalterno 5, «Sub. 6» era scritto due volte
    fuori dai muri, ed era il vicino; l'avviso vendeva il 6 e la pianta usciva «pronta»). Le righe con foglio,
    particella o subalterno si guardano a gruppi: stanno nello stesso gruppo quelle scritte una sotto l'altra o una
    di seguito all'altra («Foglio: 1», sotto «Particella: 582», sotto «Subalterno: 5»). Un gruppo conta se:
    - dice tutto, foglio, particella e subalterno: è un'intestazione, una riga sul margine o un titolo, dovunque
      stia (un ritaglio venuto largo prende dentro anche il margine della scheda: Messina 4658301);
    - oppure sta fuori dal riquadro del disegno e nomina il foglio, o ha particella e subalterno nella stessa riga
      (la riga sul margine con «Foglio» letto male: Pelago 4666007).
    Tutto il resto è di un confinante: «Sub. 6» dentro il disegno, «part. 560» sul lato, «sub 11» in un angolo. I
    subalterni che non contano tornano a parte: servono a dire «da guardare» quando quello dell'avviso si legge
    solo lì. Una riga senza riquadro (solo testo) conta sempre: non si sa dove sta. disegno: (x0, y0, x1, y1)."""
    voci = [set() if isinstance(r, str) else _voci_del_catasto(r[0]) for r in righe]
    capo = list(range(len(righe)))

    def radice(k):
        while capo[k] != k:
            k = capo[k]
        return k
    con_voci = [k for k, v in enumerate(voci) if v]
    for n, k in enumerate(con_voci):
        for j in con_voci[:n]:
            if righe[k][4] == righe[j][4] and _accanto(righe[k][3], righe[j][3], righe[k][4]):
                capo[radice(k)] = radice(j)
    gruppi = {}
    for k in con_voci:
        gruppi.setdefault(radice(k), []).append(k)
    conta = set()
    for membri in gruppi.values():
        tutte = set().union(*(voci[k] for k in membri))
        fuori = not any(_nel_disegno(righe[k], disegno) for k in membri)
        if tutte >= {"f", "p", "s"} or (fuori and ("f" in tutte or any(voci[k] >= {"p", "s"} for k in membri))):
            conta.update(membri)
    buone, altrove = [], set()
    for k, r in enumerate(righe):
        if not voci[k] or k in conta:
            if isinstance(r, str) or voci[k] or not _nel_disegno(r, disegno):
                buone.append(r)
        else:
            altrove.update(m.group(1) for m in _SUB.finditer(piano(r[0])))
    return buone, {_n(v) for v in altrove}


def catasto_letto(righe, disegno=None) -> set:
    """Gli immobili scritti su una pagina (la scheda del catasto li porta nell'intestazione, «Foglio: 31 | Particella:
    288 | Subalterno: 3», e nella riga sul margine, «< Foglio 31 - Particella 288 - Subalterno 3 >»), dalle righe dei
    lettori. La stessa scritta viene letta più volte (quattro rotazioni) e ogni tanto con una cifra sbagliata («188»
    per «288»): un immobile vale solo se almeno due letture lo dicono uguale. Se non si legge, niente: l'insieme vuoto.
    Valgono solo l'intestazione e la riga sul margine (righe_dell_intestazione): quello che è scritto dentro il
    riquadro del disegno, `disegno`, è dei vicini."""
    voti = {}
    for v in _immobili(" | ".join(r if isinstance(r, str) else r[0] for r in righe_dell_intestazione(righe, disegno)[0])):
        voti[v] = voti.get(v, 0) + 1
    return _senza_doppioni(v for v, n in voti.items() if n >= 2)


def identificativi_del_pvp(dati) -> set:
    """Gli stessi, dai «dati catastali» che il PVP dà per ogni bene (una lista di voci con textFoglio, textParticella,
    textSubalterno…). Il subalterno a volte è scritto nel campo sbagliato (textSubParticella); un «graffato» che è un
    numero è un altro subalterno della stessa particella."""
    out = set()
    for d in dati or []:
        f, p = _n(d.get("textFoglio")), _n(d.get("textParticella"))
        if not f or not p:
            continue
        subs = [_n(d.get(k)) for k in ("textSubalterno", "textSubalterno2", "textSubParticella", "textGraffato")]
        subs = [s for s in subs if s]
        out.update((f, p, s) for s in subs or [""])
    return out


def confronta_catasto(scheda, avviso) -> str:
    """La pianta è della casa in vendita? «uguali», «diversi» o «incerto».
    - uguali: un immobile scritto sulla pianta è tra quelli dell'avviso (stesso foglio, stessa particella, stesso
      subalterno; senza subalterno da tutte e due le parti vale foglio e particella);
    - diversi: stesso foglio e stessa particella ma un altro subalterno (l'appartamento del vicino), oppure un'altra
      particella;
    - incerto: da una delle due parti i dati non ci sono, il subalterno c'è da una parte sola, oppure cambia solo il
      foglio (più facile una cifra letta male che un altro immobile con la stessa particella e lo stesso subalterno)."""
    scheda, avviso = _senza_doppioni(scheda), _senza_doppioni(avviso)
    if not scheda or not avviso:
        return "incerto"
    if scheda & avviso:
        return "uguali"
    incerto = False
    for f, p, s in scheda:
        for g, q, z in avviso:
            if (f, p) == (g, q) and (not s or not z):
                incerto = True                           # il subalterno è scritto da una parte sola
            if f != g and p == q and s == z and s:
                incerto = True                           # cambia solo il foglio
    return "incerto" if incerto else "diversi"


def scrivi_catasto(immobili) -> str:
    """«31/288/3; 31/288/4»: come gli immobili stanno nel registro e nel file degli avvisi."""
    return "; ".join("/".join(v) for v in sorted(immobili, key=lambda v: tuple(int(x or 0) for x in v)))


def leggi_catasto(testo: str) -> set:
    out = set()
    for pezzo in (testo or "").split(";"):
        v = [x.strip() for x in pezzo.strip().split("/")]
        if len(v) == 3 and v[0] and v[1]:
            out.add((v[0], v[1], v[2]))
    return out


# ================================================================ 2. i lettori
def _indietro(box, rot, W, H):
    """Riquadro letto sull'immagine girata di rot gradi (PIL, antiorario) riportato sull'immagine dritta W×H."""
    x0, y0, x1, y1 = box
    if rot == 0:
        return box
    if rot == 90:
        return (W - y1, x0, W - y0, x1)
    if rot == 180:
        return (W - x1, H - y1, W - x0, H - y0)
    return (y0, H - x1, y1, H - x0)          # 270


def _vision(im):
    """[(testo, (x0, y0, x1, y1), fiducia, verso)] letto da Vision (macOS, in locale). verso: di quanti gradi la
    scritta è girata in senso orario rispetto all'immagine (0 dritta, 90 dall'alto in basso, 180 capovolta, 270)."""
    import objc
    with objc.autorelease_pool():        # senza, in un giro lungo la memoria di Vision cresce fino all'abort (#118)
        import Quartz
        import Vision
        from Foundation import NSURL
        f = tempfile.NamedTemporaryFile(suffix=".png", delete=False)
        f.close()
        try:
            im.save(f.name)
            src = Quartz.CGImageSourceCreateWithURL(NSURL.fileURLWithPath_(f.name), None)
            cg = Quartz.CGImageSourceCreateImageAtIndex(src, 0, None)
            req = Vision.VNRecognizeTextRequest.alloc().init()
            req.setRecognitionLevel_(Vision.VNRequestTextRecognitionLevelAccurate)
            req.setRecognitionLanguages_(["it-IT"])
            req.setUsesLanguageCorrection_(False)
            Vision.VNImageRequestHandler.alloc().initWithCGImage_options_(cg, None).performRequests_error_([req], None)
        finally:
            os.unlink(f.name)
        W, H = im.size
        out = []
        for o in req.results() or []:
            c = o.topCandidates_(1)[0]
            b = o.boundingBox()
            x0, y1 = b.origin.x * W, (1 - b.origin.y) * H
            a, z = o.topLeft(), o.topRight()            # da dove a dove va la riga: dice il verso della scritta
            verso = int(round(np.degrees(np.arctan2(-(z.y - a.y) * H, (z.x - a.x) * W)) / 90.0)) % 4 * 90
            out.append((str(c.string()), (x0, y1 - b.size.height * H, x0 + b.size.width * W, y1), float(c.confidence()), verso))
        return out


def _tesseract_c():
    return shutil.which("tesseract") or next((p for p in ("/usr/local/bin/tesseract", "/opt/homebrew/bin/tesseract") if os.path.exists(p)), None)


TEMPO_TESSERACT = 90       # secondi per una lettura: una pianta ne chiede pochi, una mappa fitta non finisce mai


def _tesseract(im):
    """[(testo della riga, riquadro, fiducia 0-1)] letto da Tesseract; [] se non è installato; None se non è
    arrivato in fondo entro TEMPO_TESSERACT (la pagina non è stata letta: chi chiama non può contarla come pulita)."""
    prog = _tesseract_c()
    if not prog:
        return []
    f = tempfile.NamedTemporaryFile(suffix=".png", delete=False)
    f.close()
    try:
        im.save(f.name)
        r = subprocess.run([prog, f.name, "stdout", "--psm", "11", "-l", "ita", "tsv"], capture_output=True, text=True, timeout=TEMPO_TESSERACT)
    except subprocess.TimeoutExpired:
        return None
    except (OSError, subprocess.SubprocessError):
        return []
    finally:
        os.unlink(f.name)
    righe = {}
    for riga in r.stdout.splitlines()[1:]:
        c = riga.split("\t")
        if len(c) < 12 or c[0] != "5" or not c[11].strip():
            continue
        try:
            conf, x, y, w, h = float(c[10]), int(c[6]), int(c[7]), int(c[8]), int(c[9])
        except ValueError:
            continue
        if conf < 55:
            continue
        righe.setdefault((c[2], c[3], c[4]), []).append((c[11], x, y, x + w, y + h, conf))
    out = []
    for parole in righe.values():
        out.append((" ".join(p[0] for p in parole), (min(p[1] for p in parole), min(p[2] for p in parole),
                                                     max(p[3] for p in parole), max(p[4] for p in parole)),
                    min(p[5] for p in parole) / 100))
    return out


def leggi(im, tesseract: bool = True, vision: bool = True, fuori_tempo: list | None = None):
    """Tutte le scritte dell'immagine: [(testo, fiducia, lettore, riquadro sull'immagine data, verso della scritta)].
    Vision e Tesseract nelle quattro rotazioni, sull'immagine portata a 2200-3200 px. Vision legge da sola le scritte
    di fianco, ma tra dritto e capovolto sceglie un verso solo per tutta la pagina: una scritta capovolta in mezzo a
    scritte dritte la legge male in ogni rotazione. Tesseract invece la legge quando la pagina è girata dalla sua parte.
    Si può chiedere un lettore solo. Se Tesseract non arriva in fondo, la rotazione finisce in fuori_tempo e ci si ferma."""
    g = im.convert("RGB")
    W, H = g.size
    k = 1.0
    if max(W, H) < 2200:
        k = min(3.0, 2200 / max(W, H))
    elif max(W, H) > 3200:
        k = 3200 / max(W, H)
    if k != 1.0:
        g = g.resize((max(1, round(W * k)), max(1, round(H * k))), Image.LANCZOS)
    w, h = g.size
    out = []
    for rot in (0, 90, 180, 270):
        r = g.rotate(rot, expand=True) if rot else g
        for t, b, f, verso in (_vision(r) if vision else []):
            x0, y0, x1, y1 = _indietro(b, rot, w, h)
            out.append((t, f, "vision", (x0 / k, y0 / k, x1 / k, y1 / k), (verso + rot) % 360))
        if tesseract:
            lette = _tesseract(r.convert("L"))
            if lette is None:
                if fuori_tempo is not None:
                    fuori_tempo.append(rot)
                tesseract = False                           # le altre rotazioni farebbero la stessa fine
                continue
            for t, b, f in lette:
                x0, y0, x1, y1 = _indietro(b, rot, w, h)
                out.append((t, f, "tesseract", (x0 / k, y0 / k, x1 / k, y1 / k), rot))
    return out


# ================================================================ 3. il disegno: coperture, ritaglio, firme e timbri
def _cv():
    import cv2
    return cv2


def coperture(pulita: Image.Image, originale: Image.Image | None = None) -> np.ndarray:
    """Maschera (vero = coperto di nero dalla prima pulizia), grande come la pagina pulita.
    Con l'originale: è coperto ciò che nella pulita è nero e nell'originale no (più l'interno: le lettere sotto il nero).
    Senza: i blocchi neri pieni e squadrati (i muri spessi di un disegno non lo sono)."""
    cv2 = _cv()
    p = np.asarray(pulita.convert("L"))
    if originale is not None:
        o = np.asarray(originale.convert("L").resize(pulita.size, Image.BILINEAR))
        m = ((p < 48) & (o > 96)).astype(np.uint8)
        m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
        m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
        pieno = np.zeros_like(m)
        contorni, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        for c in contorni:
            if cv2.contourArea(c) >= 60:
                cv2.drawContours(pieno, [c], -1, 1, thickness=cv2.FILLED)
        return cv2.dilate(pieno, np.ones((5, 5), np.uint8)).astype(bool)
    m = cv2.morphologyEx((p < 32).astype(np.uint8), cv2.MORPH_OPEN, np.ones((11, 11), np.uint8))
    n, _, st, _ = cv2.connectedComponentsWithStats(m, 8)
    etichette = cv2.connectedComponents(m, connectivity=8)[1]
    out = np.zeros_like(m)
    for i in range(1, n):
        x, y, w, h, a = st[i]
        if a >= 300 and a >= 0.72 * w * h and min(w, h) >= 14:
            out[etichette == i] = 1
    return cv2.dilate(out, np.ones((5, 5), np.uint8)).astype(bool)


def _inchiostro(g: np.ndarray) -> np.ndarray:
    """Il tratto scuro su fondo chiaro (uint8 0/1), anche nelle scansioni grigie."""
    cv2 = _cv()
    soglia, _ = cv2.threshold(g, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    return (g < min(185, max(110, soglia))).astype(np.uint8)


def _lavoro(im: Image.Image, lato: int = 1500):
    """La pagina in grigio a una misura comoda per i conti, e quanto è stata rimpicciolita."""
    g = im.convert("L")
    k = min(1.0, lato / max(g.size))
    if k < 1.0:
        g = g.resize((max(1, round(g.size[0] * k)), max(1, round(g.size[1] * k))), Image.LANCZOS)
    return np.asarray(g), k


def _tratto(im: Image.Image, lato: int = 1500):
    """Il tratto della pagina (0/1) alla misura di lavoro, e quanto è stata rimpicciolita. Si decide a piena misura che
    cosa è tratto e poi si rimpicciolisce tenendo anche le righe di un pixel: le cornici sottili dei moduli non spariscono."""
    cv2 = _cv()
    g = np.asarray(im.convert("L"))
    pieno = _inchiostro(g)
    k = min(1.0, lato / max(g.shape))
    if k < 1.0:
        W, H = max(1, round(g.shape[1] * k)), max(1, round(g.shape[0] * k))
        pieno = (cv2.resize(pieno.astype(np.float32), (W, H), interpolation=cv2.INTER_AREA) > 0.12).astype(np.uint8)
    return pieno, k


def _righe_lunghe(ink: np.ndarray) -> list[tuple]:
    """Le righe dritte lunghe più di metà pagina (0,58): [(x0, y0, x1, y1)], anche storte fino a 6 gradi (le
    scansioni). Sono cornici, riquadri e strisce del modulo, oppure i muri più lunghi di un disegno a tutta pagina."""
    cv2 = _cv()
    H, W = ink.shape
    u = (W + H) / 200.0
    trovate = cv2.HoughLinesP(ink * 255, 1, np.pi / 360, threshold=int(0.15 * min(W, H)), minLineLength=int(0.35 * min(W, H)),
                              maxLineGap=int(1.5 * u))
    out = []
    for x0, y0, x1, y1 in (trovate.reshape(-1, 4) if trovate is not None else []):
        x0, y0, x1, y1 = int(x0), int(y0), int(x1), int(y1)
        dx, dy = abs(x1 - x0), abs(y1 - y0)
        if dx >= 0.58 * W and dy <= 0.105 * dx:
            out.append((min(x0, x1), y0 if x0 <= x1 else y1, max(x0, x1), y1 if x0 <= x1 else y0))
        elif dy >= 0.58 * H and dx <= 0.105 * dy:
            out.append((x0 if y0 <= y1 else x1, min(y0, y1), x1 if y0 <= y1 else x0, max(y0, y1)))
    return out


def _muro(righe, misura, attorno=None, spesso: int = 5) -> np.ndarray:
    """Le righe lunghe disegnate (0/1). Con attorno = (x0, y0, x1, y1) solo quelle che sporgono dal riquadro da tutte e
    due le parti: una cornice è più lunga del disegno che contiene, un muro del disegno no."""
    cv2 = _cv()
    H, W = misura
    u = (W + H) / 200.0
    out = np.zeros((H, W), np.uint8)
    for x0, y0, x1, y1 in righe:
        if attorno is not None:
            orizzontale = abs(x1 - x0) >= abs(y1 - y0)
            if orizzontale and not (x0 <= attorno[0] - u and x1 >= attorno[2] + u):
                continue
            if not orizzontale and not (y0 <= attorno[1] - u and y1 >= attorno[3] + u):
                continue
        cv2.line(out, (x0, y0), (x1, y1), 1, thickness=spesso)
    return out


def _pezzo_di_cornice(pezzo: np.ndarray, W: int, H: int) -> bool:
    """Un pezzo di cornice che le righe lunghe non hanno preso (tratteggiata, interrotta da una copertura): lungo almeno
    quattro decimi della pagina e fatto solo di tratti lungo i bordi del proprio riquadro (una I, una L, una C, un
    rettangolo vuoto). Una stanza sola e vuota è fatta uguale, ma è piccola."""
    h, w = pezzo.shape
    if max(w / W, h / H) < 0.4:
        return False
    bx, by = max(3, int(0.035 * w)), max(3, int(0.035 * h))
    dentro = pezzo[by:h - by, bx:w - bx]
    return float(dentro.sum()) <= 0.08 * float(pezzo.sum())


def _passa(muro: np.ndarray, a, b) -> bool:
    """Dal riquadro a al riquadro b si va senza scavalcare una riga lunga? (si guarda il segmento tra i punti più vicini)"""
    ax = min(max(b[0], a[0]), a[2]) if b[0] > a[2] or b[2] < a[0] else (max(a[0], b[0]) + min(a[2], b[2])) / 2
    ay = min(max(b[1], a[1]), a[3]) if b[1] > a[3] or b[3] < a[1] else (max(a[1], b[1]) + min(a[3], b[3])) / 2
    bx = min(max(ax, b[0]), b[2])
    by = min(max(ay, b[1]), b[3])
    n = int(max(abs(bx - ax), abs(by - ay))) + 1
    xs = np.clip(np.linspace(ax, bx, n).astype(int), 0, muro.shape[1] - 1)
    ys = np.clip(np.linspace(ay, by, n).astype(int), 0, muro.shape[0] - 1)
    return not muro[ys, xs].any()


def _cornice_attorno(righe, pezzo, u: float):
    """La cornice del disegno: le quattro righe lunghe più vicine attorno al pezzo (sopra, sotto, a sinistra, a destra),
    ognuna lunga almeno quanto metà del lato che chiude. (x0, y0, x1, y1), oppure None se un lato manca: su una scheda
    del catasto è il riquadro grande sotto l'intestazione, e dentro ci sono solo i piani della stessa unità."""
    x0, y0, x1, y1 = pezzo
    su = giu = sx = dx = None
    for a0, b0, a1, b1 in righe:
        if abs(a1 - a0) >= abs(b1 - b0):                    # orizzontale
            y = (b0 + b1) / 2
            if min(a1, x1) - max(a0, x0) < 0.5 * (x1 - x0):
                continue
            if y <= y0 - u and (su is None or y > su):
                su = y
            elif y >= y1 + u and (giu is None or y < giu):
                giu = y
        else:
            x = (a0 + a1) / 2
            if min(b1, y1) - max(b0, y0) < 0.5 * (y1 - y0):
                continue
            if x <= x0 - u and (sx is None or x > sx):
                sx = x
            elif x >= x1 + u and (dx is None or x < dx):
                dx = x
    if None in (su, giu, sx, dx):
        return None
    return sx, su, dx, giu


def riquadro(pagina: Image.Image, coperto: np.ndarray | None = None, spia: list | None = None, cornice: bool = True):
    """Il riquadro del disegno nella pagina: (x0, y0, x1, y1) in pixel della pagina, oppure None se non si trova.

    Si tolgono le coperture nere, le macchie piene (ombre di scansione, foto) e le righe lunghe (cornici e strisce del
    modulo, muri lunghi). Dei pezzi di tratto che restano, il più carico è il disegno; ci si aggiungono gli altri pezzi
    grandi vicini (altri piani, il box) e le scritte piccole vicine («PIANO PRIMO», «H = 2,70»), ma senza scavalcare
    una riga lunga che sporge dal disegno (una cornice), e non i cerchi (timbri), né le scritte attaccate a una
    copertura o sul bordo della pagina."""
    cv2 = _cv()
    ink, k = _tratto(pagina)
    H, W = ink.shape
    u = (W + H) / 200.0                                    # l'1% della pagina
    cop = np.zeros_like(ink)
    if coperto is not None:
        cop = cv2.resize(coperto.astype(np.uint8), (W, H), interpolation=cv2.INTER_NEAREST)
        ink[cv2.dilate(cop, np.ones((7, 7), np.uint8)) > 0] = 0
    d = max(3, int(2.2 * u))                               # macchie piene più larghe di un muro: via
    pieno = cv2.morphologyEx(ink, cv2.MORPH_OPEN, np.ones((d, d), np.uint8))
    if pieno.any():
        ink[cv2.dilate(pieno, np.ones((d, d), np.uint8)) > 0] = 0
    lunghe = _righe_lunghe(ink)
    resto = cv2.morphologyEx(ink & (1 - _muro(lunghe, (H, W), spesso=max(3, int(0.5 * u)))), cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    n, etichette, st, _ = cv2.connectedComponentsWithStats(resto, 8)
    grandi, piccoli, sottili = [], np.zeros_like(resto), []
    for i in range(1, n):
        x, y, w, h, a = (int(v) for v in st[i])
        if max(w, h) >= 12 * u and min(w, h) < 2.5 * u:
            sottili.append((x, y, x + w, y + h))            # un muro o una riga: si vede dopo se tocca il disegno
        elif (w >= 5 * u and h >= 5 * u) or (max(w, h) >= 12 * u and min(w, h) >= 2.5 * u):
            pezzo = (etichette[y:y + h, x:x + w] == i).astype(np.uint8)
            if _pezzo_di_cornice(pezzo, W, H):
                continue
            cont, _ = cv2.findContours(pezzo, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            guscio = cv2.convexHull(np.vstack(cont))
            per = cv2.arcLength(guscio, True)
            tondo = 4 * np.pi * cv2.contourArea(guscio) / (per * per) if per else 0
            if tondo > 0.86 and 0.8 <= w / h <= 1.25 and max(w, h) <= 26 * u:
                continue                                    # un cerchio: timbro o rosa dei venti, non il disegno
            grandi.append(((x, y, x + w, y + h), a))
        elif a >= 5 and max(w, h) <= 12 * u:
            piccoli[etichette == i] = 1
    if not grandi:
        return None
    area = lambda b: (b[2] - b[0]) * (b[3] - b[1])
    primo, carico = max(grandi, key=lambda p: p[1])
    if spia is not None:
        spia.append({"misura": (W, H), "righe": lunghe, "grandi": grandi, "primo": primo})
    x0, y0, x1, y1 = primo
    cella = _cornice_attorno(lunghe, primo, u) if cornice else None
    vicino = lambda q, b, passi: max(q[0] - b[2], b[0] - q[2], 0) <= passi * u and max(q[1] - b[3], b[1] - q[3], 0) <= passi * u
    for _ in range(3):                                      # di solito un giro solo: vedi in fondo
        cambia = True
        while cambia:                                           # gli altri pezzi di disegno, se vicini
            cambia = False
            muro = _muro(lunghe, (H, W), (x0, y0, x1, y1))
            for b, a in grandi:
                if (b[0] >= x0 and b[1] >= y0 and b[2] <= x1 and b[3] <= y1) or (area(b) < 0.06 * area(primo) and a < 0.1 * carico):
                    continue
                accanto = max(x0 - b[2], b[0] - x1, 0) <= 9 * u and max(y0 - b[3], b[1] - y1, 0) <= 9 * u
                # un altro piano della stessa scheda può stare lontano, ma dentro la stessa cornice del disegno
                stessa = cella is not None and b[0] >= cella[0] and b[1] >= cella[1] and b[2] <= cella[2] and b[3] <= cella[3]
                if (accanto or stessa) and not muro[b[1]:b[3], b[0]:b[2]].any() and _passa(muro, (x0, y0, x1, y1), b):
                    x0, y0, x1, y1 = min(x0, b[0]), min(y0, b[1]), max(x1, b[2]), max(y1, b[3])
                    cambia = True
                    break
        # i muri lunghi tolti all'inizio e le righe sottili: rientrano se toccano il disegno e non ne sporgono (non sono cornici)
        for _ in range(2):
            for b in sottili + [(min(r[0], r[2]), min(r[1], r[3]), max(r[0], r[2]), max(r[1], r[3])) for r in lunghe]:
                tocca = b[0] <= x1 + 2.5 * u and b[2] >= x0 - 2.5 * u and b[1] <= y1 + 2.5 * u and b[3] >= y0 - 2.5 * u
                dentro = b[0] >= x0 - 4 * u and b[2] <= x1 + 4 * u and b[1] >= y0 - 4 * u and b[3] <= y1 + 4 * u
                if tocca and dentro:
                    x0, y0, x1, y1 = min(x0, b[0]), min(y0, b[1]), max(x1, b[2]), max(y1, b[3])
        muro = _muro(lunghe, (H, W), (x0, y0, x1, y1))
        dd = max(3, int(1.4 * u))                               # le scritte piccole lì vicino
        gruppi = cv2.dilate(piccoli, np.ones((dd, dd), np.uint8))
        lato = int(4 * u) | 1
        vicino_al_nero = cv2.dilate(cop, np.ones((lato, lato), np.uint8)) if cop.any() else None
        n2, _, st2, _ = cv2.connectedComponentsWithStats(gruppi, 8)
        ex0, ey0, ex1, ey1 = x0, y0, x1, y1
        for i in range(1, n2):
            x, y, w, h, _ = (int(v) for v in st2[i])
            b = (x, y, x + w, y + h)
            if max(w, h) > 45 * u or min(w, h) > 9 * u:
                continue
            if x < 1.5 * u or y < 1.5 * u or x + w > W - 1.5 * u or y + h > H - 1.5 * u:
                continue                                        # sul bordo della pagina: intestazioni e piè di pagina
            if vicino_al_nero is not None and vicino_al_nero[y:y + h, x:x + w].any():
                continue                                        # attaccata a una copertura: era la riga di un nome
            if muro[y:y + h, x:x + w].any():
                continue                                        # a cavallo di una cornice: è una scritta del modulo
            if max(x0 - b[2], b[0] - x1, 0) <= 7 * u and max(y0 - b[3], b[1] - y1, 0) <= 7 * u and _passa(muro, (x0, y0, x1, y1), b):
                ex0, ey0, ex1, ey1 = min(ex0, x), min(ey0, y), max(ex1, x + w), max(ey1, y + h)
        # un titolo porta al suo disegno: se le scritte («PIANO SOTTOTETTO») hanno allargato il riquadro e accanto al
        # titolo c'è un altro pezzo grande rimasto fuori, quel piano è della stessa pianta. Si riparte con lui dentro.
        scritte = (ex0, ey0, ex1, ey1)
        altro = None
        for b, a in grandi:
            if (b[0] >= ex0 and b[1] >= ey0 and b[2] <= ex1 and b[3] <= ey1) or (area(b) < 0.06 * area(primo) and a < 0.1 * carico):
                continue
            if vicino(scritte, b, 9) and not muro[b[1]:b[3], b[0]:b[2]].any() and _passa(muro, scritte, b):
                altro = b
                break
        if altro is None:
            break
        x0, y0, x1, y1 = min(ex0, altro[0]), min(ey0, altro[1]), max(ex1, altro[2]), max(ey1, altro[3])
        ex0, ey0, ex1, ey1 = x0, y0, x1, y1
    m = int(1.5 * u)
    x0, y0, x1, y1 = max(0, ex0 - m), max(0, ey0 - m), min(W, ex1 + m), min(H, ey1 + m)
    if x1 - x0 < 12 * u or y1 - y0 < 12 * u:
        return None
    return (int(x0 / k), int(y0 / k), min(pagina.size[0], int(np.ceil(x1 / k))), min(pagina.size[1], int(np.ceil(y1 / k))))


def non_disegno(im: Image.Image) -> str | None:
    """Motivo per cui il ritaglio non è un disegno a tratto (una foto, una mappa a colori, una pagina vuota), oppure None."""
    g, _ = _lavoro(im, 900)
    tratto = float(_tratto(im, 900)[0].mean())
    if float((g > 200).mean()) < 0.55:
        return "non è un disegno a tratto (foto o pagina scura)"
    if tratto < 0.004:
        return "ritaglio quasi vuoto"
    if tratto > 0.35:
        return "troppo nero nel ritaglio"
    return None


def stanze(im: Image.Image) -> tuple[int, float]:
    """Quante stanze chiuse ha il disegno (zone bianche chiuse dal tratto, grandi almeno il 3 per mille del ritaglio e
    non più dell'85%) e quanta parte del ritaglio occupano tutte insieme (il riquadro che le contiene). Una pianta ne ha
    almeno una; una cornice aperta con due scritte, un pezzo di modulo o una mappa di sole linee no."""
    cv2 = _cv()
    ink, _ = _tratto(im, 1200)
    ink = cv2.morphologyEx(ink, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    H, W = ink.shape
    n, et, st, _ = cv2.connectedComponentsWithStats((1 - ink).astype(np.uint8), 4)
    chiuse = []
    for i in range(1, n):
        x, y, w, h, a = (int(v) for v in st[i])
        if x == 0 or y == 0 or x + w >= W or y + h >= H:
            continue                                        # tocca il bordo: è il fuori
        if 0.003 * W * H <= a <= 0.85 * W * H:
            chiuse.append((x, y, x + w, y + h))
    if not chiuse:
        return 0, 0.0
    x0, y0 = min(b[0] for b in chiuse), min(b[1] for b in chiuse)
    x1, y1 = max(b[2] for b in chiuse), max(b[3] for b in chiuse)
    return len(chiuse), (x1 - x0) * (y1 - y0) / float(W * H)


def _sovrapposto(a, b) -> float:
    """Quanta parte del riquadro a sta dentro il riquadro b (0-1)."""
    w = min(a[2], b[2]) - max(a[0], b[0])
    h = min(a[3], b[3]) - max(a[1], b[1])
    if w <= 0 or h <= 0:
        return 0.0
    return w * h / max(1.0, (a[2] - a[0]) * (a[3] - a[1]))


def scritte(im: Image.Image, px_mm: float, coperto: np.ndarray | None = None):
    """Dove nel ritaglio c'è qualcosa di scritto, guardando il tratto e non i lettori: [(riquadro, tipo)] in pixel del
    ritaglio. tipo «riga»: almeno quattro segni grandi come lettere, in fila; «corsivo»: un segno solo, lungo e
    ondulato, staccato dal disegno (una parola a mano, una firma). I muri, le scale e i retini fanno pezzi grandi e
    non contano; i trattini di una linea tratteggiata sono troppo sottili."""
    cv2 = _cv()
    g0 = np.asarray(im.convert("L"))
    k = min(1.0, 6.0 / px_mm) if px_mm > 0 else 1.0        # si lavora a 6 px per millimetro (150 dpi)
    g = cv2.resize(g0, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) if k < 1.0 else g0
    mm = px_mm * k
    H, W = g.shape
    ink = _inchiostro(g)
    if coperto is not None and coperto.any():
        c = cv2.resize(coperto.astype(np.uint8), (W, H), interpolation=cv2.INTER_NEAREST)
        ink[cv2.dilate(c, np.ones((5, 5), np.uint8)) > 0] = 0
    n, et, st, cen = cv2.connectedComponentsWithStats(ink, 8)
    out, lettere, centri = [], np.zeros_like(ink), {}
    for i in range(1, n):
        x, y, w, h, a = (int(v) for v in st[i])
        if 1.0 * mm <= max(w, h) <= 7 * mm and min(w, h) >= 0.45 * mm and a >= 4:
            lettere[et == i] = 1
            centri[i] = (cen[i][0], cen[i][1], max(w, h))
        elif 9 * mm < max(w, h) <= 90 * mm and 1.5 * mm <= min(w, h) <= 35 * mm and a <= 0.22 * w * h:
            pezzo = (et[y:y + h, x:x + w] == i).astype(np.uint8)
            dritte = np.zeros_like(pezzo)
            ll = cv2.HoughLinesP(pezzo * 255, 1, np.pi / 180, threshold=int(3 * mm), minLineLength=int(4 * mm), maxLineGap=2)
            for a0, b0, a1, b1 in (ll.reshape(-1, 4) if ll is not None else []):
                cv2.line(dritte, (int(a0), int(b0)), (int(a1), int(b1)), 1, thickness=3)
            quota_dritta = float((pezzo & dritte).sum()) / max(1, int(pezzo.sum()))
            cont, _ = cv2.findContours(pezzo, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            guscio = cv2.convexHull(np.vstack(cont))
            per = cv2.arcLength(guscio, True)
            tondo = 4 * np.pi * cv2.contourArea(guscio) / (per * per) if per else 0
            if quota_dritta < 0.35 and tondo < 0.80:
                out.append(((x / k, y / k, (x + w) / k, (y + h) / k), "corsivo"))
    d = max(3, int(1.6 * mm))
    gruppi = cv2.dilate(lettere, np.ones((d, d), np.uint8))
    n2, et2, st2, _ = cv2.connectedComponentsWithStats(gruppi, 8)
    membri = {}
    for i, (cx, cy, alta) in centri.items():
        membri.setdefault(int(et2[int(cy), int(cx)]), []).append((cx, cy, alta))
    for j, pp in membri.items():
        if j == 0 or len(pp) < 4:
            continue
        x, y, w, h, _ = (int(v) for v in st2[j])
        if max(w, h) < 6 * mm:
            continue
        pti = np.array([(cx, cy) for cx, cy, _ in pp], dtype=np.float32)
        pti -= pti.mean(axis=0)
        traverso = float(np.sqrt(max(0.0, np.linalg.eigvalsh(np.cov(pti.T))[0])))      # quanto escono dalla riga
        if traverso <= 0.75 * float(np.median([a for *_, a in pp])) or len(pp) >= 8:
            out.append((((x + d // 2) / k, (y + d // 2) / k, (x + w - d // 2) / k, (y + h - d // 2) / k), "riga"))
    return out


def _anello(ink: np.ndarray, cx: float, cy: float, r: float, mm: float) -> float:
    """Quanta parte della circonferenza è disegnata davvero (0-1), cercando il raggio migliore lì attorno. Un cerchio
    tracciato dà quasi 1; uno che il cercatore «vede» tra scritte e muri resta a metà."""
    H, W = ink.shape
    t = max(1, int(round(0.5 * mm)))
    meglio = 0.0
    for q in (0.9, 0.95, 1.0, 1.05, 1.1):
        su = 0
        for g in range(0, 360, 3):
            x, y = int(round(cx + q * r * np.cos(np.radians(g)))), int(round(cy + q * r * np.sin(np.radians(g))))
            if 0 <= x < W and 0 <= y < H and ink[max(0, y - t):y + t + 1, max(0, x - t):x + t + 1].any():
                su += 1
        meglio = max(meglio, su / 120.0)
    return meglio


_MISURA = re.compile(r"^\W*(?:h\s*[=:.]?\s*)?\d{1,3}(?:[.,]\d{1,2})?\s*(?:m|ml|mq|cm)?\W*$")
ANELLO_VERO = 0.85         # sopra, la circonferenza è tracciata: è un cerchio vero, non uno visto tra le scritte
BUSSOLA_MM = 12.0          # raggio massimo di una rosa dei venti (i timbri tondi partono da 15 mm)
RIGA_DRITTA_MM = 8.0       # una scritta più alta di così può essere un testo in curva (un timbro): non spiega niente


def spiega(testo: str, fiducia: float, riquadro, px_mm: float, luoghi=()) -> bool:
    """La lettura dice che cosa sono le letterine che le stanno sotto: una scritta dritta, letta bene, innocua, con
    una parola da planimetria intera («soggiorno», «camera») oppure una misura sola («3,40», «H = 2,70»)."""
    if fiducia < 0.5 or min(riquadro[2] - riquadro[0], riquadro[3] - riquadro[1]) > RIGA_DRITTA_MM * px_mm:
        return False
    if not innocua(testo, luoghi):
        return False
    t = piano(testo)
    return any(len(w.strip("'")) >= 4 for w in _PAROLA.findall(t)) or bool(_MISURA.match(t))


def timbro(im: Image.Image, px_mm: float, spiegate=(), nord=()) -> bool:
    """Un cerchio da 1,5 a 4,5 cm con tante letterine nella corona: può essere un timbro.
    FALSI ALLARMI (prova del 02/01/2027). Il cercatore «vede» cerchi anche dove non ce ne sono, tra i nomi delle
    stanze e le misure di una pianta fitta, e prendeva la rosa dei venti per un timbro. Ora:
    - se la circonferenza è tracciata davvero (ANELLO_VERO) è un cerchio vero: resta un timbro, tranne la rosa dei
      venti (piccola, con «N» o «NORD» letto lì accanto: nord, i centri di quelle scritte);
    - se non è tracciata, contano solo le letterine che nessuna scritta letta spiega (spiegate: i riquadri delle
      letture che passano `spiega`). Le lettere di un timbro stanno in curva: non le spiega nessuno, e restano."""
    cv2 = _cv()
    g0 = np.asarray(im.convert("L"))
    k = min(1.0, 6.0 / px_mm) if px_mm > 0 else 1.0
    g = cv2.resize(g0, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) if k < 1.0 else g0
    mm = px_mm * k
    ink = _inchiostro(g)
    cerchi = cv2.HoughCircles(cv2.medianBlur(g, 5), cv2.HOUGH_GRADIENT, dp=1.5, minDist=12 * mm, param1=120, param2=55,
                              minRadius=int(7.5 * mm), maxRadius=int(23 * mm))
    for cx, cy, r in (cerchi[0][:8] if cerchi is not None else []):
        corona = np.zeros_like(ink)
        cv2.circle(corona, (int(cx), int(cy)), int(0.97 * r), 1, thickness=cv2.FILLED)
        cv2.circle(corona, (int(cx), int(cy)), int(0.62 * r), 0, thickness=cv2.FILLED)
        pezzi = cv2.connectedComponentsWithStats(ink & corona, 8)[2][1:]
        lettere = [(x + w / 2, y + h / 2) for x, y, w, h, a in pezzi if 0.8 * mm <= max(w, h) <= 5 * mm and a >= 4]
        spicchi = {int((np.degrees(np.arctan2(ly - cy, lx - cx)) % 360) // 30) for lx, ly in lettere}
        if len(lettere) >= 14 and len(spicchi) >= 9:        # tante letterine tutto attorno: non un cerchio tagliato dai muri
            if _anello(ink, cx, cy, r, mm) >= ANELLO_VERO:
                if r <= BUSSOLA_MM * mm and any((nx * k - cx) ** 2 + (ny * k - cy) ** 2 <= (2.2 * r) ** 2 for nx, ny in nord):
                    continue                                # la rosa dei venti
                return True
            m = 0.5 * mm
            resto = [(lx, ly) for lx, ly in lettere
                     if not any(b[0] * k - m <= lx <= b[2] * k + m and b[1] * k - m <= ly <= b[3] * k + m for b in spiegate)]
            spicchi = {int((np.degrees(np.arctan2(ly - cy, lx - cx)) % 360) // 30) for lx, ly in resto}
            if len(resto) >= 14 and len(spicchi) >= 9:
                return True
    return False


def rileggi(pezzo: Image.Image):
    """Un pezzetto del ritaglio riletto ingrandito (solo Vision): per le scritte minuscole che alla prima non escono."""
    k = max(1.0, min(4.0, 700 / max(1, max(pezzo.size))))
    if k > 1.0:
        pezzo = pezzo.resize((round(pezzo.size[0] * k), round(pezzo.size[1] * k)), Image.LANCZOS)
    return leggi(pezzo, tesseract=False)


def _strade(righe) -> dict:
    """{posizione in righe: parola di luogo} per le letture che sono il nome di una strada scritto a lettere larghe
    attorno alla pianta: il lettore legge «VIA» e il nome come due scritte separate. Vale solo se le due stanno sulla
    stessa riga, nello stesso verso, a non più di dodici altezze di lettera, e il nome è al massimo di tre parole,
    senza «prop.», «ditta», «eredi»… e senza niente dopo il numero civico (_nomi_di_via)."""
    vie = []
    for t, f, lettore, b, verso in righe:
        m = _LUOGO.fullmatch(re.sub(r"[\s.]+", "", piano(t)))
        if lettore == "vision" and m and "di" not in m.group(0):
            vie.append((b, verso, m.group(1)))
    fuori = {}
    for k, (t, f, lettore, b, verso) in enumerate(righe):
        if lettore != "vision" or len(re.findall(r"[a-z']+", piano(t))) > 3:
            continue
        for v, verso_v, luogo in vie:
            intero = luogo + " " + piano(t)
            nome = {dove for dove, w in next(_nomi_di_via(intero))[1]}
            if any(m.start() not in nome for m in _PAROLA.finditer(intero, len(luogo))):
                continue                                    # dopo «prop.» o dopo il civico: non è più il nome della via
            if verso_v != verso or v == b:
                continue
            asse = 0 if verso in (0, 180) else 1            # 0: la scritta corre in orizzontale
            alt = min(v[3 - asse] - v[1 - asse], b[3 - asse] - b[1 - asse])
            sopra = min(v[3 - asse], b[3 - asse]) - max(v[1 - asse], b[1 - asse])
            vuoto = max(v[asse], b[asse]) - min(v[2 + asse], b[2 + asse])
            if alt > 0 and sopra >= 0.5 * alt and vuoto <= 12 * alt:
                fuori[k] = luogo
                break
    return fuori


def nomi_di_strada(righe) -> set[int]:
    """Le letture (posizione in righe) che sono il nome di una strada scritto accanto a «VIA» (vedi _strade)."""
    return set(_strade(righe))


def via_da_guardare(righe, luoghi=()) -> bool:
    """Dopo «vico», «salita» o «rione» c'è un nome che non è quello della via della casa scritto nell'avviso: la
    scritta passa il controllo, ma la pianta va «da guardare» (Daniele, 02/01/2027). Vale anche quando la parola di
    luogo e il nome sono due scritte separate."""
    if any(_non_dell_avviso(t, luoghi) for t, *_ in righe):
        return True
    return any(luogo in _LUOGO_DA_AVVISO and _non_dell_avviso(luogo + " " + righe[k][0], luoghi) for k, luogo in _strade(righe).items())


def controlla(im: Image.Image, px_mm: float, righe, coperto: np.ndarray | None = None, luoghi=()) -> str | None:
    """IL SECONDO CONTROLLO sul ritaglio. righe: quello che hanno letto i lettori (leggi). Motivo dello scarto o None.

    1. Un segnale forte in una lettura qualsiasi (ogni lettore, ogni rotazione): codice fiscale, richiedente, tecnico,
       firma, marchio, telefono, titolo o «proprietà» con un nome.
    2. Un cerchio con le letterine tutto attorno (timbro).
    3. Ogni scritta che si vede nel tratto (scritte) deve essere spiegata: tra le letture che le cadono sopra, quelle
       innocue devono essere almeno quante quelle con una parola ignota. Se nessuna è innocua può essere un nome; se
       non ce n'è nessuna, i lettori non la leggono. Le lettere che un lettore «vede» nei muri non contano. Il nome
       di una strada scritto accanto a «VIA» (nomi_di_strada) è innocuo."""
    for t, f, lettore, b, verso in righe:
        m = segnale(t, luoghi)
        if m:
            return m
    di_vision = [r for r in righe if r[2] == "vision"]
    if timbro(im, px_mm, [b for t, f, lettore, b, verso in di_vision if spiega(t, f, b, px_mm, luoghi)],
              [((b[0] + b[2]) / 2, (b[1] + b[3]) / 2) for t, f, lettore, b, verso in di_vision
               if f >= 0.5 and piano(t).strip(" .:-") in ("n", "nord")]):
        return "cerchio con scritte: può essere un timbro"
    strade = nomi_di_strada(righe)
    for box, tipo in scritte(im, px_mm, coperto):
        sopra = [k for k, (t, f, lettore, b, verso) in enumerate(righe)
                 if lettore == "vision" and (_sovrapposto(box, b) >= 0.4 or _sovrapposto(b, box) >= 0.6)]
        letture = [(righe[k][0], righe[k][1]) for k in sopra]
        # le letture dello stesso punto (una dentro l'altra) si giudicano insieme: a maggioranza, perché la rotazione
        # sbagliata legge parole a caso. Ma due scritte affiancate («proprietà» e, staccato, un nome) sono due punti:
        # ognuno deve passare per conto suo.
        capo = {k: k for k in sopra}

        def radice(k):
            while capo[k] != k:
                k = capo[k]
            return k
        for i, k in enumerate(sopra):
            for j in sopra[:i]:
                if max(_sovrapposto(righe[k][3], righe[j][3]), _sovrapposto(righe[j][3], righe[k][3])) >= 0.5:
                    capo[radice(k)] = radice(j)
        punti = {}
        for k in sopra:
            voto = punti.setdefault(radice(k), [0, 0])
            if k in strade or innocua(righe[k][0], luoghi):
                voto[0] += 1
            elif righe[k][1] >= 0.5 and parole_ignote(righe[k][0], luoghi):
                voto[1] += 1
        if any(buone for buone, dubbie in punti.values()) and all(buone >= dubbie for buone, dubbie in punti.values()):
            continue
        if not letture:                                     # nessuno l'ha letta: si rilegge da vicino, ingrandita
            mx, my = max(20, int(0.6 * (box[2] - box[0]))), max(20, int(0.6 * (box[3] - box[1])))
            pezzo = im.crop((max(0, int(box[0]) - mx), max(0, int(box[1]) - my), min(im.size[0], int(box[2]) + mx), min(im.size[1], int(box[3]) + my)))
            vicine = [(t, f) for t, f, lettore, b, verso in rileggi(pezzo) if len(re.sub(r"\W", "", t)) >= 2]
            for t, f in vicine:
                m = segnale(t, luoghi)
                if m:
                    return m
            if vicine and all(innocua(t, luoghi) or not (f >= 0.5 and parole_ignote(t, luoghi)) for t, f in vicine) and any(innocua(t, luoghi) for t, f in vicine):
                continue
            letture = vicine
        if letture:
            return "scritta che non è una parola da planimetria (può essere un nome)"
        return "scritta a mano o firma che i lettori non leggono" if tipo == "corsivo" else "scritta che i lettori non leggono"
    return None


# ================================================================ 4. dall'asta alla candidata
def _pagine_originale(percorso: Path, dpi: int = DPI_ORIGINALE):
    """[(immagine RGB, pixel per millimetro)] delle pagine dell'originale (PDF o immagine; un foglio immagine si prende A4)."""
    if percorso.suffix.lower() == ".pdf":
        import pypdfium2 as pdfium
        d = pdfium.PdfDocument(str(percorso))
        try:
            for i in range(min(len(d), 40)):
                w_pt, h_pt = d[i].get_size()
                s = min(dpi / 72, 4200 / max(w_pt, h_pt))
                yield d[i].render(scale=s).to_pil().convert("RGB"), s * 72 / 25.4
        finally:
            d.close()
    else:
        im = Image.open(percorso)
        im.load()
        im = im.convert("RGB")
        yield im, min(im.size) / 210.0


class Originale:
    """L'originale interno di un allegato, letto una pagina alla volta: prima tutte le pagine in piccolo (per trovare
    quella giusta), poi in grande solo quella. Così anche una perizia di cento pagine non riempie la memoria."""
    MAX = 300

    def __init__(self, percorso: Path):
        self.percorso = Path(percorso)
        self._piccole = None
        self._grandi = {}

    def piccole(self) -> list:
        if self._piccole is None:
            self._piccole = []
            if self.percorso.suffix.lower() == ".pdf":
                import pypdfium2 as pdfium
                d = pdfium.PdfDocument(str(self.percorso))
                try:
                    for i in range(min(len(d), self.MAX)):
                        w_pt, h_pt = d[i].get_size()
                        self._piccole.append((i, d[i].render(scale=560 / max(w_pt, h_pt, 1), grayscale=True).to_pil().convert("L")))
                finally:
                    d.close()
            else:
                im = Image.open(self.percorso).convert("L")
                im.thumbnail((560, 560))
                self._piccole.append((0, im))
        return self._piccole

    def grande(self, i: int, dpi: int = DPI_ORIGINALE):
        if i not in self._grandi:
            self._grandi.clear()                       # una pagina grande alla volta
            if self.percorso.suffix.lower() == ".pdf":
                import pypdfium2 as pdfium
                d = pdfium.PdfDocument(str(self.percorso))
                try:
                    w_pt, h_pt = d[i].get_size()
                    k = min(dpi / 72, 4200 / max(w_pt, h_pt))
                    self._grandi[i] = (d[i].render(scale=k).to_pil().convert("RGB"), k * 72 / 25.4)
                finally:
                    d.close()
            else:
                self._grandi[i] = next(_pagine_originale(self.percorso, dpi))
        return self._grandi[i]


def _somiglia(pulita: Image.Image, originale: Image.Image) -> float:
    """Quanto la pagina pulita è la stessa pagina dell'originale (1 = identica), senza guardare le zone coperte: il
    tratto dell'una deve cadere sul tratto dell'altra, e viceversa."""
    cv2 = _cv()
    pw, ph = pulita.size
    ow, oh = originale.size
    if abs(pw / ph - ow / oh) > 0.015 * (pw / ph):
        return 0.0
    misura = (500, round(500 * ph / pw))
    p = np.asarray(pulita.convert("L").resize(misura, Image.LANCZOS))
    o = np.asarray(originale.convert("L").resize(misura, Image.LANCZOS))
    vale = cv2.erode((p > 60).astype(np.uint8), np.ones((7, 7), np.uint8)).astype(bool)
    tp, to = (p < 190) & vale, (o < 190) & vale
    if tp.sum() < 50 or to.sum() < 50:
        return 0.0
    largo = np.ones((5, 5), np.uint8)
    a = float((tp & (cv2.dilate(to.astype(np.uint8), largo) > 0)).sum()) / float(tp.sum())
    b = float((to & (cv2.dilate(tp.astype(np.uint8), largo) > 0)).sum()) / float(to.sum())
    return min(a, b)


def in_grande(pulita: Image.Image, originali) -> tuple[Image.Image, np.ndarray, float, str]:
    """La pagina pulita rifatta dall'originale più grande, con le stesse coperture: (immagine, maschera coperta, px per mm,
    origine). Se l'originale non c'è, non è la stessa pagina o una copertura non torna, resta la pagina pulita com'è."""
    cv2 = _cv()
    meglio, quanto = None, 0.0
    if isinstance(originali, Originale):
        scelta, vicina = None, 0.0
        for i, piccola in originali.piccole():
            s = _somiglia(pulita, piccola)
            if s > vicina:
                scelta, vicina = i, s
        if scelta is not None and vicina >= 0.6:       # in piccolo la misura è più larga: decide quella in grande
            meglio = originali.grande(scelta)
            quanto = _somiglia(pulita, meglio[0])
    else:
        for im, px_mm in originali:
            s = _somiglia(pulita, im)
            if s > quanto:
                meglio, quanto = (im, px_mm), s
    if meglio is not None and quanto >= 0.85 and meglio[0].size[0] > pulita.size[0] * 1.15:
        im, px_mm = meglio
        cop = coperture(pulita, im)
        grande = cv2.resize(cop.astype(np.uint8), im.size, interpolation=cv2.INTER_NEAREST)
        grande = cv2.dilate(grande, np.ones((9, 9), np.uint8)).astype(bool)
        a = np.asarray(im).copy()
        a[grande] = 0
        fatta = Image.fromarray(a)
        # verifica: dove la pulita è nera piena, anche la pagina rifatta deve esserlo
        nero = np.asarray(pulita.convert("L")) < 30
        nero = cv2.erode(nero.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
        rifatta = np.asarray(fatta.convert("L").resize(pulita.size, Image.BILINEAR))
        if not nero.any() or float((rifatta[nero] > 110).mean()) < 0.002:
            return fatta, grande, px_mm, "originale"
    return pulita.convert("RGB"), coperture(pulita), pulita.size[0] / 210.0 if pulita.size[0] <= pulita.size[1] else pulita.size[0] / 297.0, "pagina pulita"


def rifila(box, coperto: np.ndarray):
    """Stringe il ritaglio se lungo un bordo c'è una fetta di copertura nera (il resto di un'intestazione coperta):
    al massimo un decimo del lato per bordo, e solo le strisce coperte per più di un quarto."""
    x0, y0, x1, y1 = (int(v) for v in box)
    w, h = x1 - x0, y1 - y0
    if w < 100 or h < 100:
        return x0, y0, x1, y1
    px, py = max(2, w // 200), max(2, h // 200)
    for _ in range(20):
        if coperto[y0:y0 + py, x0:x1].mean() <= 0.25:
            break
        y0 += py
    for _ in range(20):
        if coperto[y1 - py:y1, x0:x1].mean() <= 0.25:
            break
        y1 -= py
    for _ in range(20):
        if coperto[y0:y1, x0:x0 + px].mean() <= 0.25:
            break
        x0 += px
    for _ in range(20):
        if coperto[y0:y1, x1 - px:x1].mean() <= 0.25:
            break
        x1 -= px
    return x0, y0, x1, y1


def senza_fasce_coperte(box, pagina: Image.Image, coperto: np.ndarray, banda: float = 0.08, perso: float = 0.03):
    """Se una copertura nera sta vicino a un bordo del ritaglio (tutta entro l'8% del lato), quella fascia è il resto
    del modulo: un'intestazione o un piè di pagina con un nome coperto. Il ritaglio si stringe fino a lasciarla
    fuori, ma solo se il taglio non porta via il disegno: dei pezzi grandi di tratto (i muri) può restare fuori, con
    quelli che il taglio attraversa, al massimo il 3%. Le scritte e le righe tutte dentro la fascia sono del modulo."""
    cv2 = _cv()
    x0, y0, x1, y1 = (int(v) for v in box)
    cop = coperto[y0:y1, x0:x1]
    h, w = cop.shape
    if h < 100 or w < 100 or not cop.any():
        return x0, y0, x1, y1
    ink = (_inchiostro(np.asarray(pagina.crop((x0, y0, x1, y1)).convert("L"))).astype(bool) & ~cop).astype(np.uint8)
    n, _, st, _ = cv2.connectedComponentsWithStats(cop.astype(np.uint8), 8)
    tagli = {"su": 0, "giu": 0, "sx": 0, "dx": 0}
    for cx, cy, cw, ch, a in st[1:]:
        if a < 0.0004 * w * h:
            continue
        lato, quanto = min((("su", (cy + ch) / h), ("giu", (h - cy) / h), ("sx", (cx + cw) / w), ("dx", (w - cx) / w)), key=lambda v: v[1])
        if quanto <= banda:
            lungo = h if lato in ("su", "giu") else w
            tagli[lato] = max(tagli[lato], int(quanto * lungo) + max(4, int(0.004 * lungo)))
    if not any(tagli.values()):
        return x0, y0, x1, y1
    m, et, si, _ = cv2.connectedComponentsWithStats(ink, 8)
    grandi = np.zeros(m, bool)
    grandi[1:] = np.maximum(si[1:, cv2.CC_STAT_WIDTH], si[1:, cv2.CC_STAT_HEIGHT]) >= 0.15 * min(w, h)
    aree = si[:, cv2.CC_STAT_AREA]
    fette = {"su": et[:tagli["su"]], "giu": et[h - tagli["giu"]:] if tagli["giu"] else et[:0],
             "sx": et[:, :tagli["sx"]], "dx": et[:, w - tagli["dx"]:] if tagli["dx"] else et[:, :0]}
    for lato, fetta in fette.items():
        if not tagli[lato]:
            continue
        dentro = np.bincount(fetta.ravel(), minlength=m)
        a_cavallo = grandi & (dentro > 0) & (dentro < aree)          # i muri che il taglio attraversa
        if a_cavallo.any() and int(dentro[a_cavallo].sum()) > perso * int(aree[grandi].sum()):
            tagli[lato] = 0
    return x0 + tagli["sx"], y0 + tagli["su"], x1 - tagli["dx"], y1 - tagli["giu"]


def monca(box, pagina: Image.Image, coperto: np.ndarray, px_mm: float) -> bool:
    """La pianta finisce sotto una copertura nera: manca un pezzo di disegno (la prima pulizia ha coperto una firma
    e con lei mezza stanza). Si contano i tratti dritti lunghi almeno 6 mm che arrivano «di punta» contro una
    copertura grande, cioè perpendicolari al suo bordo: due muri che spariscono sotto il nero sono una stanza tagliata.
    Una riga che corre lungo la copertura (una cornice, il bordo del modulo) non conta, e nemmeno le coperture piccole
    (la barretta su un nome)."""
    cv2 = _cv()
    x0, y0, x1, y1 = (int(v) for v in box)
    if px_mm <= 0 or x1 - x0 < 100 or y1 - y0 < 100:
        return False
    m = max(3, int(2.0 * px_mm))                           # si guarda anche poco oltre il bordo del ritaglio
    X0, Y0, X1, Y1 = max(0, x0 - m), max(0, y0 - m), min(pagina.size[0], x1 + m), min(pagina.size[1], y1 + m)
    cop = coperto[Y0:Y1, X0:X1].astype(np.uint8)
    if not cop.any():
        return False
    n, et, st, _ = cv2.connectedComponentsWithStats(coperto.astype(np.uint8), 8)     # misurate sulla pagina intera
    grandi = [i for i in range(1, n) if max(st[i, cv2.CC_STAT_WIDTH], st[i, cv2.CC_STAT_HEIGHT]) >= 12 * px_mm
              and min(st[i, cv2.CC_STAT_WIDTH], st[i, cv2.CC_STAT_HEIGHT]) >= 6 * px_mm]         # almeno 12 mm per 6
    grande = np.isin(et[Y0:Y1, X0:X1], grandi).astype(np.uint8) if grandi else np.zeros_like(cop)
    if not grande.any():
        return False
    ink = (_inchiostro(np.asarray(pagina.crop((X0, Y0, X1, Y1)).convert("L"))).astype(bool) & ~cop.astype(bool)).astype(np.uint8)
    ink[:y0 - Y0, :] = 0                                    # conta solo il tratto dentro il ritaglio
    ink[y1 - Y0:, :] = 0
    ink[:, :x0 - X0] = 0
    ink[:, x1 - X0:] = 0
    lungo = max(5, int(6 * px_mm))
    d = max(3, int(1.2 * px_mm)) * 2 + 1
    punte = 0
    for nucleo_tratto, nucleo_cop in ((np.ones((lungo, 1), np.uint8), np.ones((d, 1), np.uint8)),      # muri in verticale
                                      (np.ones((1, lungo), np.uint8), np.ones((1, d), np.uint8))):     # muri in orizzontale
        tratti = cv2.morphologyEx(ink, cv2.MORPH_OPEN, nucleo_tratto)
        contro = tratti & cv2.dilate(grande, nucleo_cop)    # il tratto prosegue dritto dentro la copertura
        if contro.any():
            punte += cv2.connectedComponents(cv2.dilate(contro, np.ones((3, 3), np.uint8)), 8)[0] - 1
    return punte >= 2


# ---------------------------------------------------------------- la pianta tagliata (Daniele, 02/01/2027)
_PEZZO_DI_TESTATA = re.compile(r"immobile situat|dichiarazione presentata|allegata alla dichiarazione|planimetria dell'? ?immobile|"
                               r"nuovo catasto edilizio|ministero delle finanze|modulario|direzione generale|ufficio tecnico erariale|"
                               r"agenzia del(?:le)? (?:territorio|entrate)|ufficio provinciale|dichiarazione protocollo|"
                               r"identificativi catastali|planimetria di u\.? ?i\.? ?u|ultima planimetria in atti|compilata da|"
                               r"iscritto all'? ?albo")
_NORD = re.compile(r"^\W*(?:n|nord)\W*$")
TAGLIO_DENTRO_MM = 3.0     # una linea tagliata prosegue almeno così dentro il ritaglio…
TAGLIO_FUORI_MM = 1.5      # …e almeno così fuori
TAGLIO_LARGO_MM = 8.0      # più largo di così lungo il bordo non è una linea che esce: è una riga che corre sul bordo
TAGLIO_ANGOLO_MM = 10.0    # negli angoli passa la cornice del modulo: lì non si conta (Messina 4658301: a 7 mm)
TAGLIO_BUSSOLA_MM = 25.0   # entro questa distanza da «N» o «NORD» è la freccia del nord: non conta (Latina 4639367: 23 mm)


def _rose_dei_venti(pagina: Image.Image, px_mm: float) -> list[tuple]:
    """I cerchi piccoli tracciati davvero nella pagina (la rosa dei venti): [(x, y, raggio)] in pixel della pagina."""
    cv2 = _cv()
    g0 = np.asarray(pagina.convert("L"))
    k = min(1.0, 6.0 / px_mm) if px_mm > 0 else 1.0
    g = cv2.resize(g0, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) if k < 1.0 else g0
    mm = px_mm * k
    ink = _inchiostro(g)
    cerchi = cv2.HoughCircles(cv2.medianBlur(g, 5), cv2.HOUGH_GRADIENT, dp=1.5, minDist=6 * mm, param1=120, param2=45,
                              minRadius=max(3, int(3 * mm)), maxRadius=int((BUSSOLA_MM + 2) * mm))
    return [(cx / k, cy / k, r / k) for cx, cy, r in (cerchi[0][:30] if cerchi is not None else [])
            if _anello(ink, cx, cy, r, mm) >= ANELLO_VERO]


def tagliata(box, pagina: Image.Image, coperto: np.ndarray | None, px_mm: float, righe=(), intera=(), spia: list | None = None) -> str | None:
    """La pianta è tagliata (Daniele, 02/01/2027): una linea del disegno o una scritta è tagliata dal bordo del
    ritaglio, o nel ritaglio resta un pezzo della testata del modulo. Rende il perché, oppure None. Chi esce di qui
    con un perché non è «pronta»: è «da guardare». Una bussola tagliata non conta.
    righe: le letture del ritaglio; intera: quelle della pagina (riquadri in pixel della pagina).
    - Testata: nel ritaglio si legge una frase del modulo («…dell'immobile situato nel Comune di…», «Agenzia del
      Territorio», «Dichiarazione protocollo»…). La riga sul margine con foglio, particella e subalterno non è testata.
    - Scritta: una scritta letta sulla pagina sta a cavallo del bordo, e lì il tratto passa davvero da dentro a fuori.
    - Linea: un tratto attraversa il bordo e prosegue dritto almeno 3 mm dentro e 1,5 mm fuori. Non contano le righe
      che corrono lungo il bordo, gli angoli (lì passa la cornice del modulo), le coperture nere, e la bussola: un
      cerchio piccolo tracciato davvero (la rosa dei venti) o un tratto vicino a «N» o «NORD». Una scala staccata
      dalla casa e tagliata dal bordo conta (Roma 4672005): è disegno.
    - Se il bordo del ritaglio è il bordo della pagina, fuori non c'è niente da guardare: conta il tratto che arriva
      al bordo e prosegue dentro.
    spia: se è una lista, ci finiscono i punti trovati, (che cosa, x, y) in pixel della pagina: per tarare la regola."""
    cv2 = _cv()
    spia = spia if spia is not None else []
    x0, y0, x1, y1 = (int(v) for v in box)
    W, H = pagina.size
    if px_mm <= 0 or x1 - x0 < 100 or y1 - y0 < 100:
        return None
    dentro_box = lambda b: x0 <= (b[0] + b[2]) / 2 <= x1 and y0 <= (b[1] + b[3]) / 2 <= y1
    for t, f, lettore, *_ in righe:
        if lettore == "vision" and f >= 0.5 and _PEZZO_DI_TESTATA.search(piano(t)):
            return "nel ritaglio resta un pezzo della testata del modulo"
    lette = [(piano(r[0]), r[3]) for r in intera if len(r) >= 4 and r[2] == "vision" and r[1] >= 0.5]
    if any(_PEZZO_DI_TESTATA.search(t) and dentro_box(b) for t, b in lette):
        return "nel ritaglio resta un pezzo della testata del modulo"
    ink = _inchiostro(np.asarray(pagina.convert("L"))).astype(bool)
    if coperto is not None:
        ink = ink & ~cv2.dilate(coperto.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
    din, dout = max(4, int(TAGLIO_DENTRO_MM * px_mm)), max(3, int(TAGLIO_FUORI_MM * px_mm))
    largo, angolo, vicino = int(TAGLIO_LARGO_MM * px_mm), int(TAGLIO_ANGOLO_MM * px_mm), TAGLIO_BUSSOLA_MM * px_mm
    nord = [((b[0] + b[2]) / 2, (b[1] + b[3]) / 2) for t, b in lette if _NORD.match(t)]
    nord += [((b[0] + b[2]) / 2 + x0, (b[1] + b[3]) / 2 + y0) for t, f, lettore, b, *_ in righe if lettore == "vision" and _NORD.match(piano(t))]
    scritte = [b for t, b in lette if len(re.sub(r"[^a-z0-9]", "", t)) >= 2]
    rose = []

    def bussola(px, py):
        """Il tratto che passa di qui è della bussola: la freccia con «N» accanto, o la rosa dei venti."""
        if any((px - nx) ** 2 + (py - ny) ** 2 <= vicino ** 2 for nx, ny in nord):
            return True
        if not rose:
            rose.append(_rose_dei_venti(pagina, px_mm))
        return any((px - cx) ** 2 + (py - cy) ** 2 <= (2.5 * r) ** 2 for cx, cy, r in rose[0])

    def tratti(striscia, fuori_c_e):
        """striscia: righe dal fuori al dentro, il bordo tra la riga dout-1 e la riga dout (senza fuori: il bordo è la
        riga 0). Rende i punti lungo il bordo dove un tratto lo attraversa e prosegue."""
        b = dout if fuori_c_e else 0
        if striscia.shape[0] < b + din:
            return []
        dil = lambda v: v | np.roll(v, 1) | np.roll(v, -1)
        passa = dil(striscia[b:b + 2].any(axis=0))
        if fuori_c_e:
            passa = passa & dil(striscia[b - 2:b].any(axis=0))
        punti, n = [], len(passa)
        orli = np.flatnonzero(np.diff(np.concatenate(([0], passa.astype(np.int8), [0]))))
        for u, v in zip(orli[::2], orli[1::2]):
            c = (u + v) // 2
            if v - u > largo or c < angolo or c > n - angolo:
                continue
            lo, hi = max(0, u - din), min(n, v + din)
            if not striscia[b:b + din, lo:hi].any(axis=1).all():
                continue
            if fuori_c_e and not striscia[b - dout:b, lo:hi].any(axis=1).all():
                continue
            punti.append(int(c))
        return punti

    lati = []                                              # (striscia, c'è il fuori, da punto lungo il bordo a punto della pagina)
    for lato in ("su", "giu", "sx", "dx"):
        if lato == "su":
            f = y0 > 2
            s = ink[max(0, y0 - dout):y0 + din, x0:x1] if f and y0 >= dout else ink[y0:y0 + din, x0:x1]
            f = f and y0 >= dout
            dove = lambda c: (x0 + c, y0)
        elif lato == "giu":
            f = y1 < H - 2 and y1 + dout <= H
            s = (ink[y1 - din:y1 + dout, x0:x1] if f else ink[y1 - din:y1, x0:x1])[::-1]
            dove = lambda c: (x0 + c, y1)
        elif lato == "sx":
            f = x0 > 2 and x0 >= dout
            s = (ink[y0:y1, x0 - dout:x0 + din] if f else ink[y0:y1, x0:x0 + din]).T
            dove = lambda c: (x0, y0 + c)
        else:
            f = x1 < W - 2 and x1 + dout <= W
            s = (ink[y0:y1, x1 - din:x1 + dout] if f else ink[y0:y1, x1 - din:x1]).T[::-1]
            dove = lambda c: (x1, y0 + c)
        if not f and not ((lato == "su" and y0 <= 2) or (lato == "giu" and y1 >= H - 2) or (lato == "sx" and x0 <= 2) or (lato == "dx" and x1 >= W - 2)):
            continue                                       # a meno di 1,5 mm dal bordo della pagina: non si può dire
        lati.append((np.ascontiguousarray(s), f, dove))
    linee, parole = 0, 0
    m = px_mm
    for s, f, dove in lati:
        for c in tratti(s, f):
            px, py = dove(c)
            if any(b[0] - m <= px <= b[2] + m and b[1] - m <= py <= b[3] + m for b in scritte):
                parole += 1
                spia.append(("scritta", px, py))
            elif bussola(px, py):
                spia.append(("bussola", px, py))
            else:
                linee += 1
                spia.append(("linea", px, py))
    # le scritte a cavallo del bordo: le lettere sono corte, e non proseguono 3 mm come un muro
    for b in scritte:
        bw, bh = b[2] - b[0], b[3] - b[1]
        if bw <= 0 or bh <= 0:
            continue
        ix, iy = min(b[2], x1) - max(b[0], x0), min(b[3], y1) - max(b[1], y0)
        if ix <= 0 or iy <= 0:
            continue
        quota = (ix * iy) / (bw * bh)
        if not 0.15 <= quota <= 0.85:
            continue
        cx, cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
        if any((cx - nx) ** 2 + (cy - ny) ** 2 <= (2 * m) ** 2 for nx, ny in nord):
            continue                                       # la «N» della bussola tagliata
        a0, a1, c0, c1 = int(max(b[0], x0)), int(min(b[2], x1)), int(max(b[1], y0)), int(min(b[3], y1))
        passa = False
        for bordo_y in (y0, y1):
            if b[1] + m < bordo_y < b[3] - m and 2 <= bordo_y < H - 2 and a1 > a0:
                passa = passa or bool((ink[bordo_y - 2:bordo_y, a0:a1].any(axis=0) & ink[bordo_y:bordo_y + 2, a0:a1].any(axis=0)).any())
        for bordo_x in (x0, x1):
            if b[0] + m < bordo_x < b[2] - m and 2 <= bordo_x < W - 2 and c1 > c0:
                passa = passa or bool((ink[c0:c1, bordo_x - 2:bordo_x].any(axis=1) & ink[c0:c1, bordo_x:bordo_x + 2].any(axis=1)).any())
        if passa:
            parole += 1
            spia.append(("scritta", int(cx), int(cy)))
    if parole:
        return "una scritta è tagliata dal bordo"
    if linee:
        return "una linea del disegno è tagliata dal bordo"
    return None


def sigilli(im: Image.Image, px_mm: float, coperto: np.ndarray | None = None) -> list[tuple]:
    """I simboli grigi che possono essere la coccarda della firma digitale: [(x0, y0, x1, y1)].
    Il controllo sulle parole non li vede, perché non sono parole. Si cercano così: una macchia di grigio pieno (né il
    nero del tratto, né il bianco della carta), compatta, grande da 5 a 14 mm, isolata (niente tratto nero attorno:
    un pilastro o un muro campito hanno il loro contorno; le coperture nere non contano come tratto). Le scritte
    grigie di una scansione non sono piene e non contano. Nel dubbio vale come sigillo."""
    cv2 = _cv()
    g = np.asarray(im.convert("L"))
    k = max(3, int(round(0.35 * px_mm)))
    mezzo = ((g > 70) & (g < 205)).astype(np.uint8)
    grigio = cv2.morphologyEx(mezzo, cv2.MORPH_OPEN, np.ones((k, k), np.uint8))
    grigio = cv2.morphologyEx(grigio, cv2.MORPH_CLOSE, np.ones((2 * k + 1, 2 * k + 1), np.uint8))
    nero = (g <= 70)
    if coperto is not None:
        nero = nero & ~coperto
    H, W = g.shape
    n, _, st, _ = cv2.connectedComponentsWithStats(grigio, 8)
    out = []
    for i in range(1, n):
        x, y, w, h, a = (int(v) for v in st[i])
        if not (5 * px_mm <= max(w, h) <= 14 * px_mm and min(w, h) >= 3.5 * px_mm):
            continue
        if not (0.4 <= w / h <= 2.5) or a < 0.45 * w * h or mezzo[y:y + h, x:x + w].mean() < 0.5:
            continue
        m = int(px_mm)
        fuori = nero[max(0, y - m):min(H, y + h + m), max(0, x - m):min(W, x + w + m)]
        dentro = nero[y:y + h, x:x + w]
        attorno = (int(fuori.sum()) - int(dentro.sum())) / max(1, fuori.size - dentro.size)
        if dentro.mean() <= 0.15 and attorno <= 0.06:
            out.append((x, y, x + w, y + h))
    return out


def senza_sigilli(box, pagina: Image.Image, px_mm: float, coperto: np.ndarray | None = None):
    """Stringe il ritaglio finché non contiene più sigilli, tagliando ogni volta dal lato che costa meno disegno.
    None se per toglierli bisognerebbe tagliare più di un quinto del lato o più del 6% del tratto: allora si scarta."""
    x0, y0, x1, y1 = (int(v) for v in box)
    ink0 = None
    for _ in range(4):
        pezzo = pagina.crop((x0, y0, x1, y1))
        trovati = sigilli(pezzo, px_mm, coperto[y0:y1, x0:x1] if coperto is not None else None)
        if not trovati:
            return x0, y0, x1, y1
        ink = _inchiostro(np.asarray(pezzo.convert("L")))
        if coperto is not None:
            ink = ink & ~coperto[y0:y1, x0:x1]
        if ink0 is None:
            ink0 = max(1, int(ink.sum()))
        sx0, sy0, sx1, sy1 = trovati[0]
        ink[sy0:sy1, sx0:sx1] = False
        h, w = ink.shape
        m = int(0.5 * px_mm)
        tagli = [("sinistra", sx1 + m, w, int(ink[:, :sx1 + m].sum())), ("destra", w - (sx0 - m), w, int(ink[:, max(0, sx0 - m):].sum())),
                 ("alto", sy1 + m, h, int(ink[:sy1 + m, :].sum())), ("basso", h - (sy0 - m), h, int(ink[max(0, sy0 - m):, :].sum()))]
        lato, quanto, su, costo = min(tagli, key=lambda t: t[3])
        if quanto > 0.2 * su or costo > 0.06 * ink0:
            return None
        if lato == "sinistra":
            x0 += quanto
        elif lato == "destra":
            x1 -= quanto
        elif lato == "alto":
            y0 += quanto
        else:
            y1 -= quanto
    return None


def senza_schegge(box, pagina: Image.Image, coperto: np.ndarray | None = None):
    """Toglie dal bordo del ritaglio le schegge staccate: il resto di una tabella o di una cornice, cioè una fascia
    di tratto spessa al massimo il 3% del lato, attaccata al bordo e seguita da una fascia vuota di almeno l'1%."""
    x0, y0, x1, y1 = (int(v) for v in box)
    ink = _inchiostro(np.asarray(pagina.crop((x0, y0, x1, y1)).convert("L")))
    if coperto is not None:
        ink = ink & ~coperto[y0:y1, x0:x1]
    h, w = ink.shape
    if h < 100 or w < 100:
        return x0, y0, x1, y1

    # il grigio chiaro: quello che resta di una scritta tagliata a metà (il tratto pieno è finito, l'alone no)
    alone = np.asarray(pagina.crop((x0, y0, x1, y1)).convert("L")) < 215
    if coperto is not None:
        alone = alone & ~coperto[y0:y1, x0:x1]

    def taglio(profilo, chiaro, lato):
        fascia, vuoto = int(0.03 * lato), max(6, int(0.01 * lato))
        pieno = profilo >= 2
        if not pieno[:max(3, fascia // 3)].any():
            return 0
        fine = 0
        for i in range(fascia + 1):
            if pieno[i]:
                fine = i + 1
        if fine > fascia or pieno[fine:fine + vuoto].any():
            return 0
        resto = 0
        while resto < vuoto // 2 and chiaro[fine + resto] >= 2:     # l'alone sotto la scheggia se ne va con lei
            resto += 1
        return fine + max(vuoto // 2, resto + 1)
    righe_, colonne = ink.sum(axis=1), ink.sum(axis=0)
    ar, ac = alone.sum(axis=1), alone.sum(axis=0)
    su, giu = taglio(righe_, ar, h), taglio(righe_[::-1], ar[::-1], h)
    sx, dx = taglio(colonne, ac, w), taglio(colonne[::-1], ac[::-1], w)
    return x0 + sx, y0 + su, x1 - dx, y1 - giu


def scritte_intere(box, pagina: Image.Image, px_mm: float, coperto: np.ndarray | None = None, limite_mm: float = 8.0):
    """Se un bordo del ritaglio taglia a metà una scritta (il titolo «PIANO TERRA» diviso in due: Grosio), il ritaglio
    si allarga da quel lato quanto basta perché la scritta entri tutta e passi dal controllo come le altre.
    Una scritta tagliata si riconosce così: almeno due pezzi di tratto (le lettere) che attraversano il bordo, alti
    più di un puntino e che finiscono entro 8 mm sia dentro sia fuori. Un muro o una cornice che escono dal ritaglio
    continuano oltre e non contano; i puntini della scansione nemmeno (Pomezia: per due puntini sul bordo il ritaglio
    si allargava fino a prendere la cornice del foglio)."""
    cv2 = _cv()
    x0, y0, x1, y1 = (int(v) for v in box)
    W, H = pagina.size
    if px_mm <= 0 or x1 - x0 < 100 or y1 - y0 < 100:
        return x0, y0, x1, y1
    ink = _inchiostro(np.asarray(pagina.convert("L"))).astype(bool)
    if coperto is not None:
        ink = ink & ~coperto
    limite, aria, lettera = max(4, int(limite_mm * px_mm)), max(2, int(1.0 * px_mm)), max(3, int(1.2 * px_mm))

    def fuori(banda):
        """`banda`: la striscia a cavallo del bordo, con le prime `limite` righe dentro il ritaglio e le altre fuori.
        Rende di quanto spostare il bordo verso fuori; 0 se non taglia nessuna scritta."""
        if banda.shape[0] <= limite + 1 or not banda[limite - 1].any() or not banda[limite].any():
            return 0
        n, _, st, _ = cv2.connectedComponentsWithStats(np.ascontiguousarray(banda, dtype=np.uint8), 8)
        sporge = []
        for i in range(1, n):
            _, alto, largo, h, _ = (int(v) for v in st[i])
            if alto > limite - 1 or alto + h <= limite:                 # non attraversa il bordo
                continue
            if alto == 0 or alto + h >= banda.shape[0]:                  # continua oltre gli 8 mm: muro o cornice
                continue
            if h < lettera or largo > 3 * limite:                        # un puntino, o una linea lungo il bordo
                continue
            sporge.append(alto + h - limite)
        return max(sporge) + aria if len(sporge) >= 2 else 0
    su = fuori(ink[max(0, y0 - limite - 1):y0 + limite, x0:x1][::-1]) if y0 + limite <= y1 else 0
    giu = fuori(ink[y1 - limite:min(H, y1 + limite + 1), x0:x1]) if y1 - limite >= y0 else 0
    sx = fuori(ink[y0:y1, max(0, x0 - limite - 1):x0 + limite].T[::-1]) if x0 + limite <= x1 else 0
    dx = fuori(ink[y0:y1, x1 - limite:min(W, x1 + limite + 1)].T) if x1 - limite >= x0 else 0
    return max(0, x0 - sx), max(0, y0 - su), min(W, x1 + dx), min(H, y1 + giu)


def senza_toppe(ritaglio: Image.Image, cop: np.ndarray, px_mm: float) -> Image.Image:
    """Toglie dal ritaglio le coperture nere che stanno sul bordo, piccole e staccate dal disegno (il quadrato nero
    nell'angolo di Trino: copriva un nome del cartiglio, fuori dalla pianta): diventano bianche. Quello che c'era
    sotto resta coperto, cambia solo il colore. Una copertura contro cui finiscono dei muri non si tocca: lì manca
    un pezzo di disegno e il nero deve dirlo."""
    cv2 = _cv()
    h, w = cop.shape
    if not cop.any() or h < 100 or w < 100:
        return ritaglio
    g = np.asarray(ritaglio.convert("L"))
    ink = (_inchiostro(g).astype(bool) & ~cop).astype(np.uint8)
    n, et, st, _ = cv2.connectedComponentsWithStats(cop.astype(np.uint8), 8)
    bordo, giro = max(3, int(0.01 * min(w, h))), max(3, int(2.0 * px_mm))
    via = np.zeros_like(cop, bool)
    for i in range(1, n):
        x, y, cw, ch, a = (int(v) for v in st[i])
        if a > 0.02 * w * h or not (x <= bordo or y <= bordo or x + cw >= w - bordo or y + ch >= h - bordo):
            continue
        X0, Y0, X1, Y1 = max(0, x - giro), max(0, y - giro), min(w, x + cw + giro), min(h, y + ch + giro)
        attorno = ink[Y0:Y1, X0:X1].astype(bool) & ~(et[Y0:Y1, X0:X1] == i)
        anello = (Y1 - Y0) * (X1 - X0) - cw * ch
        if anello > 0 and attorno.sum() <= 0.01 * anello:
            via |= cv2.dilate((et == i).astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
    if not via.any():
        return ritaglio
    a = np.asarray(ritaglio.convert("RGB")).copy()
    a[via] = 255
    return Image.fromarray(a)


def per_il_dossier(ritaglio: Image.Image) -> Image.Image:
    """Il ritaglio come lo vuole il Dossier: grigio, non più largo di 1600 px, non più alto di 1,25 volte la larghezza
    (si allarga il foglio con del bianco ai lati, così l'altezza a pagina 4 resta quella di Pomezia)."""
    g = ritaglio.convert("L")
    if g.size[0] > LARGHEZZA_MAX:
        g = g.resize((LARGHEZZA_MAX, round(g.size[1] * LARGHEZZA_MAX / g.size[0])), Image.LANCZOS)
    w, h = g.size
    if h > PROPORZIONE_MAX * w:
        larga = int(np.ceil(h / PROPORZIONE_MAX))
        foglio = Image.new("L", (larga, h), 255)
        foglio.paste(g, ((larga - w) // 2, 0))
        g = foglio
        if g.size[0] > LARGHEZZA_MAX:
            g = g.resize((LARGHEZZA_MAX, round(g.size[1] * LARGHEZZA_MAX / g.size[0])), Image.LANCZOS)
    return g


def salva(im: Image.Image, percorso: Path) -> Path:
    """Scrive la candidata (PNG; se pesa troppo, meno grigi e poi più piccola). Mai nella cartella del Dossier."""
    if VIETATA in str(percorso.resolve()):
        raise PermissionError("in «%s» entra solo quello che Daniele approva: questo programma non ci scrive" % VIETATA)
    percorso.parent.mkdir(parents=True, exist_ok=True)
    for grigi, lato in ((256, None), (16, None), (8, 1300), (4, 1100)):
        g = im
        if lato and g.size[0] > lato:
            g = g.resize((lato, round(g.size[1] * lato / g.size[0])), Image.LANCZOS)
        if grigi < 256:
            passo = 256 // grigi
            g = g.point(lambda v, p=passo: min(255, (v // p) * p + p // 2 if v < 240 else 255))
        g.save(percorso, optimize=True)
        if percorso.stat().st_size <= PESO_MAX:
            break
    return percorso


def scritte_mm(righe, larghezza_px: int, luoghi=()) -> float:
    """Altezza, in millimetri sulla pagina del Dossier, delle voci di casa lette dritte (mediana; 0 se non ce ne sono)."""
    alte = [min(b[3] - b[1], b[2] - b[0]) for t, f, lettore, b, verso in righe
            if lettore == "vision" and voci_di_casa([(t,)]) and innocua(t, luoghi)]
    if not alte or not larghezza_px:
        return 0.0
    return round(float(np.median(alte)) * COLONNA_MM / larghezza_px * 0.7, 2)      # il riquadro di una riga è più alto delle lettere


def verso_delle_scritte(righe, luoghi=()) -> int:
    """Di quanti gradi (0, 90, 180, 270, in senso orario) sono girate le scritte del disegno: il verso più frequente tra
    le voci di casa lette da Vision, se è netto; altrimenti 0 (non si gira niente)."""
    conta = {}
    for t, f, lettore, b, verso in righe:
        if lettore == "vision" and voci_di_casa([(t,)]) and innocua(t, luoghi):
            conta[verso] = conta.get(verso, 0) + 1
    if not conta:
        return 0
    meglio = max(conta, key=conta.get)
    return meglio if meglio and conta[meglio] >= 2 and conta[meglio] >= 0.6 * sum(conta.values()) else 0


def _in_pixel(scritto: str, pagina: Image.Image):
    """«sinistra,alto,destra,basso» in frazioni della pagina → il riquadro in pixel; None se è scritto male."""
    try:
        a, b, c, d = (float(v) for v in scritto.replace(";", ",").split(","))
    except ValueError:
        return None
    W, H = pagina.size
    box = (max(0, int(a * W)), max(0, int(b * H)), min(W, int(c * W)), min(H, int(d * H)))
    return box if box[2] - box[0] >= 20 and box[3] - box[1] >= 20 else None


def esamina(pulita: Image.Image, originali=(), tesseract: bool = True, luoghi=(), indicazione: dict | None = None,
            ritaglio_deciso: str = "") -> dict:
    """Una pagina pulita → {"esito": "pronta" | "scartata", "motivo", "immagine", "origine", "voci", "scritte_mm",
    "piani", "interno", "tipo", "catasto", "sotto", "sub_disegno", "sub_titolo"}. Qui «pronta» vuol dire solo che la pagina passa
    il controllo (nessun nome, una pianta vera): se è certo che sia la casa in vendita lo decide prepara. indicazione: la riga del file delle indicazioni per questa pagina (riquadro certo
    della casa in vendita, piano, interno), se c'è. ritaglio_deciso: il ritaglio che Daniele ha deciso per questa
    pagina (file delle decisioni, frazioni della pagina): cambia solo dove si taglia, tutti i controlli restano."""
    pagina, coperto, px_mm, origine = in_grande(pulita, originali)
    indicato = deciso = None
    if indicazione and indicazione.get("riquadro"):
        indicato = _in_pixel(indicazione["riquadro"], pagina)
        if indicato is None:
            return {"esito": "scartata", "motivo": "indicazione scritta male: riquadro", "origine": origine}
    elif ritaglio_deciso:
        deciso = _in_pixel(ritaglio_deciso, pagina)
        if deciso is None:
            return {"esito": "scartata", "motivo": "decisione scritta male: riquadro", "origine": origine}
    box = indicato or deciso or riquadro(pagina, coperto)
    if box is None:
        return {"esito": "scartata", "motivo": "disegno non trovato nella pagina", "origine": origine}
    if not indicato and not deciso:
        box = scritte_intere(box, pagina, px_mm, coperto)
    # per il rifilo contano anche le fasce nere che erano già nell'originale (le ha messe chi ha depositato l'atto)
    box = rifila(box, coperto | coperture(pagina))
    box = senza_fasce_coperte(box, pagina, coperto | coperture(pagina))
    box = senza_schegge(box, pagina, coperto)
    box = senza_sigilli(box, pagina, px_mm, coperto)
    if box is None:
        return {"esito": "scartata", "motivo": "simbolo grigio sul disegno: può essere il sigillo della firma digitale", "origine": origine}
    x0, y0, x1, y1 = box
    ritaglio = pagina.crop(box)
    cop = coperto[y0:y1, x0:x1]
    perche = non_disegno(ritaglio)
    if not perche and float(cop.mean()) > COPERTO_MAX:
        perche = "una copertura nera grande cade sul disegno"
    poche_stanze = False
    if not perche:
        quante, quota = stanze(ritaglio)
        poche_stanze = quante == 0 or quota < 0.12
    if perche:
        return {"esito": "scartata", "motivo": perche, "origine": origine, "immagine": per_il_dossier(ritaglio)}
    # Si legge in due tempi. Prima Vision, e il controllo intero: i cerchi e le scritte da spiegare guardano solo le
    # sue letture, quindi chi cade qui cadrebbe comunque. Tesseract, che è lento (minuti su una mappa fitta), si chiama
    # solo per le pagine ancora in corsa: a lui resta da cercare un segnale forte in più. Se non arriva in fondo la
    # pagina non è stata letta da due lettori, e non passa.
    righe = leggi(ritaglio, tesseract=False)
    if poche_stanze and not pianta_dalle_scritte(righe):    # né il tratto né le scritte dicono che è una pianta
        return {"esito": "scartata", "motivo": "nel ritaglio non si riconosce una pianta (nessuna stanza chiusa, o disegno minuscolo)",
                "origine": origine, "immagine": per_il_dossier(ritaglio)}
    perche = controlla(ritaglio, px_mm, righe, cop, luoghi)
    if not perche and tesseract:
        fuori_tempo = []
        seconde = leggi(ritaglio, vision=False, fuori_tempo=fuori_tempo)
        righe = righe + seconde
        if fuori_tempo:
            perche = "il secondo lettore non è arrivato in fondo (pagina troppo fitta): senza di lui non passa"
        else:
            perche = next((m for m in (segnale(t, luoghi) for t, *_ in seconde) if m), None)
    voci = voci_di_casa(righe)
    # Qui non si allenta (Daniele, 02/01/2027, asta 4655055): dove i lettori non leggono le stanze non leggono nemmeno
    # i nomi scritti a mano. Le sole sigle («K», «W.C.») non bastano a far passare la pagina.
    if not perche and voci == 0:
        perche = "nessuna scritta da pianta di casa: può essere una mappa o un altro disegno"
    if not perche and not indicato:                    # con un'indicazione certa il riquadro è già quello della casa in vendita
        perche = piu_unita(righe)
    if not perche and not indicato and monca(box, pagina, coperto, px_mm):
        # si guarda per ultimo: su una pagina già scartata per un nome direbbe una cosa meno vera (i muri che toccano
        # il nero possono essere la cornice del modulo, quando il ritaglio è venuto largo)
        perche = "il disegno finisce sotto una copertura nera: alla pianta manca un pezzo"
    piani, interno, tipo, catasto, titoli, altrove, taglio = piani_letti(righe), "", "", set(), set(), set(), None
    if not perche:                                     # i dati per la didascalia: anche dalle scritte fuori dal ritaglio
        # la pagina intera si legge in grande: l'intestazione della scheda del catasto (foglio, particella,
        # subalterno) è scritta piccola. Sono numeri: i nomi su questa pagina restano coperti come prima.
        intera = leggi(pagina, tesseract=False)
        if not indicato and schema_del_piano(list(intera) + list(righe)):
            perche = "elaborato planimetrico o schema del piano: non è la pianta della casa"
        tipo = tipo_di_pianta(intera)
        catasto = catasto_letto(intera, box)               # solo intestazione e margine: nel disegno ci sono i vicini
        altrove = righe_dell_intestazione(intera, box)[1]
        titoli = sub_del_titolo(list(intera) + list(righe))
        interno = interno_letto(intera)
        if not indicato:
            taglio = tagliata(box, pagina, coperto, px_mm, righe, intera)
        if not piani:
            # il piano scritto fuori dal disegno vale solo se la pagina ne nomina uno solo
            sulla_pagina = piani_letti(intera)
            con_interno = piano_dell_interno(intera)
            piani = [con_interno] if con_interno else sulla_pagina if len(sulla_pagina) == 1 else []
    if indicazione:
        piani = [v.strip() for v in (indicazione.get("piano") or "").split(";") if v.strip()] or piani
        interno = (indicazione.get("interno") or "").strip() or interno
        detto = (indicazione.get("tipo") or "").strip().lower()
        tipo = detto if detto in ("catastale", "disegno del perito") else tipo
    ritaglio = senza_toppe(ritaglio, cop, px_mm)       # dopo il controllo: il nero sul bordo, staccato dal disegno, va via
    giro = verso_delle_scritte(righe, luoghi)
    if giro:                                           # pagina scansionata di fianco: il disegno si raddrizza
        ritaglio = ritaglio.rotate(giro, expand=True, fillcolor="white")
    finale = per_il_dossier(ritaglio)
    larga = ritaglio.size[0] if ritaglio.size[1] <= PROPORZIONE_MAX * ritaglio.size[0] else int(ritaglio.size[1] / PROPORZIONE_MAX)
    return {"esito": "scartata" if perche else "pronta", "motivo": perche or "", "origine": origine, "immagine": finale,
            "voci": voci, "stanze": stanze_nominate([r for r in righe if r[2] == "vision" and r[4] == giro]),
            "pertinenza": solo_pertinenza([r for r in righe if r[2] == "vision"]),
            "locali": locali_di_casa([r for r in righe if r[2] == "vision"]),
            "scritte_mm": scritte_mm(righe, larga, luoghi), "piani": piani, "interno": interno, "tipo": tipo,
            # per sapere se è la casa in vendita: gli immobili scritti sulla pagina, i subalterni scritti dentro il
            # disegno, e se si vedono solo piani dove non si abita
            "catasto": catasto, "sotto": bool(piani) and all(v in SOTTO for v in piani),
            "sub_disegno": sorted({_n(m.group(1)) for t, f, lettore, *_ in righe if lettore == "vision" and f >= 0.5
                                   for m in _SUB.finditer(piano(t))} | altrove),
            "sub_titolo": sorted(titoli), "tagliata": taglio or "", "via_dubbia": via_da_guardare(righe, luoghi)}


def pagine_con_pianta(percorso: Path, massimo: int = 200) -> list[int]:
    """Le pagine (da 1) di un PDF che possono essere piante di casa: per cercare la planimetria dentro una perizia
    senza leggerla tutta. Veloce e senza lettori: una pagina è candidata se non è di testo (poche lettere nel PDF),
    non è una foto, e nel riquadro del disegno ci sono almeno due stanze chiuse. Le candidate passano poi dalla prima
    pulizia e dal secondo controllo come tutte le altre: qui non si decide niente."""
    import pypdfium2 as pdfium
    d = pdfium.PdfDocument(str(percorso))
    out = []
    try:
        for i in range(min(len(d), massimo)):
            try:
                lettere = d[i].get_textpage().count_chars()
            except Exception:
                lettere = 0
            if lettere > 1500:
                continue
            w_pt, h_pt = d[i].get_size()
            im = d[i].render(scale=min(100 / 72, 1400 / max(w_pt, h_pt))).to_pil().convert("RGB")
            box = riquadro(im)
            if box is None:
                continue
            pezzo = im.crop(box)
            if non_disegno(pezzo):
                continue
            quante, quota = stanze(pezzo)
            if quante >= 2 and quota >= 0.12:
                out.append(i + 1)
    finally:
        d.close()
    return out


_PAGINA = re.compile(r"planimetria-(\d+)_s(\d+)\.jpg$")


def pagine_pulite(asta: str, registro: list[dict] | None = None, pulite: Path | None = None):
    """[(percorso della pagina pulita, id dell'allegato o "")] dell'asta, in ordine: dal registro della prima pulizia,
    oppure, se il registro non c'è, dai file nella cartella."""
    pulite = pulite or PULITE
    out = []
    for r in registro or []:
        if r.get("asta") == str(asta) and r.get("esito") == "pulita":
            out += [(pulite / f, r.get("id", "")) for f in (r.get("file") or "").split() if (pulite / f).is_file()]
    if not out and (pulite / "pvp").is_dir():
        for prov in sorted((pulite / "pvp").iterdir()):
            c = prov / str(asta)
            if c.is_dir():
                out = [(f, "") for f in sorted(c.iterdir(), key=lambda f: tuple(map(int, _PAGINA.search(f.name).groups())) if _PAGINA.search(f.name) else (99, 99))
                       if _PAGINA.search(f.name)]
    return out[:MAX_PAGINE]


def _originali(asta: str, allegato: str, atti: Path | None = None):
    c = (atti or ATTI) / str(asta)
    if not allegato or not c.is_dir():
        return []
    f = next((p for p in c.iterdir() if p.stem == str(allegato)), None)
    return Originale(f) if f else []


# scarti di pagine che non sono piante di casa: non contano tra le «pagine di planimetria non mostrate»
_NON_PIANTA = ("foto o pagina scura", "disegno non trovato", "non si riconosce una pianta", "nessuna scritta da pianta",
               "ritaglio quasi vuoto", "troppo nero", "subalterni")


def _impronta(im: Image.Image) -> np.ndarray:
    """L'immagine in piccolo, per riconoscere la stessa pianta salvata due volte."""
    return np.asarray(im.convert("L").resize((48, 48), Image.BILINEAR)).astype(np.float32)


def leggi_indicazioni(percorso: Path | None = None) -> dict:
    """Il file delle indicazioni certe: {(asta, pagina): riga}. Una riga dice, per una pagina di un'asta, qual è il
    riquadro della casa in vendita (frazioni della pagina: sinistra,alto,destra,basso), il piano, l'interno e da dove
    viene la certezza (perizia, avviso, planimetria catastale). Si scrive a mano, solo quando è certo. La colonna
    «tipo» (catastale, disegno del perito) è facoltativa: serve quando sulla pagina non si legge."""
    p = Path(percorso) if percorso else INDICAZIONI
    if not p.is_file():
        return {}
    with open(p, newline="") as f:
        return {(r["asta"].strip(), r["pagina"].strip()): r for r in csv.DictReader(f, delimiter="\t") if r.get("asta") and not r["asta"].startswith("#")}


DA_GUARDARE = "da_guardare"     # sottocartella dell'uscita: le piante che passano il controllo ma non sono certe
_UGUALI = {"rialzato": "terra", "fuori terra": "terra", "attico": "attico"}


def leggi_avvisi(percorso: Path | None) -> dict:
    """Il file degli avvisi (lo prepara pulizia/planimetrie_avvisi.py dal database, in sola lettura): {asta: {"catasto":
    gli immobili in vendita (foglio, particella, subalterno), "perizia": «concorda», «non concorda» o vuoto, "piani":
    i piani della casa detti dall'avviso, "piani_pertinenze": quelli, tra i piani, che l'avviso nomina solo per la
    cantina, la soffitta o il box, "comune", "fonte": «pvp» se gli immobili vengono dai campi del PVP, «testo» se si
    leggono solo nella descrizione, "via": l'indirizzo della casa scritto nell'avviso}}."""
    if not percorso or not Path(percorso).is_file():
        return {}
    with open(percorso, newline="") as f:
        return {r["asta"].strip(): {"catasto": leggi_catasto(r.get("catasto", "")), "perizia": (r.get("perizia") or "").strip(),
                                    "piani": [v.strip() for v in (r.get("piani") or "").split(",") if v.strip()],
                                    "piani_pertinenze": [v.strip() for v in (r.get("piani_pertinenze") or "").split(",") if v.strip()],
                                    "comune": (r.get("comune") or "").strip(), "fonte": (r.get("fonte") or "").strip(),
                                    "via": (r.get("via") or "").strip()}
                for r in csv.DictReader(f, delimiter="\t") if (r.get("asta") or "").strip().isdigit()}


DECISIONI = Path(__file__).resolve().parent / "planimetrie_dossier_decisioni.tsv"


def leggi_decisioni(percorso: Path | None = None) -> dict:
    """Le decisioni di Daniele su una singola asta: {asta: riga}. Colonne: asta, esito, nota, pagina, riquadro (le
    ultime due facoltative). Con esito «da guardare» la pianta di quell'asta non esce mai «pronta», anche se per il
    programma lo sarebbe: l'ha guardata lui. Con esito «solo la prima» esce la prima pianta senza le altre accanto
    (Ferentino 4650020). Con esito «pronta» una pianta tagliata dal bordo resta «pronta»: l'ha guardata lui, la casa
    è intera (vale solo per il taglio: nomi, casa in vendita e piani si controllano come sempre). Con «pagina» e
    «riquadro» (frazioni della pagina: sinistra,alto,destra,basso) il ritaglio di quella pagina è quello deciso."""
    p = Path(percorso) if percorso else DECISIONI
    if not p.is_file():
        return {}
    with open(p, newline="") as f:
        return {r["asta"].strip(): r for r in csv.DictReader(f, delimiter="\t") if (r.get("asta") or "").strip().isdigit()}


def certezza(e: dict, avviso: dict | None, indicata: bool = False) -> tuple[str, str]:
    """È certo che la pagina sia della casa in vendita? («certa» | «incerta» | «altra», perché).
    certa: c'è un'indicazione scritta a mano, oppure foglio, particella e subalterno letti sulla pianta sono quelli
    dell'avviso. altra: sono diversi, o il titolo del disegno nomina un subalterno che l'avviso non ha: è un altro
    immobile. incerta: non si leggono, l'avviso non li dà, oppure avviso e
    perizia non concordano. Il perché non riporta mai parole lette sulla pianta."""
    if indicata:
        return "certa", "indicazione certa"
    dati = set((avviso or {}).get("catasto") or ())
    esito = confronta_catasto(e.get("catasto"), dati)
    if esito == "diversi":
        stessa = {(f, p) for f, p, _ in e.get("catasto") or ()} & {(f, p) for f, p, _ in dati}
        if (avviso or {}).get("fonte") == "testo" and not stessa:
            # la descrizione nomina anche parti comuni e confini e può non elencare tutte le particelle del lotto (Cura
            # Carpignano: la casa è sulla 702, il testo letto dava la 693): un'altra particella qui non basta a dire
            # che è un altro immobile. Un altro subalterno della stessa particella sì.
            return "incerta", "la particella della pianta non è tra quelle lette nel testo dell'avviso, che può non elencarle tutte"
        return "altra", "i dati catastali scritti sulla pianta non sono quelli dell'avviso: è un altro immobile"
    if esito == "uguali":
        if (avviso or {}).get("perizia") == "non concorda":
            return "incerta", "avviso e perizia non concordano sull'immobile in vendita"
        return "certa", "foglio, particella e subalterno uguali a quelli dell'avviso"
    if not dati:
        return "incerta", "l'avviso non dà foglio, particella e subalterno: non è certo che sia la casa in vendita"
    attesi = {v[2] for v in dati if v[2]}
    nel_titolo = set(e.get("sub_titolo") or ())
    if nel_titolo and attesi and not nel_titolo & attesi:
        return "altra", "il titolo del disegno nomina un subalterno che l'avviso non ha: è un altro immobile"
    nel_disegno = set(e.get("sub_disegno") or ())
    if nel_disegno & attesi:
        # non si capisce da dove viene: l'intestazione non lo dice, e nel disegno si scrivono i subalterni dei vicini
        return "incerta", "il subalterno dell'avviso è scritto solo nel disegno o lontano dall'intestazione: può essere quello del vicino"
    if not e.get("catasto"):
        if nel_disegno and attesi:
            return "incerta", "i subalterni scritti nel disegno non sono quelli dell'avviso"
        return "incerta", "foglio, particella e subalterno non si leggono sulla pianta"
    return "incerta", "il subalterno è scritto da una parte sola (pianta o avviso), oppure il foglio non torna"


def _togli_vecchie(asta: str, uscita: Path):
    """Prima di rifare un'asta toglie le sue immagini di un giro precedente (solo «<asta>.png», «<asta>_N.png» e quella
    in «da_guardare»): un'asta che oggi è scartata non deve lasciare in giro la pianta di ieri."""
    for cartella in (Path(uscita), Path(uscita) / DA_GUARDARE):
        if cartella.is_dir() and VIETATA not in str(cartella.resolve()):
            for f in cartella.iterdir():
                if re.fullmatch(r"%s(_\d+)?\.png" % re.escape(str(asta)), f.name):
                    f.unlink()


def prepara(asta: str, registro: list[dict] | None = None, uscita: Path | None = None, pulite: Path | None = None,
            atti: Path | None = None, tesseract: bool = True, comune: str = "", viste_fuori: list | None = None,
            indicazioni: dict | None = None, avviso: dict | None = None, decisione: dict | None = None) -> dict:
    """La candidata dell'asta, con tre esiti.
    - «pronta»: una pagina passa il controllo ED è certo che sia la casa in vendita (certezza). Si scrive «<asta>.png»
      e, accanto, al massimo altre due piante dello stesso subalterno («<asta>_2.png», «<asta>_3.png»).
    - «da guardare»: una pagina passa il controllo (nessun nome, una pianta vera) ma non è certo che sia la casa in
      vendita, o mostra solo piani dove non si abita e non si sa se la casa ne ha altri, o l'avviso nomina piani
      della casa che sulle piante non si vedono, o il piano della pianta non è certo (Daniele, 01/01/2027: Corleone,
      Piraino, Fonte). I piani che l'avviso nomina solo per cantina, soffitta e box non contano, e nemmeno interrato
      e seminterrato. Lo stesso se c'è una decisione di Daniele per quell'asta (`decisione`, da leggi_decisioni).
      Si scrive in «da_guardare/<asta>.png»: serve una persona.
    - «scartata»: nessuna pagina passa, o quelle che passano sono di un altro immobile, o mostrano solo interrato,
      seminterrato o pertinenze di una casa che ha altri piani. «mancante» se non c'è niente da cui partire.
    Tra più pagine buone viene prima il piano dove si abita, poi quella che mostra più piani e nomina più stanze.
    avviso: la riga del file degli avvisi per quest'asta (leggi_avvisi); senza, niente è certo."""
    uscita = uscita or USCITA
    riga = dict.fromkeys(CAMPI, "")
    riga.update(asta=str(asta), quando=time.strftime("%Y-%m-%d %H:%M"))
    _togli_vecchie(asta, uscita)
    pagine = pagine_pulite(asta, registro, pulite)
    if not pagine:
        scarti = [r for r in registro or [] if r.get("asta") == str(asta)]
        riga.update(esito="mancante", motivo=("prima pulizia: " + "; ".join(sorted({re.sub(r"^p\d+:\s*", "", m.strip()) for r in scarti for m in r.get("dettaglio", "").split(";")}))) if scarti
                    else "nessuna planimetria pulita per quest'asta")
        return riga
    viste, originali, ultimo = [], [], None
    for percorso, allegato in pagine:
        if allegato != ultimo:
            originali, ultimo = _originali(asta, allegato, atti), allegato
        try:                                         # (anche un originale rotto finisce qui: la pagina è scartata)
            sigla = percorso.parent.parent.name if percorso.parent.parent.parent.name == "pvp" else ""
            deciso = (decisione or {}).get("riquadro") if ((decisione or {}).get("pagina") or "").strip() == percorso.name else ""
            e = esamina(Image.open(percorso), originali, tesseract=tesseract,
                        luoghi=luoghi_di(sigla, comune, (avviso or {}).get("via", "")),
                        indicazione=(indicazioni or {}).get((str(asta), percorso.name)), ritaglio_deciso=(deciso or "").strip())
        except Exception as x:                       # file rotto: fuori, come ogni dubbio
            e = {"esito": "scartata", "motivo": "errore: " + type(x).__name__, "origine": ""}
        e["pagina"] = percorso.name
        viste.append(e)
    riga["pagine_viste"] = len(viste)
    if viste_fuori is not None:                      # per i fogli: che cosa è successo a ogni pagina
        viste_fuori.extend(viste)
    casa = list((avviso or {}).get("piani") or [])
    sopra = [v for v in casa if v not in SOTTO]
    riga.update(catasto_avviso=scrivi_catasto((avviso or {}).get("catasto") or ()), piani_casa=", ".join(casa))
    passano = [e for e in viste if e["esito"] == "pronta"]
    for e in passano:                                # grado 2: può essere «pronta»; 1: «da guardare»; 0: non è la casa
        e["indicata"] = (str(asta), e["pagina"]) in (indicazioni or {})
        e["certezza"], e["perche"] = certezza(e, avviso, e["indicata"])
        che_cosa = "una pertinenza (deposito, cantina, box, terrazza)" if e.get("pertinenza") else "il piano " + " e ".join(e.get("piani") or [])
        accessoria = bool(e.get("sotto") or e.get("pertinenza")) and not e["indicata"]
        if e["certezza"] == "altra":
            e["grado"] = 0
        elif accessoria and sopra:
            e["grado"], e["perche"] = 0, "si vede solo %s: la casa ha altri piani (%s)" % (che_cosa, ", ".join(sopra))
        elif (e["certezza"] == "certa" and not e["indicata"] and not e.get("locali", True)
              and len((avviso or {}).get("catasto") or ()) >= 2):
            e["grado"], e["perche"] = 1, ("l'avviso vende più immobili e sulla pianta non è scritto nessun locale di casa: "
                                          "può essere il box o la cantina")
        elif e["certezza"] == "certa" and (not accessoria or (casa and not e.get("pertinenza"))):
            e["grado"] = 2
        else:
            e["grado"] = 1
            if accessoria and e["certezza"] == "certa":
                e["perche"] = "si vede solo %s: non si sa se la casa ha altri piani" % che_cosa
    buone = [e for e in passano if e["grado"] > 0]
    per_pagina = lambda e: "%s: %s" % (e["pagina"].replace("planimetria-", "").replace(".jpg", ""), e.get("motivo") or e.get("perche") or "")
    if not buone:
        riga.update(esito="scartata", motivo="; ".join(per_pagina(e) for e in viste)[:400])
        return riga
    grado = max(e["grado"] for e in buone)
    in_gara = [e for e in buone if e["grado"] == grado]
    indicate = [e for e in in_gara if e["indicata"]]
    di_pianta = [e for e in viste if e["esito"] != "pronta" and not any(n in e.get("motivo", "") for n in _NON_PIANTA)]
    # prima il piano dove si abita; poi la pianta con più piani, con più stanze nominate. A pari merito resta la prima;
    # una pagina con un'indicazione certa vince sulle altre.
    ordine = lambda e: (e.get("stanze", 0) > 0 and not e.get("sotto") and not e.get("pertinenza"), not e.get("pertinenza"),
                        len(e.get("piani") or []), e.get("stanze", 0), e["voci"])
    scelta = max(indicate or in_gara, key=ordine)
    if scelta.get("pertinenza") and not indicate and di_pianta:
        # passa solo la pertinenza e un'altra pagina di pianta è stata scartata: quella era la casa. Mostrare il
        # deposito al posto dell'appartamento sarebbe sbagliato: meglio niente.
        riga.update(esito="scartata", motivo=("passa solo la pianta di una pertinenza (deposito, cantina, box, terrazza): la pagina della casa è scartata; "
                    + "; ".join(per_pagina(e) for e in viste if e is not scelta))[:400])
        return riga
    pronta = grado == 2
    altre, mostrate, gia = [], [scelta], [_impronta(scelta["immagine"])]
    # le altre piante, al massimo due (tre in tutto), solo per una «pronta» e solo se sono certe e dello stesso
    # subalterno della prima (o indicate come lei): la pianta di un altro interno non deve finire accanto. La stessa
    # pianta depositata due volte si salva una volta sola.
    stesse = [e for e in passano if e is not scelta and e["certezza"] == "certa" and not e.get("tagliata") and not e.get("via_dubbia")
              and ((e["indicata"] and scelta["indicata"]) or (not scelta["indicata"] and set(e.get("catasto") or ()) & set(scelta.get("catasto") or ())))]
    voluto = (decisione or {}).get("esito", "").strip().lower().replace("_", " ")
    for e in sorted(stesse, key=ordine, reverse=True) if pronta and voluto != "solo la prima" else []:
        orma = _impronta(e["immagine"])
        if any(float(np.abs(orma - v).mean()) < 6.0 for v in gia) or len(mostrate) >= 3:
            continue
        gia.append(orma)
        mostrate.append(e)
    # I PIANI (Daniele, 01/01/2027). Se l'avviso nomina piani della casa che sulle piante non si vedono, o se il piano
    # della pianta non è certo, non è «pronta»: è «da guardare». Non contano interrato e seminterrato, né i piani
    # che l'avviso nomina solo per la cantina, la soffitta o il box. Una pagina indicata a mano l'ha già scelta una
    # persona: resta com'è, con la nota.
    accessori = set((avviso or {}).get("piani_pertinenze") or ())
    visti = {_UGUALI.get(v, v) for e in mostrate for v in e.get("piani") or []}
    mancanti = [v for v in sopra if _UGUALI.get(v, v) not in visti and v not in accessori] if pronta else []
    perche_no = ""
    if pronta and not scelta["indicata"]:
        if not visti:
            perche_no = "il piano della pianta non è certo: non si sa se è quello della casa"
        elif mancanti:
            perche_no = "l'avviso nomina anche il piano %s, che qui non si vede" % ", ".join(mancanti)
    tagliata_ma_pronta = ""
    if pronta and not perche_no and not scelta["indicata"] and scelta.get("tagliata"):
        if voluto == "pronta":                                     # le sei approvate: la casa è intera
            tagliata_ma_pronta = "decisione di Daniele: pronta anche se tagliata (%s)" % scelta["tagliata"]
        else:
            perche_no = "pianta tagliata: " + scelta["tagliata"]   # (Daniele, 02/01/2027)
    if pronta and not perche_no and scelta.get("via_dubbia"):
        perche_no = "dopo «vico», «salita» o «rione» c'è un nome che non è quello della via della casa scritta nell'avviso"
    if pronta and not perche_no and voluto == "da guardare":
        perche_no = "decisione di Daniele: resta da guardare"
    if perche_no:
        pronta, mostrate = False, [scelta]
    f = salva(scelta["immagine"], (Path(uscita) if pronta else Path(uscita) / DA_GUARDARE) / ("%s.png" % asta))
    with Image.open(f) as salvata:
        larghezza, altezza = salvata.size
    for n, e in enumerate(mostrate[1:], 2):
        g = salva(e["immagine"], Path(uscita) / ("%s_%d.png" % (asta, n)))
        altre.append("%s (%s%s)" % (g.name, "piano " + ", ".join(e["piani"]) if e.get("piani") else "piano non scritto",
                                    ", pertinenza" if e.get("pertinenza") else ""))
    ind = (indicazioni or {}).get((str(asta), scelta["pagina"]))
    note = []
    if not pronta:
        note.append(perche_no or scelta["perche"])
    if scelta["scritte_mm"] and scelta["scritte_mm"] < SCRITTA_MINIMA_MM:
        note.append("scritte piccole nella mezza colonna")
    if tagliata_ma_pronta and pronta:
        note.append(tagliata_ma_pronta)
    if mancanti and pronta:                          # (solo per una pagina indicata a mano)
        note.append("l'avviso nomina anche il piano %s, che qui non si vede" % ", ".join(mancanti))
    riga.update(esito="pronta" if pronta else "da guardare", file=f.name if pronta else "%s/%s" % (DA_GUARDARE, f.name),
                pagina=scelta["pagina"], origine=scelta["origine"], larghezza=larghezza, altezza=altezza,
                scritte_mm=scelta["scritte_mm"], tipo=scelta.get("tipo", ""), piano=", ".join(scelta.get("piani") or []),
                interno=scelta.get("interno", ""), altre_piante="; ".join(altre),
                # le altre pagine di pianta dell'asta: nel Dossier, che mostra un'immagine sola, non si vedono
                pagine_non_mostrate=len([e for e in viste if e is not scelta and (e["esito"] == "pronta" or e in di_pianta)]),
                indicazione=(ind.get("fonte") or "sì") if ind else "",
                certezza=scelta["perche"] if pronta else "", catasto_pianta=scrivi_catasto(scelta.get("catasto") or ()),
                piani_mancanti=", ".join(mancanti), motivo="; ".join(note))
    if perche_no and grado == 2:                     # era certa: che fosse la casa in vendita resta scritto
        riga["certezza"] = scelta["perche"]
    return riga


def _io_e_chi_mi_ha_lanciato() -> set[str]:
    """I numeri di questo processo e dei suoi antenati (la shell che l'ha lanciato, e così via): non vanno aspettati."""
    miei, p = set(), os.getpid()
    while p > 1 and str(p) not in miei:
        miei.add(str(p))
        try:
            p = int(subprocess.run(["ps", "-o", "ppid=", "-p", str(p)], capture_output=True, text=True).stdout.strip() or 0)
        except (OSError, ValueError):
            break
    return miei


def in_attesa(nomi, pausa: int = 60) -> int:
    """Aspetta finché gira un processo che ha uno dei `nomi` nella riga di comando (un altro giro pesante sullo stesso
    Mac): questo lavoro cede sempre il passo. nomi: uno, o una lista. Ritorna i secondi aspettati."""
    aspettati = 0
    nomi = [n for n in ([nomi] if isinstance(nomi, str) else list(nomi or [])) if n]
    miei = _io_e_chi_mi_ha_lanciato()                 # il nome sta anche nel comando di chi ha lanciato questo giro
    while nomi:
        try:
            trovati = [q for n in nomi for q in subprocess.run(["pgrep", "-f", n], capture_output=True, text=True).stdout.split()]
        except OSError:
            break
        if not [q for q in trovati if q not in miei]:
            break
        time.sleep(pausa)
        aspettati += pausa
    return aspettati


def leggi_registro(percorso: Path | None = None) -> list[dict]:
    p = percorso or REGISTRO_PULITE
    if not p.is_file():
        return []
    with open(p, newline="") as f:
        return list(csv.DictReader(f, delimiter="\t"))


_SEGNO = "RIGA\t"           # la riga con cui il processo di un'asta consegna il suo esito a chi l'ha lanciato
TEMPO_ASTA = 3600
TENTATIVI = 2               # quante volte si prova un'asta il cui processo si ferma prima di consegnare la riga


def in_un_processo(asta: str, argomenti: list[str]) -> dict:
    """Prepara un'asta in un processo tutto suo e ritorna la riga del registro. Il lettore di Apple, sulle scritte a
    mano, legge la stessa immagine in modo diverso secondo che cosa ha letto prima nello stesso processo: con un
    processo per asta lo stesso allegato dà sempre lo stesso esito, in qualunque ordine e in qualunque elenco.
    Se il processo si ferma prima di consegnare la riga si riprova una volta; se si ferma ancora l'asta è «da
    guardare», mai «scartata» (Daniele, 02/01/2027): nessuno l'ha controllata, e una pianta buona non va persa per un
    arresto. Un'asta che non finisce in un'ora non si riprova (costerebbe un'altra ora): «da guardare» subito. In
    tutti e due i casi le sue immagini vengono tolte: senza la riga non sono state controllate fino in fondo."""
    riga = dict.fromkeys(CAMPI, "")
    riga.update(asta=str(asta), quando=time.strftime("%Y-%m-%d %H:%M"), esito="da guardare")
    perche = ""
    for _ in range(TENTATIVI):
        try:
            r = subprocess.run([sys.executable, str(Path(__file__).resolve()), "--una", str(asta)] + list(argomenti),
                               capture_output=True, text=True, timeout=TEMPO_ASTA)
        except subprocess.TimeoutExpired:
            perche = "errore: l'asta non è finita in un'ora"
            break
        except OSError as x:
            perche = "errore: " + type(x).__name__
            continue
        for linea in reversed(r.stdout.splitlines()):
            if linea.startswith(_SEGNO):
                try:
                    letta = json.loads(linea[len(_SEGNO):])
                except ValueError:
                    break
                return {k: letta.get(k, "") for k in CAMPI}
        perche = "errore: il processo dell'asta si è fermato prima dell'esito, %d volte (codice %s)" % (TENTATIVI, r.returncode)
    argomenti = list(argomenti)
    uscita = Path(argomenti[argomenti.index("--uscita") + 1]) if "--uscita" in argomenti[:-1] else USCITA
    _togli_vecchie(asta, uscita)
    riga["motivo"] = perche + ": va guardata a mano"
    return riga


def main(argv: list[str]) -> int:
    uscita, rifai, aste, tutte, comuni, indicazioni, aspetta, avvisi = USCITA, False, [], False, {}, None, [], None
    una, stesso, passati, decisioni = "", False, [], None
    arg = list(argv)
    while arg:
        a = arg.pop(0)
        if a == "--uscita":
            uscita = Path(arg.pop(0))
            passati += [a, str(uscita)]
        elif a == "--elenco":
            aste += [r.split("\t")[0].strip() for r in open(arg.pop(0)) if r.split("\t")[0].strip().isdigit()]
        elif a == "--tutte":
            tutte = True
        elif a == "--comuni":                         # file «numero<TAB>comune»: il nome del paese non fa scartare
            f = arg.pop(0)
            comuni = dict(r.rstrip("\n").split("\t")[:2] for r in open(f) if "\t" in r)
            passati += [a, f]
        elif a == "--avvisi":                         # file degli avvisi: immobili in vendita, piani, perizia
            avvisi = arg.pop(0)
            passati += [a, avvisi]
        elif a == "--aspetta":                        # prima di ogni asta aspetta che non giri nessun processo con questo nome
            aspetta.append(arg.pop(0))                # (si può ripetere: un nome per ogni lavoro a cui cedere il passo)
        elif a == "--indicazioni":                    # file delle indicazioni certe (se manca: quello in AstePulizia)
            indicazioni = arg.pop(0)
            passati += [a, indicazioni]
        elif a == "--decisioni":                      # le decisioni di Daniele su singole aste (se manca: il file accanto a questo)
            decisioni = arg.pop(0)
            passati += [a, decisioni]
        elif a == "--cerca-in-pdf":                   # stampa le pagine di un PDF (una perizia) che possono essere piante
            print(",".join(str(n) for n in pagine_con_pianta(Path(arg.pop(0)))))
            return 0
        elif a == "--rifai":
            rifai = True
        elif a == "--una":                            # (uso interno) un'asta sola, in questo processo: stampa la riga
            una = arg.pop(0)
        elif a == "--stesso-processo":                # tutte le aste in questo processo, come prima (per le prove)
            stesso = True
        elif a.isdigit():
            aste.append(a)
        else:
            print(__doc__)
            return 2
    if VIETATA in str(Path(uscita).resolve()):
        print("In «%s» entra solo quello che Daniele approva: scegli un'altra cartella." % VIETATA)
        return 2
    if una or stesso:
        registro = leggi_registro()
        indicazioni = leggi_indicazioni(indicazioni)
        avvisi = leggi_avvisi(avvisi)
        decisioni = leggi_decisioni(decisioni)
    if una:
        riga = prepara(una, registro, uscita, comune=comuni.get(una, "") or avvisi.get(una, {}).get("comune", ""),
                       indicazioni=indicazioni, avviso=avvisi.get(una), decisione=decisioni.get(una))
        print(_SEGNO + json.dumps(riga), flush=True)
        return 0
    if tutte:
        aste = sorted({r["asta"] for r in leggi_registro() if r["esito"] == "pulita"})
    if not aste:
        print(__doc__)
        return 2
    Path(uscita).mkdir(parents=True, exist_ok=True)
    reg = Path(uscita) / "registro_planimetrie_dossier.tsv"
    gia = set() if rifai else {r["asta"] for r in leggi_registro(reg)}
    nuovo = not reg.is_file()
    with open(reg, "a", newline="") as out:
        w = csv.DictWriter(out, CAMPI, delimiter="\t")
        if nuovo:
            w.writeheader()
        t0, fatte = time.time(), 0
        for a in aste:
            if a in gia:
                continue
            in_attesa(aspetta)
            if stesso:
                riga = prepara(a, registro, uscita, comune=comuni.get(a, "") or avvisi.get(a, {}).get("comune", ""),
                               indicazioni=indicazioni, avviso=avvisi.get(a), decisione=decisioni.get(a))
            else:
                riga = in_un_processo(a, passati)
            w.writerow(riga)
            out.flush()
            fatte += 1
            print("%s %s %s %s" % (time.strftime("%H:%M"), a, riga["esito"], riga["motivo"]), flush=True)
        print("fine: %d aste in %.0f s" % (fatte, time.time() - t0), flush=True)
    return 0


if __name__ == "__main__":
    codice = main(sys.argv[1:])
    if "--una" in sys.argv[1:]:
        # Il processo di un'asta ha consegnato la sua riga: si chiude subito, senza lo smontaggio di Python. Con lo
        # smontaggio un filo di Apple Vision, ancora vivo, libera un oggetto di Python a interprete già chiuso e il
        # processo si rompe (SIGILL, cinque rapporti di arresto tra l'1 e il 2 gennaio 2027, tutti dopo la riga).
        sys.stdout.flush()
        sys.stderr.flush()
        os._exit(codice)
    sys.exit(codice)
