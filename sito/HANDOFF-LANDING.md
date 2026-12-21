# Handoff: landing page AsteOnline Italia

> **Aggiornamento 16/11/2026:** "Salva la ricerca" e "Segui questa asta" sono stati tolti dal sito (il sito non promette avvisi via email). Ogni punto di dubbio porta a "Richiedi consulenza". Ribassi e scadenze torneranno come servizio "aste seguite" per utenti registrati (vedi `PIANO-RICERCHE-CLIENTI.md`, sezione 7). Le parti qui sotto che citano "Salva" e "Segui" sono superate.

Data: 14 novembre 2026
Da: chat di progettazione (Claude) → a: Claude Code
Committente: Daniele D'Aversa. Lingua di lavoro: **solo italiano**, in chat e nel sito.

---

## 1. Cos'è

Prototipo navigabile del sito pubblico di **AsteOnline Italia**: ricerca di aste giudiziarie immobiliari con dati dal Portale Vendite Pubbliche (PVP) e raccolta di contatti per il servizio di accompagnamento in asta.

Il sito ha tre obiettivi, in quest'ordine:
1. far trovare un'asta al visitatore (tre modi di ricerca);
2. dargli l'essenziale dell'immobile in una scheda chiara;
3. trasformarlo in contatto: "Segui/Salva ricerca" (contatto freddo, solo email) oppure "Richiedi consulenza" (contatto caldo, telefonata).

Anteprima online (versione di riferimento): https://claude.ai/artifact/9ypPeF69LkK6DJBb6H2oF2

## 2. File consegnati

```
asteonline-landing/
├── HANDOFF.md                 questo documento
├── index.html                 tutta la pagina (HTML + CSS + JS in un file, nessuna dipendenza)
└── assets/
    ├── logo-asteonline.svg        logo originale (blu #0C2A52 + archi rossi #E34B2F)
    ├── logo-asteonline-bianco.svg variante per fondi scuri
    └── team/
        ├── daniele-daversa.jpg    640×640, già compresse per il web
        ├── fabio-spalvieri.jpg
        └── alfonso-buono.jpg
```

Note tecniche sul file attuale:
- `index.html` si apre direttamente nel browser.
- Il logo è **incorporato inline** in un `<template id="logo-svg">` con `fill="currentColor"`, così prende il colore della fascia. Gli SVG in `assets/` sono le stesse forme, come file separati.
- Le tre foto sono **incorporate in base64** dentro `index.html`. In `assets/team/` ci sono le stesse immagini come file: primo intervento consigliato, sostituire i `data:` URI con i percorsi dei file.
- Le foto originali ad alta risoluzione (PNG quadrati 1254 px) sono su Google Drive: `00_CENTRO_PROGETTI_DANIELE/…/SITO_E_MARKETING/2026-11-12_BIO_E_FOTO_TEAM_SITO/`.
- Font: Google Fonts, Space Grotesk (titoli) e Inter (testo).

## 3. Struttura della pagina

Due "viste" nello stesso file, gestite con l'hash dell'URL:
- `#home` o nessun hash → home (`#vista-home`)
- `#scheda` → scheda asta di esempio (`#vista-scheda`)
- `#consulenza` (e `#asta/{id}/consulenza`) → scorre al modulo di richiesta; i vecchi `#confronto` e `#asta/{id}/confronto` funzionano ancora

### Home, dall'alto in basso
| Sezione | id | Contenuto |
|---|---|---|
| Intestazione | – | logo, menu (Cerca aste, Come funziona, Metodo C.A.S.A., Chi siamo, Domande), icona Chiaro/Scuro, pulsante "Richiedi consulenza". Sotto 820 px: menu a scomparsa con pulsante "Menu". |
| Ricerca | `#h-hero` | tre schede per intenzione: **Cerco un immobile** (zona, tipologia, "Offerta minima fino a…" + descrizione libera per la ricerca AI con esempi cliccabili), **Ho visto un annuncio** (link o testo dell'annuncio), **Conosco la procedura** (tribunale, numero/anno RGE, lotto, ID PVP). Sotto: tre contatori [N]. |
| I maggiori ribassi rispetto alla perizia | `#ribassi` | parte vuota; menu di provincia e comune (la scelta non si salva); riquadro «Come le scegliamo» sempre visibile; fino a 12 card ordinate per ribasso tra valore di stima e offerta minima. |
| Come funziona | `#come` | tre passi. |
| Metodo C.A.S.A. | `#metodo` | quattro card C / A / S / A (la "Agire" in rosso). |
| Chi ti segue | `#chi` | tre profili con foto quadrata, ruolo, primo paragrafo visibile, resto in `<details>` "Leggi tutta la bio". |
| Il libro | `#libro` | *Comprare in Asta con Metodo* + lead magnet *Il prezzo basso non basta*. Fuori dal menu principale, link nel piè di pagina. |
| Domande frequenti | `#faq` | cinque `<details>`. |
| Salva la ricerca | `#salva` | email + scelta avvisi (nuove aste, ribassi, scadenze). Link secondario a "Richiedi consulenza". |
| Piè di pagina | – | ragione sociale [da inserire], fonte dati PVP, link libro, Privacy, Cookie. |

### Card d'asta (home)
Offerta minima in evidenza, prezzo base sotto, tipologia e comune, data · tribunale · RGE, due etichette di stato, **un solo pulsante principale** "Apri la scheda" + link piccolo "Richiedi consulenza".

### Scheda asta (`#scheda`)
Percorso (breadcrumb), etichette (Ribassata, n° tentativo, tipologia), titolo, galleria foto, poi due colonne:
- **principale**: In sintesi (occupazione, difformità, superficie, vani + "Fonte: perizia del [data]"); Dati della vendita; Storico della vendita (tentativi precedenti e % di ribasso); Descrizione; **Analisi AsteOnline** (riquadro con blocchi sfocati e lucchetto: è la leva per il contatto); Documenti ufficiali (solo link al PVP);
- **laterale**: offerta minima, data e giorni mancanti, "Richiedi consulenza", "Segui questa asta" (interruttore), modulo **Richiedi consulenza su questa asta** (nome, un recapito, consenso privacy).

## 4. Palette e stile (palette "Ardesia", scelta da Daniele)

| Nome | Hex | Uso |
|---|---|---|
| Blu logo | `#0C2A52` | fasce scure, testo su chiaro, pulsanti secondari |
| Navy profondo | `#071A33` | sfondo del tema Scuro |
| Blu card scuro | `#12355F` | card, riquadri e campi nel tema Scuro |
| Bianco | `#FFFFFF` | fasce chiare, **tutte le card** |
| Perla | `#ECEEF1` | fasce chiare alternate |
| Rosso logo | `#E34B2F` | solo nel logo e nei focus |
| Rosso pulsante | `#C73A22` | pulsanti principali (testo bianco), accenti su fondo chiaro |
| Grigio bordi | `#D9DDE3` | unico grigio di servizio per bordi |

Testo secondario: `#44546B` su chiaro, `#CDD3DC` su scuro.
Colori di stato (fuori palette per scelta, servono a segnalare): verde `#E3F2E8`/`#1D5B33` (Libero, nessuna difformità), rosso chiaro `#FBE5E0`/`#8A2A1C` (Occupato, difformità segnalate), giallo `#FFF1D6`/`#6B4A0B` (da verificare).

**Regole**:
- Nel tema Chiaro il contrasto tra fasce viene dall'alternanza tra blu navy e neutri; nel tema Scuro tra il navy profondo `#071A33` e il navy `#0C2A52`.
- Mai due fasce scure attaccate nel tema Chiaro.
- Sulle fasce scure gli accenti sono **bianchi**, non rosa o salmone. Il rosso solo su pulsanti ed etichette a fondo pieno.

### Chiaro / Scuro (dal 7/12/2026 niente più grafite)
Ogni fascia ha `data-day` (tema Chiaro) e `data-night` (tema Scuro): sono nomi interni, il cliente vede solo «Chiaro» e «Scuro».
Lo script applica la classe `t-blu | t-notte | t-bianco | t-perla` e, nel tema Scuro, la classe `scuro` sul body. Le classi impostano le variabili CSS (`--ink`, `--muted`, `--line`, `--link`, `--chip`…).
La scelta si ricorda in `localStorage` (`aoi-tema`).

- **Chiaro**:
  - sfondo bianco/perla;
  - le sezioni scure (intestazione, fasce, metodo, consulenza, analisi) in blu navy `#0C2A52`.
- **Scuro**: tutta la pagina in blu.
  - sfondo `#071A33`;
  - sezioni e fasce `#0C2A52`;
  - card, riquadri e campi del modulo `#12355F`;
  - testi chiari: `#F2F5FA`, secondari `#C3CEDD`;
  - link e accenti nelle card in rosso chiaro `#FF9A85`;
  - contrasto almeno AA.

| Sezione | Chiaro | Scuro |
|---|---|---|
| Intestazione | blu | blu |
| Ricerca | bianco | navy profondo |
| Maggiori ribassi | blu | blu |
| Come funziona | perla | navy profondo |
| Metodo | blu | blu |
| Chi ti segue | bianco | navy profondo |
| Libro | blu | blu |
| FAQ | perla | navy profondo |
| Risultati | perla | navy profondo |
| Scheda (fondo) | perla | navy profondo |
| Analisi AsteOnline | blu | blu |
| Modulo consulenza | blu | blu |
| Fascia «Non hai trovato…» | blu | blu |
| Piè di pagina | perla | navy profondo |

`theme-color` è `#0C2A52` in entrambi i temi, come la barra in alto. L'interruttore è una piccola icona (luna/sole): «Passa allo sfondo scuro» / «Passa allo sfondo chiaro».
I file collegati hanno il numero di versione (`styles.css?v=AAAAMMGG`, `app.js?v=AAAAMMGG`): va aggiornato a ogni modifica, così i browser non usano la copia vecchia.

## 5. Decisioni prese con Daniele (non rimettere in discussione)

- **Copertura nazionale**: tutta Italia, tutti i tribunali. Le limitazioni attuali (province di Roma, Viterbo, Rieti) valgono solo per la fase di test, non pubblica. Nessuna frase di copertura limitata nel sito.
- **Ricerca in primo piano**, nessun volto in apertura. Il libro sta sotto, come elemento di autorevolezza.
- **Etichette**: "Libero" resta "Libero" quando la perizia lo dice. Per gli abusi si usano forme prudenti: "Nessuna difformità in perizia" / "Difformità segnalate" / "Difformità da verificare". Un dato non trovato dal motore non deve mai diventare verde.
- **Informazioni parziali**: la scheda mostra i dati essenziali; costo complessivo, criticità, valore di mercato e strategia di offerta restano nell'Analisi, che si sblocca con la consulenza.
- **Documenti**: si linka il PVP. I PDF salvati su Drive restano interni finché il legale non si esprime sulla ripubblicazione (dati personali dei debitori).
- **Contatti**: "Richiedi consulenza" (non "Prenota una call") porta a una richiamata. **La prima consulenza è sempre gratuita** (dal 15/11/2026 la parola «consulenza» sostituisce «confronto» in tutto il sito). Tempi: "Ti ricontatteremo nel più breve tempo possibile" (niente ore precise). "Salva la ricerca" e "Segui" sono percorsi separati, solo email.
- **Budget**: il filtro è sull'**offerta minima**, scritto in chiaro. Il costo complessivo dell'operazione resta nella consulenza.
- **I maggiori ribassi rispetto alla perizia** (dal 21/12/2026, al posto della vecchia sezione per provincia): un solo criterio, il ribasso percentuale tra valore di stima e offerta minima; solo aste con entrambi i valori, offerta minima sotto la stima e termine per le offerte non scaduto; al massimo 12.
- **Servizio di accompagnamento** (testo FAQ): dalla ricerca e selezione dell'immobile alla compilazione della domanda, supporto in asta, post vendita fino alla consegna delle chiavi.
- **Casa 30**: questo è il nome corretto, fondata nel 2014.
- **Bio**: approvate da Fabio Spalvieri e Alfonso Buono. La bio di Daniele è la sua versione del 12/11 (vedi sezione 7).

## 6. Stato: cosa funziona e cosa è finto

Funziona (solo lato browser):
- cambio scheda di ricerca, esempi che riempiono il campo AI;
- scelta provincia che aggiorna il titolo;
- navigazione home ↔ scheda via hash;
- Chiaro/Scuro con memoria;
- menu mobile;
- "Segui questa asta" come interruttore;
- validazione dei moduli (email valida, recapito, consenso privacy).

È finto (anteprima):
- le **ricerche** non interrogano nulla: mostrano un avviso e portano alle tre card d'esempio;
- i **moduli** non inviano dati: mostrano un messaggio "Anteprima del sito…";
- **tutti i dati d'asta** sono segnaposto tra `[parentesi quadre]`;
- i link "Scopri il libro su Amazon" e "Scarica gratis…" puntano a `#libro`;
- Privacy e Cookie sono testo senza pagina.

## 7. Cose da correggere o da completare

Priorità alta:
1. **Sostituire le foto base64** con i file in `assets/team/` (e il logo inline, se si preferisce, con gli SVG).
2. **Bio di Daniele: tre frasi da far rivedere al legale** prima di andare online. Suonano come promesse:
   - "operazioni immobiliari profittevoli";
   - "in maniera semplice e sicura per ogni cliente";
   - "un protocollo sperimentato e validato negli anni".
   Daniele ha scelto di tenerle per ora: non cambiarle senza il suo via libera.
3. **Informativa privacy e consenso** dei moduli: testo provvisorio, va allineato a quello del legale (lavoro GDPR in corso).
4. **Piè di pagina**: fatto (6/12): «Casa Enza S.r.l. · P.IVA 02436090563». La fascia «Non hai trovato quello che cerchi?» è blu navy nei temi Chiaro e Scuro.

Da completare:
5. Copertina vera del libro nella sezione `#libro` (ora è un riquadro segnaposto).
6. Criterio della sezione dei ribassi: deciso il 21/12/2026 (ribasso tra valore di stima e offerta minima).
7. Schermate mancanti, chieste dal collaboratore che ha revisionato il prototipo:
   - **risultati di ricerca** (lista + filtri + ordinamento);
   - **annuncio non riconosciuto** (quando il motore non trova una corrispondenza certa);
   - **conferma della richiesta di contatto** (cosa succede dopo, tempi, cosa aspettarsi);
   - **ricerca senza risultati**.
8. Pagine Privacy e Cookie, banner cookie.
9. Misurazione delle conversioni (Segui, Salva ricerca, Richiedi consulenza), utile per le campagne Meta.

## 8. Collegamento al motore dati (passo successivo)

Il motore di raccolta PVP esiste già (progetto separato su GitHub):
- gira ogni notte su GitHub Actions verso le 03:30;
- salva le aste in **Supabase** (tabelle per aste, storico vendite, `variazioni`, `esecuzioni`) e i documenti su Google Drive.

Corrispondenze da realizzare:
- card e scheda ← tabella aste;
- "Storico della vendita" ← storico + `variazioni`;
- badge Nuova / Ribassata / In scadenza ← `variazioni` e data vendita;
- "Dati aggiornati il…" ← ultima riga `ok` di `esecuzioni`.

Ancora da fare lato motore:
- **estrazione dalla perizia** di superficie, vani, camere, occupazione e difformità (con fonte e data). Serve sia alla scheda sia alla ricerca AI;
- ricerca AI: interpretare la descrizione libera e restituire anche il motivo della corrispondenza ("ha 3 camere e l'offerta minima rientra nel budget");
- "Ho visto un annuncio": estrarre dal link o dal testo tribunale, RGE, indirizzo e prezzo, poi confrontarli con il database. Molti portali bloccano la lettura automatica, quindi va gestito anche il testo incollato.

## 9. Indicazioni per lavorare in Claude Code

- Rispondere a Daniele **sempre in italiano**, in modo semplice: non è uno sviluppatore.
- Mantenere palette, regole delle fasce e decisioni della sezione 5.
- Prima mossa suggerita: separare `index.html` in `index.html` + `styles.css` + `app.js` e sostituire le immagini incorporate, senza cambiare l'aspetto. Poi verificare a 390 px (smartphone) e a 1280 px che non ci sia scorrimento orizzontale.
- Riferimenti di ispirazione indicati da Daniele: asteflorio.it (dati e ricerca AI), aglasteimmobiliari.it, valeriopisano.eu/metodo.
