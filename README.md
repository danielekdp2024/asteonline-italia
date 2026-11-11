# AsteOnline Italia — motore di raccolta PVP

Ogni notte alle 03:30 raccoglie le aste del **Portale delle Vendite Pubbliche** (pvp.giustizia.it),
le salva in un database **Supabase** e archivia tutti i documenti (avviso, ordinanza, perizia,
planimetrie, foto) sul tuo **Google Drive**. Gira su **GitHub Actions**, quindi il Mac può restare spento.

Zone attuali: tutto il **Lazio** — Roma, Viterbo, Rieti, Latina, Frosinone (circa 2.700 aste attive).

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

La prima raccolta (backfill) scarica circa 2.000 aste e 12.000 documenti, con una richiesta ogni
2–3 secondi: servono molte ore. **È già stata fatta sul Mac il 10/11/2026** (2.051 aste: Roma 1.599,
Viterbo 303, Rieti 149). Quando è finita senza aste saltate, nella tabella `pvp_config` compare la
riga `backfill:Lazio` (con l'elenco delle province coperte): da lì in poi ogni notte si cercano solo le pubblicazioni nuove.

Se una notte GitHub la interrompe (limite di 5,5 ore), la raccolta riprende da dove si era fermata.
Per avviarla subito senza aspettare le 03:30:
```bash
gh workflow run raccolta.yml
```

---

## Comandi

| Comando | Cosa fa |
|---|---|
| `npm run raccolta` | Raccolta completa (produzione: Supabase + Drive) |
| `npm run raccolta -- --locale --limite 10` | Prova su 10 aste con database e documenti in locale (`.cache/`) |
| `npm run raccolta -- --solo-ricontrollo` | Solo l'aggiornamento delle aste già note |
| `npm run verifica` | Confronta 5 aste a caso del database con il PVP |
| `npm run conta` | Conta le aste attive per provincia nelle zone configurate (non scrive nulla) |
| `npm run discovery -- --test` | Simula un cambio degli indirizzi del PVP e verifica l'autocorrezione |
| `npm test` | Test automatici (normalizzazione e database su Postgres in memoria) |

## Cosa succede ogni notte

1. **Indirizzi del PVP**: li ritrova da solo se sono cambiati.
2. **Aste rimaste a metà**: completa i documenti non ancora archiviati.
3. **Nuove aste**: legge gli annunci per data di pubblicazione e si ferma appena ritrova quelli già noti.
   Per ognuna salva la scheda, lo storico del lotto e tutti i documenti.
   Gli annunci senza provincia nell'elenco del PVP che si rivelano fuori zona vengono ricordati
   (`pvp_config`, chiave `fuori_zona`) e non si riscaricano più.
4. **Ricontrollo "smart"**:
   - ogni notte le aste con vendita entro ±30 giorni (o passata da meno di 30 giorni);
   - una volta a settimana quelle più lontane.

   Registra le variazioni (prezzo, data, rinvio, deserta, aggiudicata, revocata, rimossa) nella tabella `variazioni`.
5. **Registro**: inizio, fine, numeri ed eventuali errori finiscono nella tabella `esecuzioni`.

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

## Aggiungere una provincia

Apri `config/zone.ts` e aggiungi il nome della provincia nella regione giusta, per esempio:
```ts
{ regione: "Lazio", province: ["Viterbo", "Roma", "Rieti", "Latina"] },
{ regione: "Toscana", province: ["Grosseto"] },
```
- Per tutta una regione: `province: "*"`.
- Per tutta Italia: `TUTTA_ITALIA = true`.

Non serve altro: alla raccolta successiva il motore si accorge che le province sono cambiate e rifà
da solo la raccolta iniziale della regione, recuperando anche le aste già pubblicate (quelle già nel
database non si riscaricano). Anche la memoria degli annunci "fuori zona" si azzera da sola.

## Note tecniche sul PVP

- I codici nei percorsi (es. `ric-496b258c-986a1b71`) cambiano a ogni rilascio del PVP. Il programma
  li ricava così: pagina pubblica → URL di `bo-ms` → `bo-ms/fe-config/lista-annunci`, che contiene
  tutti gli altri. Se una chiamata risponde 404, rifà la discovery e ritenta.
- Il PVP **non filtra per provincia né per data**: si filtra per regione e poi lato nostro.
- Corpo della ricerca (catturato dal sito):
  `{"tipoLotto":"IMMOBILI","flagRicerca":1,"nazione":"Italia","regione":"Lazio","localita":"Viterbo"}`
- Le foto arrivano come allegati (JPG o PDF): finiscono sia in `allegati` sia, se sono immagini, in `immagini`.
