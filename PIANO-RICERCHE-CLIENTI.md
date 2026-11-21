# AsteOnline Italia — Fase 2: ricerche dei clienti

> Piano scritto il 15/11/2026, **approvato da Daniele il 15/11/2026** con le decisioni della sezione 6.
> Si appoggia sul motore di raccolta già in funzione (README): stesso progetto Supabase,
> stesse tabelle `aste` e `caratteristiche`, nessun dato duplicato.

---

## 1. Cosa fa l'app

1. **Schede clienti**: anagrafica, contatti, consenso privacy, note, chi lo segue (Daniele / Alfonso).
2. **Ricerche salvate**: ogni cliente può avere più ricerche ("trilocale a Viterbo sotto 120.000 €",
   "negozio a Roma Nord libero").
3. **Abbinamenti automatici**: ogni notte, dopo la raccolta, il motore confronta le aste nuove o
   cambiate con tutte le ricerche attive e scrive gli abbinamenti. Lo stesso confronto parte
   subito quando una ricerca viene creata o modificata (così si vedono le aste già presenti).
4. **Scheda cliente → aste compatibili**: elenco da valutare, con stato
   `nuova → proposta al cliente → scartata` (e motivo dello scarto).
5. **Bozza email al cliente**: con le aste scelte l'app prepara il testo (dati oggettivi:
   comune, tipologia, mq, prezzo base, offerta minima, data asta, link PVP). Si rivede e si invia.
6. **Area clienti**: il cliente entra con la sua email, vede le sue ricerche e **solo le aste che
   gli abbiamo proposto**, può chiedere di modificare i criteri o chiedere informazioni su un'asta.

Coerente con la linea già decisa per il sito: **verso il cliente solo dati oggettivi**, nessuna
valutazione automatica (comparabili, prezzo di rivendita). Gli abbinamenti sono una scrematura,
la proposta resta una scelta umana.

---

## 2. Criteri di ricerca

| Criterio | Campo usato | Note |
|---|---|---|
| Zona | `sigla_provincia`, `cod_comune` | elenco di province e/o comuni |
| Zona a raggio (facoltativa) | `lat`, `lon` | "entro 15 km da Viterbo" |
| Categoria | `categoria` | residenziale, commerciale, box, terreni, industriale |
| Prezzo massimo | `offerta_minima` (default) o `prezzo_base` | da scegliere per ricerca |
| Prezzo minimo | idem | utile per investitori |
| Mq minimi / massimi | `caratteristiche.mq` | solo aste con perizia letta |
| Camere, bagni minimi | `caratteristiche.camere`, `bagni` | idem |
| Ascensore obbligatorio | `caratteristiche.ascensore` | idem |
| Escludi abusi | `caratteristiche.abusi` | idem |
| Piano minimo / massimo | `caratteristiche.piano` | oggi testo libero ("terra", "2°", "rialzato"): va normalizzato in numero |
| Data asta entro / non prima di | `data_ora_vendita` | per lasciare tempo a visita e offerta |

**Rimandati a un passo successivo** (le perizie oggi non li estraggono, serve ampliare la lettura AI):
giardino, box o posto auto inclusi, contratto di locazione opponibile.

**Stato di occupazione: attenzione.** Il campo letto dalle perizie descrive la situazione
*fisica* (libero, occupato dal debitore, locato, occupato senza titolo). Per l'aggiudicatario conta
quella *giuridica*: senza un contratto opponibile alla procedura l'immobile è da considerare libero,
anche se occupato dal debitore. Il filtro proposto quindi è
**"escludi locati con contratto opponibile"**, non "solo liberi" (che scarterebbe aste buone).
**Deciso:** il database oggi non sa se un contratto è opponibile, quindi per ora gli immobili
"locato" compaiono come **"da verificare"**; il filtro vero arriva quando la lettura delle perizie
estrarrà anche l'opponibilità.

**Aste senza perizia letta** (box, terreni, capannoni, perizie illeggibili): per i criteri che
dipendono dalla perizia (mq, camere…) l'asta compare come "da verificare" invece di essere scartata.

---

## 3. Database (nuova migrazione `0005_clienti.sql`)

```sql
create table profili (            -- chi accede: staff o cliente (collegato a Supabase Auth)
  id uuid primary key references auth.users on delete cascade,
  ruolo text not null check (ruolo in ('staff','cliente')),
  nome text
);

create table clienti (
  id bigserial primary key,
  utente_id uuid references auth.users,      -- null finché non ha accesso all'area clienti
  nome text not null, cognome text, email text, telefono text,
  tipo text check (tipo in ('privato','investitore')),
  seguito_da uuid references profili,
  consenso_privacy timestamptz, note text,
  creato_il timestamptz default now()
);

create table ricerche (
  id bigserial primary key,
  cliente_id bigint not null references clienti on delete cascade,
  nome text not null,
  attiva boolean default true,
  province text[], comuni int[],
  centro_lat double precision, centro_lon double precision, raggio_km int,
  categorie text[],
  campo_prezzo text default 'offerta_minima' check (campo_prezzo in ('offerta_minima','prezzo_base')),
  prezzo_min numeric(14,2), prezzo_max numeric(14,2),
  mq_min int, mq_max int, camere_min int, bagni_min int,
  ascensore boolean, escludi_abusi boolean default false, escludi_locati boolean default false,
  giorni_minimi_all_asta int default 10,
  creato_il timestamptz default now(), aggiornato_il timestamptz default now()
);

create table abbinamenti (
  ricerca_id bigint references ricerche on delete cascade,
  id_annuncio bigint references aste on delete cascade,
  completo boolean not null,                 -- false = "da verificare" (manca la perizia)
  stato text default 'nuova' check (stato in ('nuova','proposta','scartata')),
  motivo_scarto text, proposta_il timestamptz,
  trovato_il timestamptz default now(),
  primary key (ricerca_id, id_annuncio)
);

create table email_clienti (
  id bigserial primary key,
  cliente_id bigint references clienti on delete cascade,
  oggetto text, testo text, aste bigint[],
  stato text default 'bozza' check (stato in ('bozza','inviata')),
  inviata_il timestamptz, creato_il timestamptz default now()
);
```

> **Costruito il 15/11/2026** (`supabase/migrations/0005_clienti.sql`, branch `fase2/abbinamenti`), con queste
> aggiunte rispetto allo schema qui sopra: `ricerche.piano_min`, `piano_max`, `data_asta_entro`;
> `abbinamenti.da_verificare` (i motivi: prezzo, mq, camere, bagni, piano, ascensore, abusi, locato);
> `caratteristiche.piano_num` (il piano in numero, calcolato da `piano_numero(piano)`);
> `trova_abbinamenti_tutte(aste)` per il giro notturno. RLS accesa senza regole (accede solo il motore):
> le regole per staff e clienti sono scritte in fondo alla migrazione, da attivare ai passi 3 e 5.

Funzione SQL `trova_abbinamenti(ricerca_id)` che fa il confronto, usata sia dal motore di notte
sia dall'app quando si salva una ricerca. Nuova fase nel motore, dopo le perizie:
`5. Abbinamenti` (per le sole aste nuove o cambiate nella notte: pochi millisecondi).

**Sicurezza (Row Level Security):**
- staff: legge e scrive tutto;
- cliente: legge solo il proprio record, le proprie ricerche e gli abbinamenti con stato `proposta`;
  delle aste vede solo le colonne pubbliche (una vista `aste_pubbliche`, senza `raw_*`, senza
  custodi/delegati e codici fiscali).

---

## 4. Interfaccia

Pagine HTML + JavaScript con `supabase-js`, nessun server da mantenere: stesso stile del sito,
pubblicate sullo stesso hosting e dominio (`www.asteonlineitalia.it/gestione` e `/area-clienti`).

**Gestione (staff)**
- Clienti: elenco con ricerca, numero di aste nuove per cliente, scheda cliente.
- Scheda cliente: dati, ricerche (crea/modifica/disattiva), aste compatibili raggruppate per
  ricerca, pulsanti "Proponi" / "Scarta", "Prepara email".
- Email: bozza modificabile, poi **Invia** (o "Copia" per mandarla dalla tua casella).
- Cruscotto: nuove aste abbinate stanotte, per cliente.

**Area clienti**
- Accesso con link via email (niente password da ricordare).
- Le mie ricerche (lettura + "chiedi una modifica"), le aste proposte con scheda e link PVP,
  pulsante "Mi interessa / chiedi informazioni" che arriva allo staff.

---

## 5. Passi di costruzione

1. Migrazione `0005_clienti.sql` (le 0003 e 0004 esistono già) + normalizzazione del piano +
   funzione di abbinamento + test su Postgres in memoria (come gli altri test del progetto).
2. Fase "Abbinamenti" nel motore notturno. *(Fatto il 16/11: confronta tutte le aste in corso, non solo quelle cambiate nella notte — stesso costo, e coglie anche le perizie appena lette.)*
3. Area **gestione**: clienti, ricerche, aste compatibili, proponi/scarta. → Utilizzabile da subito. *(Costruita il 16/11 sul branch `fase2/gestione`: pagine in `sito/gestione/`, migrazione `0006_gestione_staff.sql` con le regole per lo staff, prova in locale con `npm run gestione:locale`. Per usarla davvero restano: applicare la 0006 a Supabase, creare gli utenti staff, compilare `sito/gestione/config.js`, aggiungere `gestione` ai file pubblicati — in quest'ordine: la 0006 prima di pubblicare.)*
4. Bozze email con pulsante "Copia" (invio dall'app più avanti, vedi decisione 3).
5. Area **clienti** con accesso via email e RLS; prova con un cliente di test.
6. Informativa privacy per i clienti (dati personali e preferenze di investimento: titolare **Casa Enza S.r.l.**, la società che detiene il marchio e l'attività di AsteOnlineItalia.it — corretto il 16/11/2026, prima era indicata Alfa Capital).

---

## 6. Decisioni prese (15/11/2026)

1. **Criteri**: la tabella del punto 2 va bene, con il piano aggiunto (da normalizzare in numero).
   Giardino, box/posto auto e contratto opponibile sono rimandati: servono nuovi campi nella
   lettura AI delle perizie. Fino ad allora i "locato" compaiono come "da verificare".
2. **Prezzo**: confronto di default sull'**offerta minima**; nella scheda si mostra sempre anche
   il prezzo base.
3. **Invio email**: all'inizio **solo bozza da copiare in Gmail**. L'invio dall'app con un
   indirizzo del dominio (es. ricerche@asteonlineitalia.it) si aggiunge quando i clienti
   saranno abbastanza da giustificarlo (richiede un servizio di invio e i DNS su Aruba).
4. **Sito**: già risolta. Il sito è nel repo, cartella `sito/`, pubblicato su Aruba
   (`www.asteonlineitalia.it`). Gestione e area clienti vanno in `/gestione` e `/area-clienti`
   sullo stesso dominio.
5. **Documenti**: nella prima versione il cliente **non apre i PDF da Drive**: vede i dati
   oggettivi e il link al PVP, dove la perizia è pubblica. Il passaggio per servire i PDF privati
   solo agli utenti autorizzati si valuta quando l'area clienti sarà in uso.

---

## 7. Decisioni del 16/11/2026 (cambiano le sezioni 1, 4 e 5)

1. **Niente "Salva la mia ricerca"**: il sito non promette di scrivere a nessuno. Chi vuole
   saperne di più chiede una consulenza; **ogni punto di dubbio porta a "Richiedi consulenza"**.
   Fatto sul sito il 16/11 (tolti il modulo, il pulsante "Segui questa asta" e le frasi sugli
   avvisi via email).
2. **Ribassi e aste in scadenza** non sono avvisi liberi: entrano in un servizio per **aste
   seguite**, cioè la possibilità di chiedere il monitoraggio di una zona o di una singola asta.
   Da progettare (database, gestione, poi front-end).
3. **Registrazione automatica**: il cliente si registra da solo con dati anagrafici, email e
   telefono, per accedere alla richiesta di consulenza o ai servizi per gli utenti registrati.
   Sostituisce "il cliente lo crea lo staff" (sezioni 1 e 4) e anticipa parte del passo 5
   (accesso e regole RLS per i clienti). Da progettare prima di pubblicare la gestione: le
   registrazioni su Supabase **non** vanno più disattivate.
4. **Privacy**: nome, contatti e preferenze di investimento sono dati personali; servono
   l'informativa per i clienti e l'aggiornamento della privacy del sito. **Titolare: Casa Enza S.r.l.**

---

## 8. Decisioni del 17–20/11/2026: i tre livelli di servizio

| Livello | Servizi |
|---|---|
| **Senza registrazione** | Ricerca delle aste, schede complete, link ai documenti sul PVP. Tutto libero, com'è oggi. |
| **Con registrazione, gratis** | Richiesta di contatto e prima consulenza; **analisi della perizia** (fino a 3); «Segui questa asta» (fino a 10); «Informami su una zona» (fino a 3); area personale. |
| **A pagamento** | **Mandato** di ricerca dell'immobile e accompagnamento in asta: 500 € alla firma, 3% di provvigione ad aggiudicazione. Bonifico dopo la firma, fuori dal sito. |

1. **Registrazione**: nome, cognome, email, **telefono obbligatorio** (serve per la consulenza
   telefonica), password; conferma dell'email con link. La consulenza si chiede **solo da registrati**.
2. **Consensi**: informativa privacy obbligatoria; comunicazioni commerciali da Casa Enza S.r.l.
   (AsteOnline Italia) con casella separata, ben in evidenza. Per il GDPR non può essere
   obbligatoria né già spuntata: da confermare con il legale.
3. **Aste e zone seguite**: quelle impostate dal cliente le vede il cliente; quelle impostate
   dallo staff per uso interno le vede solo lo staff. Le novità si vedono nell'area personale,
   nessun avviso via email.
4. **Analisi della perizia**: su richiesta del registrato. Bozza automatica dalla perizia, rivista
   da una persona prima di essere visibile. Quattro parti fisse: occupazione, difformità e abusi,
   come il perito è arrivato alla stima, vincoli e spese a carico dell'aggiudicatario. Solo ciò
   che dice la perizia, nessun giudizio sulla convenienza.
5. **Documenti**: restano sul PVP (decisione 5 della sezione 6).
6. **Ricerche** (tabella `ricerche`, abbinamenti notturni): le inserisce solo lo staff, per i
   clienti con mandato; il cliente vede le aste proposte.
7. **Ribassi e aste in scadenza**: sospese.

> **Base dati costruita il 20/11/2026** (`supabase/migrations/0007_area_clienti.sql`, branch
> `fase2/area-clienti`, non applicata a Supabase): tabelle `richieste`, `aste_seguite`,
> `zone_seguite`, `analisi_perizie`, `mandati`; nuovi campi di `clienti` per i consensi. Il cliente
> non accede mai alle tabelle: legge dalle viste `mio_profilo`, `mie_richieste`, `mie_aste_seguite`,
> `mie_zone_seguite`, `mie_analisi`, `mie_aste_proposte` e scrive con le funzioni
> `completa_registrazione`, `invia_richiesta`, `segui_asta`, `segui_zona`, `richiedi_analisi`.
> **Pagine costruite il 20/11/2026** (stesso branch): `sito/area/` (accesso, registrazione con
> conferma dell'email, password dimenticata, area personale) e pulsanti sulla landing —
> «Richiedi consulenza», «Segui questa asta», «Chiedi l'analisi della perizia», «Informami su
> questa zona» portano tutti a `area/?azione=…` e l'azione si completa dopo l'accesso. La landing
> non usa più `richiesta.php`. Prova in locale: `npm run gestione:locale`, poi `/area/` (le email
> di prova si leggono da `/prova/email`).
> **Parte dello staff costruita il 20/11/2026**: `sito/gestione/richieste.html` (voce «Richieste»
> nel menu) con consulenze e contatti da richiamare, analisi della perizia da scrivere e rendere
> pronte, mandati (proposto → firmato → acconto ricevuto → concluso). Viste `gestione_richieste`,
> `gestione_analisi`, `gestione_mandati` nella 0007.
> **Avviso allo staff costruito il 21/11/2026**: `sito/area/avviso.php` manda un'email allo staff
> per ogni richiesta (consulenza, contatto, cancellazione) e per ogni analisi chiesta. La pagina
> del cliente la chiama dopo aver salvato la richiesta; il PHP rilegge la richiesta dal database
> con l'accesso del cliente, spedisce una volta sola. Nell'email: numero, asta, nome e telefono
> del cliente se presenti (letti dal database) e collegamento alla pagina «Richieste». Se l'avviso non parte, la richiesta resta
> comunque nella pagina «Richieste». Test: `test/avviso.test.ts`.
> **Bozza automatica dell'analisi costruita il 21/11/2026**, in due parti. 1) Subito: la pagina
> «Richieste» compone una bozza dalla scheda che il motore ha già letto (`sito/gestione/bozza-analisi.js`),
> con promemoria «da ricavare dalla perizia» dove il dato manca; finché restano nel testo l'analisi
> non si può rendere pronta. 2) Di notte: nuova fase 4b del motore (`src/fasi/analisi.ts`,
> `src/perizie/analisi.ts`), che per ogni analisi richiesta rilegge perizia e integrazioni e scrive
> le quattro parti con i rimandi alle pagine più le note «da verificare» per lo staff, nella colonna
> `bozza`. Modello Claude Opus 5.5 (variabile `MODELLO_ANALISI`). Una sola lettura per asta anche
> con più clienti; tre tentativi se non riesce; si salta con `--senza-analisi`. Finché la 0007 non
> è sul database la fase non fa nulla. Il cliente non vede mai la bozza. Prova a mano su PDF veri:
> `scripts/prova-bozza-analisi.ts`. Provata il 21/11 sull'asta 4628045 (Aprilia): circa 15.000 token
> in ingresso e 4.500 in uscita.
>
> **Per andare online, in quest'ordine** (ogni passo con l'OK di Daniele): 1) migrazioni 0006 e
> 0007 su Supabase; 2) su Supabase: conferma dell'email accesa, indirizzo di ritorno
> `https://www.asteonlineitalia.it/…/area/`, testi delle email in italiano; 3) `config.js` con
> indirizzo e chiave pubblica, e gli stessi due valori in `impostazioni-consulenza.php` su Aruba
> (`supabase_url`, `supabase_chiave`: servono all'avviso allo staff); 4) `gestione` e `area` tra i file pubblicati (`src/sito/pubblica.ts`),
> via `richiesta.php`; 5) testi legali approvati e `privacy.html` aggiornata. **Non unire questo
> branch a `main` prima**: la landing rimanda a `area/`, che senza i passi 1–4 non funziona.
