# AsteOnline Italia — motore di raccolta PVP

Ogni notte alle 03:30 raccoglie le aste del **Portale delle Vendite Pubbliche** (pvp.giustizia.it),
le salva in un database **Supabase** e archivia tutti i documenti (avviso, ordinanza, perizia,
planimetrie, foto) sul tuo **Google Drive**. Gira su **GitHub Actions**, quindi il Mac può restare spento.

Zone: **tutta Italia, una regione alla volta** (solo immobili). Le regioni sono in `config/regioni.json`:
- `pubblicate`: raccolte e sul sito (dal 03/12/2026: Lazio);
- `inCaricamento`: si raccoglie, ma sul sito entra solo a caricamento completo;
- `coda`: le prossime, in ordine di numero di aste sul PVP (conteggio del 03/12/2026: circa 22.400 aste future in Italia).

## Ciclo regione per regione

Dopo ogni raccolta il passo **Avanzamento regioni** (`npm run avanza`, `scripts/avanzamento.ts`):
1. se non restano aste nuove da scaricare, confronta l'elenco del PVP della regione in caricamento con il
   database; se manca al massimo l'1% (aste pubblicate nel frattempo) la regione va tra le `pubblicate`,
   parte la prima della `coda` e `config/regioni.json` cambia (dal 17/12/2026 il giro non scrive più su main: il file nuovo arriva come segnalazione e si salva con una PR);
2. finché c'è arretrato, o è appena iniziata una regione nuova, avvia subito un'altra raccolta
   (solo con il repository pubblico: per quelli privati GitHub concede pochi minuti al mese);
3. apre una **segnalazione GitHub (arriva via email)** per: regione pubblicata, confronto con buchi,
   caricamento fermo (4 raccolte senza aste nuove), database oltre l'80% (`DB_LIMITE_MB`, variabile del
   repository: 500 per Supabase Free, 8192 per Pro), tutta Italia completata.

Durante il caricamento ogni raccolta scarica aste nuove per al massimo `MINUTI_NUOVE` (default 210)
minuti: il resto del tempo resta al ricontrollo delle aste già note. Schede e foto della regione in
caricamento si caricano sul sito un po' alla volta, ma l'elenco e la ricerca le mostrano solo quando la
regione è pubblicata. Il sito è un lavoro separato del workflow, con il suo tempo massimo; se il
caricamento si interrompe riparte da dove era arrivato (manifest parziale ogni 1000 file).

`npm run avanza -- --solo-confronto` stampa il confronto della regione in caricamento senza cambiare nulla.

---

## Configurazione iniziale (una volta sola)

### 1. Supabase (il database)

1. Vai su <https://supabase.com> → **Start your project** → accedi (va bene con GitHub).
2. **New project**
   - Name: `asteonline-italia`
   - Database password: clic su *Generate*, poi **copiala e salvala** (servirà subito)
   - Region: **Central EU (Frankfurt)**
   - Piano: **Free** (basta: i documenti vanno su Drive, non qui)
3. In alto clicca **Connect** → **Direct** → Connection Method **Session pooler** → copia la stringa *URI*,
   sostituisci `[YOUR-PASSWORD]` con la password del punto 2 e mettila in `.env` come `DATABASE_URL`.
   Se la password contiene caratteri speciali (`@ # / % :`) vanno codificati (es. `@` → `%40`).
4. Installa lo schema del database:
   ```bash
   npm run db:migra
   ```
   Lo stesso comando applica in futuro le nuove modifiche allo schema (`supabase/migrations/`).

### 2. Google Drive (archivio dei documenti)

1. Vai su <https://console.cloud.google.com> con l'account Google del Drive da 2 TB.
2. In alto: **Seleziona progetto → Nuovo progetto** → nome `asteonline-italia` → **Crea**.
3. Menu ☰ → **API e servizi → Libreria** → cerca **Google Drive API** → **Abilita**.
4. **API e servizi → Schermata consenso OAuth** (può chiamarsi "Google Auth Platform"):
   - Tipo utente: **Esterno** → nome app `AsteOnline Italia`, la tua email come supporto e contatto
   - Ambiti: non serve aggiungerne (l'app usa solo `drive.file`)
   - Poi **Pubblico → Pubblica app → In produzione**. ⚠️ Importante: in modalità "Test" Google fa
     scadere l'autorizzazione dopo 7 giorni e la raccolta notturna si fermerebbe.
     Non serve la verifica di Google: al primo accesso vedrai "app non verificata" →
     *Avanzate* → *Vai ad AsteOnline Italia (non sicura)*. È la tua app, è normale.
5. **API e servizi → Credenziali → Crea credenziali → ID client OAuth**
   - Tipo di applicazione: **App desktop** → nome `raccolta` → **Crea**
   - Copia **ID client** e **Client secret** in `.env` (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`).
6. Nel terminale, dalla cartella del progetto:
   ```bash
   npm run drive:auth
   ```
   Si apre il browser: accedi e accetta. Il terminale stampa `GOOGLE_REFRESH_TOKEN=…` da copiare in `.env`.

L'app vede **solo i file che crea lei** (scope `drive.file`), non il resto del tuo Drive.
I documenti finiscono in `Il mio Drive/AsteOnline Italia/allegati/<provincia>/<n. annuncio>/`.
Spazio: circa 5 MB per asta, quindi circa 13–14 GB per il Lazio.

### 3. File .env e segreti di GitHub

```bash
cp .env.example .env
```
Poi compila i valori dei punti 1 e 2, e carica gli stessi valori come segreti del repository:
```bash
gh secret set -f .env
```

### 4. Prima raccolta

Non c'è una fase separata: ogni raccolta legge l'elenco completo delle aste future e scarica
quelle che mancano. La prima volta (o quando si aggiunge una provincia) sono tante e servono
molte ore; poi ogni notte solo le novità. Se GitHub interrompe l'esecuzione (limite di 5,5 ore),
la successiva riprende da dove si era fermata. Per avviarla subito senza aspettare le 03:30:
```bash
gh workflow run raccolta.yml
```

---

## Comandi

| Comando | Cosa fa |
|---|---|
| `npm run raccolta` | Raccolta completa (produzione: Supabase + Drive) |
| `npm run db:ambiente -- prova` | Si ferma se il database di `DATABASE_URL` non è dell'ambiente indicato (`prova` o `produzione`) |
| `npm run prova:riempi` | Riempie il database di PROVA con le aste del Lazio dai file pubblici del sito (solo nell'ambiente «prova») |
| `npm run raccolta -- --locale --limite 10` | Prova su 10 aste con database e documenti in locale (`.cache/`) |
| `npm run raccolta -- --solo-ricontrollo` | Solo l'aggiornamento delle aste già note |
| `npm run raccolta -- --solo-perizie --perizie 20` | Solo lettura delle perizie con l'AI, per 20 aste (nessuna richiesta al PVP) |
| `npm run raccolta -- --senza-perizie` | Raccolta senza la lettura delle perizie |
| `npm run raccolta -- --senza-abbinamenti` | Raccolta senza il confronto con le ricerche dei clienti |
| `npm run raccolta -- --leggi-aste 4632708,4632629` | Lettura a richiesta delle perizie di queste aste (anche box, terreni…) |
| `npm run verifica` | Confronta 5 aste a caso del database con il PVP |
| `npm run conta` | Conta le aste future per provincia nelle zone configurate (non scrive nulla) |
| `npm run discovery -- --test` | Simula un cambio degli indirizzi del PVP e verifica l'autocorrezione |
| `npm test` | Test automatici (normalizzazione e database su Postgres in memoria) |

## Cosa succede ogni notte

**Orizzonte: solo le aste future.** Ci interessano le aste finché c'è tempo per partecipare.
Passata la data di vendita, quell'esperimento esce dal nostro orizzonte e non si ricontrolla più
(resta nel database, ma non si aggiorna). Se il bene torna in vendita, il PVP pubblica un annuncio
nuovo che entra come un'asta nuova.

1. **Indirizzi del PVP**: li ritrova da solo se sono cambiati.
2. **Aste rimaste a metà** (solo future): completa i documenti non ancora archiviati.
3. **Lettura dell'elenco del PVP**: per ogni regione scorre l'elenco delle aste con vendita da oggi
   in poi (100 per richiesta: per tutta Italia bastano poche centinaia di richieste). Confrontandolo
   col database scopre:
   - le **aste nuove** → scarica scheda, storico del lotto e documenti;
   - le **aste cambiate** (prezzo, offerta minima, data) → riapre la scheda;
   - le **aste sparite** dall'elenco → riapre la scheda (rimossa, sospesa…).

   Gli annunci senza provincia nell'elenco che si rivelano fuori zona vengono ricordati
   (`pvp_config`, chiave `fuori_zona`) e non si riscaricano più.
4. **Rete di sicurezza**: la scheda di ogni asta futura si riapre comunque almeno una volta a
   settimana (`GIORNI_TRA_CONTROLLI` in `config/zone.ts`), per cogliere documenti aggiunti o sospensioni.
   Le variazioni finiscono nella tabella `variazioni`.
5. **Caratteristiche dalle perizie (AI)**: per ogni asta futura non ancora letta **di abitazioni,
   negozi o uffici** (regole in `config/perizie.ts`), il motore riprende
   le perizie da Google Drive (nessuna richiesta al PVP) e le fa leggere a Claude (modello Haiku),
   che compila una scheda fissa: camere, bagni, metri quadri, piano, ascensore, stato di occupazione,
   abusi e costo per sanarli, spese condominiali insolute, anno, classe energetica, stato di
   manutenzione, pertinenze e una sintesi. Finisce nella tabella `caratteristiche` (le colonne
   principali servono alla ricerca, la scheda completa è nel campo `dati`).
   - Le perizie con testo vero si mandano come testo; quelle scansionate o con testo illeggibile
     come PDF, che Claude legge come immagine.
   - Se la perizia descrive più lotti, Claude usa numero di lotto, prezzo e indirizzo dell'annuncio
     per trovare quello giusto; se non ci riesce l'esito è `lotto_non_trovato`.
   - **Cosa si legge in automatico**: lotti con un'abitazione (anche con box, cantina o magazzino nello
     stesso lotto), negozi e uffici. **Solo a richiesta** (`--leggi-aste`): box, posti auto, cantine e
     magazzini da soli, capannoni, terreni (anche edificabili), alberghi, e i negozi/uffici di procedure
     con più di 5 lotti commerciali (centri commerciali). Ogni lotto si valuta da solo.
   - Per perizia si intende l'allegato PERIZ, ma anche STIMA e gli allegati con "perizia", "stima" o
     "CTU" nel nome.
   - **Tetto per asta**: prima di spendere si contano i token (gratis); oltre 90.000 la perizia si
     accorcia (prime pagine + pagine che citano il lotto), perché oltre ~100.000 il prezzo quintuplica.
   - Si legge una volta per asta (di nuovo solo se arriva una perizia nuova). Costo misurato
     (12/11/2026): circa 0,4 centesimi di dollaro per asta.
   - **Limite di spesa**: se l'account Anthropic raggiunge il limite mensile (o finisce il credito) la
     lettura si ferma senza errori, la raccolta continua e su GitHub si apre una segnalazione (Issue,
     che arriva via email). Riprende da sola quando il limite si libera.
   - Serve la chiave `ANTHROPIC_API_KEY` (in `.env` e nei segreti di GitHub): senza, la fase viene saltata.
6. **Abbinamenti con le ricerche dei clienti**: tutte le ricerche attive (tabella `ricerche`) si
   confrontano con le aste in corso; le aste compatibili finiscono in `abbinamenti`, quelle con
   dati di perizia mancanti o locate come "da verificare". Proposte e scarti già fatti non si
   toccano. Dura pochi millisecondi per ricerca; un errore qui non ferma la raccolta né il sito
   (resta scritto nel registro). Si salta con `--senza-abbinamenti` e nelle prove `--locale`.
7. **Registro**: inizio, fine, numeri ed eventuali errori finiscono nella tabella `esecuzioni`.

Rispetto del portale:
- una richiesta alla volta, almeno 2 secondi tra due richieste più una pausa casuale;
- ritentativi dopo 5, 15 e 45 secondi;
- **stop dopo 3 errori consecutivi**.

## Se la raccolta si ferma

**Come te ne accorgi.** GitHub ti manda un'**email** quando un'esecuzione fallisce: arriva all'indirizzo
del tuo account GitHub. Controlla che in GitHub → Settings → Notifications → **Actions** sia attivo
"Send notifications for failed workflows only".

**Dove guardare.** Repository su GitHub → **Actions** → l'esecuzione in rosso → passo "Raccolta":
l'ultima riga spiega il motivo.

| Messaggio | Cosa significa | Cosa fare |
|---|---|---|
| `3 errori consecutivi dal PVP` | Il PVP è giù o lento | Niente: riprova la notte dopo da solo. Se dura più giorni, controlla che pvp.giustizia.it funzioni |
| `Lo schema del PVP è cambiato` | Il PVP ha modificato i dati | Aggiornare `src/pvp/schemi.ts`: apri una sessione con Claude e incolla il messaggio |
| `Discovery PVP: non trovo l'URL di bo-ms` | Il PVP ha cambiato il sito | Come sopra |
| `invalid_grant` (Google) | Autorizzazione Drive scaduta o revocata | Riesegui `npm run drive:auth` e aggiorna il segreto `GOOGLE_REFRESH_TOKEN` |
| `Google Drive quasi pieno` | Meno di 2 GB liberi | Libera spazio |
| errori di connessione al database | Password cambiata o progetto Supabase in pausa | Aggiorna `DATABASE_URL`, oppure riattiva il progetto su supabase.com |

**I dati sono al sicuro.** Ogni asta viene salvata in un'unica transazione e diventa "completa"
solo quando tutti i suoi documenti sono su Drive. Un'interruzione non lascia dati a metà:
l'esecuzione successiva riprende da lì.

## Sito di prova

Un hosting separato (account Aruba a parte) dove provare il sito prima di pubblicarlo. Ha i suoi valori, con gli stessi
nomi della produzione, nell'ambiente **prova** di GitHub (Settings → Environments → prova):

| Tipo | Nome | Cosa |
|---|---|---|
| variabile | `AMBIENTE` | `prova` |
| variabile | `FTP_CARTELLA` | cartella del sito di prova sul suo spazio FTP |
| variabile | `SITO_URL` | indirizzo del sito di prova, con `https://` e senza barra finale |
| variabile | `PROVA_UTENTE` | nome utente per entrare nel sito di prova |
| variabile | `HTPASSWD_PERCORSO` | percorso completo sul server del file `.htpasswd` |
| segreto | `FTP_HOST`, `FTP_UTENTE`, `FTP_PASSWORD` | accesso FTP dell'account di prova |
| segreto | `DATABASE_URL` | database del progetto Supabase di prova |
| segreto | `PROVA_PASSWORD` | password per entrare nel sito di prova (almeno 12 caratteri) |

- **Si pubblica solo dal ramo `prova`**, mai da main: workflow «Sito di prova» (`.github/workflows/prova.yml`), che parte
  quando il ramo `prova` cambia oppure a mano scegliendo quel ramo.
- **Nessun valore di ripiego.** Se un valore manca il lavoro si ferma con il suo nome. Attenzione: se nell'ambiente
  manca un segreto o una variabile, GitHub passa quello con lo stesso nome a livello di repository. Per questo il
  lavoro controlla anche la destinazione: lo spazio FTP non deve contenere la cartella del sito vero e il database
  deve dichiararsi «prova» (tabella `ambiente`, migrazione 0026).
- **Password e noindex.** Il workflow scrive `.htaccess` e `.htpasswd`, li carica per primi e verifica che il sito
  risponda 401 prima di caricare le pagine. Ogni pagina ha il meta `noindex` e il server manda `X-Robots-Tag: noindex`.
- **PHP.** Sul sito di prova le impostazioni caricate a mano (`impostazioni-coda.php`, `impostazioni-consulenza.php`)
  devono contenere `'ambiente' => 'prova'` e i valori del progetto Supabase di prova: un file copiato dalla produzione
  viene rifiutato dal PHP, e una chiamata arrivata al database sbagliato viene rifiutata dal database.
- **Database.** A ogni pubblicazione il workflow applica al database di prova le migrazioni mancanti. Un database
  vuoto viene dichiarato «prova»; uno che dichiara «produzione» non viene toccato.
- **Aste di prova.** A ogni pubblicazione il workflow riempie il database di prova con le aste del Lazio prese dai
  file **pubblici** del sito vero (`dati/indice.json` e 50 schede `dati/aste/<numero>.json`), poi esporta i dati sul
  sito di prova, senza foto. Nessun dato arriva dal database vero: il lavoro non lo conosce. Occupazione e difformità
  non entrano; richieste, crediti, pagamenti e iscritti non vengono toccati. Scrive solo se il database si dichiara
  «prova» (`npm run prova:riempi`, `src/sito/riempi-prova.ts`).
- **Impostazioni PHP di prova.** I due modelli con i segnaposto e le istruzioni sono in `docs/sito-di-prova/`.
- **Pagina del fornitore e memoria del fornitore (28/12/2026).** Nella cartella dell'hosting restano i file di Aruba
  (`index.php` «Sito in costruzione»): non si cancellano, e `.htaccess` dice al server di aprire `index.html`
  (`DirectoryIndex`). Dopo aver caricato la protezione il lavoro chiede al sito fino a 6 volte, a 30 secondi di
  distanza, prima di fermarsi per il 401 mancante: la cache di Aruba (HiSpeed Cache, da tenere spenta) può mostrare
  per qualche minuto la pagina vecchia.
- **Verifica finale** (`npm run prova:verifica`, ultimo passo): con la password si aprono la nostra pagina, una pagina
  interna, un'immagine, l'indice e una scheda; subito dopo, senza password, devono rispondere 401. Poi conta le aste
  del Lazio nell'indice e le schede complete. L'esito è nel riepilogo del lavoro su GitHub.

## Aggiungere una provincia

Apri `config/zone.ts` e aggiungi il nome della provincia nella regione giusta, per esempio:
```ts
{ regione: "Lazio", province: ["Viterbo", "Roma", "Rieti", "Latina"] },
{ regione: "Toscana", province: ["Grosseto"] },
```
- Per tutta una regione: `province: "*"`.
- Per tutta Italia: `TUTTA_ITALIA = true`.

Non serve altro: alla raccolta successiva il motore trova nell'elenco le aste della nuova provincia
e le scarica. Anche la memoria degli annunci "fuori zona" si azzera da sola.

## Note tecniche sul PVP

- I codici nei percorsi (es. `ric-496b258c-986a1b71`) cambiano a ogni rilascio del PVP. Il programma
  li ricava così: pagina pubblica → URL di `bo-ms` → `bo-ms/fe-config/lista-annunci`, che contiene
  tutti gli altri. Se una chiamata risponde 404, rifà la discovery e ritenta.
- Il PVP **non filtra per provincia né per data**: si filtra per regione e poi lato nostro.
- Corpo della ricerca (catturato dal sito):
  `{"tipoLotto":"IMMOBILI","flagRicerca":1,"nazione":"Italia","regione":"Lazio","localita":"Viterbo"}`
- Le foto arrivano come allegati (JPG o PDF): finiscono sia in `allegati` sia, se sono immagini, in `immagini`.
