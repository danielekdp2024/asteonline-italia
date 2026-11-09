# Asta Online Italia — motore di raccolta PVP

Raccoglie ogni notte le aste del **Portale delle Vendite Pubbliche** (pvp.giustizia.it), le salva
in un database **Supabase** e archivia i PDF (avviso, ordinanza, perizia, foto) sul tuo **Google Drive**.

> Stato: fase 1 in costruzione. Pronti: discovery degli endpoint, elenco, dettaglio, normalizzazione,
> schema del database (collaudato). In arrivo: orchestratore notturno, GitHub Actions, test finale.

---

## Configurazione iniziale (una volta sola)

### 1. Supabase (il database)

1. Vai su <https://supabase.com> → **Start your project** → accedi con GitHub o con la tua email.
2. **New project**
   - Name: `asta-online-italia`
   - Database password: generane una e salvala nel tuo gestore password
   - Region: **Central EU (Frankfurt)**
   - Piano: **Free** (basta: i PDF vanno su Drive, non qui)
3. Quando il progetto è pronto: **SQL Editor** → **New query** → incolla tutto il contenuto di
   `supabase/migrations/0001_schema.sql` → **Run**. Deve rispondere "Success".
4. **Project Settings → API**: copia
   - `Project URL` → in `.env` come `SUPABASE_URL`
   - `service_role` (sezione *Project API keys*, clic su *Reveal*) → `SUPABASE_SERVICE_ROLE_KEY`

   ⚠️ La `service_role` è una chiave di amministrazione: non va mai condivisa né messa su git.

> Il piano gratuito mette in pausa il progetto dopo 7 giorni senza attività. Con la raccolta
> notturna è sempre attivo.

### 2. Google Drive (archivio dei PDF)

1. Vai su <https://console.cloud.google.com> con l'account Google su cui vuoi i file.
2. In alto: **Seleziona progetto → Nuovo progetto** → nome `asta-online-italia` → **Crea**.
3. Menu ☰ → **API e servizi → Libreria** → cerca **Google Drive API** → **Abilita**.
4. **API e servizi → Schermata consenso OAuth** (o "Google Auth Platform"):
   - Tipo utente: **Esterno** → nome app `Asta Online Italia`, la tua email come supporto e contatto
   - Ambiti: non serve aggiungerne (l'app usa solo `drive.file`)
   - Utenti di prova: aggiungi la tua email
   - Poi **Pubblica app → In produzione**. ⚠️ Questo passaggio è importante: in modalità "Test" Google
     fa scadere l'autorizzazione dopo 7 giorni e la raccolta notturna si fermerebbe.
     Per uso personale non serve la verifica di Google: al primo accesso vedrai l'avviso
     "app non verificata" → *Avanzate* → *Vai ad Asta Online Italia*.
5. **API e servizi → Credenziali → Crea credenziali → ID client OAuth**
   - Tipo di applicazione: **App desktop** → nome `raccolta`
   - Copia **ID client** e **Client secret** in `.env` (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`).
6. Nel terminale, dalla cartella del progetto:
   ```bash
   npm run drive:auth
   ```
   Si apre il browser: accedi, accetta. Il terminale stampa `GOOGLE_REFRESH_TOKEN=…` da copiare in `.env`.

L'app vede **solo i file che crea lei** (scope `drive.file`), non il resto del tuo Drive.
Spazio: per Viterbo, Roma e Rieti servono circa 8–15 GB (stima), ampiamente nei limiti del piano
Google One da 2 TB in uso. Il motore controlla comunque lo spazio libero prima di caricare.

### 3. File .env

```bash
cp .env.example .env
```
Poi compila i valori dei punti 1 e 2.

---

## Comandi

| Comando | Cosa fa |
|---|---|
| `npm run discovery` | Trova gli indirizzi attuali delle API del PVP e li salva in cache |
| `npm run discovery -- --test` | Simula codici scaduti e verifica che il programma si autocorregga |
| `npm run conta` | Conta le aste attive per provincia nelle zone configurate (non scrive nulla) |
| `npm test` | Test automatici (normalizzazione e database su Postgres in memoria) |

## Aggiungere una provincia

Apri `config/zone.ts` e aggiungi il nome della provincia nella regione giusta, per esempio:
```ts
{ regione: "Lazio", province: ["Viterbo", "Roma", "Rieti", "Latina"] },
{ regione: "Toscana", province: ["Grosseto"] },
```
Per tutta una regione usa `province: "*"`; per tutta Italia metti `TUTTA_ITALIA = true`.
Alla prima esecuzione successiva il motore recupera anche le aste già pubblicate in quelle zone.

## Come funziona il PVP (note tecniche)

- I codici nei percorsi (es. `ric-496b258c-986a1b71`) cambiano a ogni rilascio del PVP. Il programma
  li ricava a ogni esecuzione: pagina pubblica → URL di `bo-ms` → `bo-ms/fe-config/lista-annunci`,
  che contiene tutti gli altri. Se una chiamata risponde 404, rifà la discovery e ritenta.
- Il PVP **non filtra per provincia né per data**: si filtra per regione e poi lato nostro.
- Rispetto del portale: una richiesta alla volta, almeno 2 secondi tra due richieste più una pausa
  casuale, ritentativi a 5/15/45 secondi, stop dopo 3 errori consecutivi.
