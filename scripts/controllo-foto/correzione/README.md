# Correzione automatica delle foto (regole foto di Daniele, 28/12/2026)

Ogni foto PVP acquisita viene controllata e corretta in automatico sul Mac mini. **Va online solo quando è
«approvata»**, e va online la copia corretta. L'originale resta nell'archivio interno e non si modifica mai.

## Percorso di una foto
1. **Arrivo**: la foto nasce «da_controllare» (migrazione 0035) e così resta fuori dal sito.
2. **Controllo con Haiku** (`controllo_v4.mts`): marchi dei portali, visi, targhe, nomi, immagini Google, pagine con più foto.
3. **Secondo controllo dei visi** (`zoom_v4.mts`), sul ritaglio ingrandito. La domanda è «si vede un viso
   riconoscibile di una persona vera?». Giacche appese, cuscini, ombre e statue non contano. Nel dubbio non si sfoca.
4. **Correzione** (`correzione_v4.py`):
   - marchi: si cercano con i modelli dell'archivio, o se ne trovano i tratti per luce e colore, e si tolgono con LaMa;
   - visi: si copre **solo il viso** con una sfocatura, il corpo resta;
   - targhe e nomi: si sfocano;
   - pagine con più foto: si ritagliano e si raddrizzano.
5. **Ricontrollo** con Haiku, più due controlli in locale: la zona del marchio, ingrandita, si confronta PRIMA/DOPO, e
   si rifà la ricerca del modello del marchio.
6. **Secondo tentativo** con maschere più larghe, poi la **stessa foto pulita negli allegati PVP** (perizia).
7. Esito:
   - «approvata»: la copia corretta va su Drive, nella cartella «foto corrette»;
   - altrimenti «da_guardare» o «esclusa»: la foto non va online.

Le foto uguali si correggono una volta sola e il risultato si riusa.

## Orari
| ora | dove | che cosa |
|---|---|---|
| 05:15 | Mac mini (launchd, `it.asteonline.correzione-foto.plist`) | `src/foto/correzione-giro.ts`: lotti da 300 foto, in ordine: appartamenti con la vendita più vicina, poi il resto, terreni per ultimi. Non apre lotti nuovi dopo le 23:30 |
| 08:00 | GitHub (`sito-mattino.yml`) | rifà le gallerie già online le cui foto sono tutte controllate (ripasso), poi esporta e carica: le approvate escono la mattina stessa |
| 08:45 | Mac mini (`it.asteonline.correzione-foto-resoconto.plist`) | resoconto in `03_LAVORI_IN_CORSO/RESOCONTI_FOTO/` del Centro progetti |

Se il Mac è spento il giro non parte: le foto restano «da_controllare», fuori dal sito, fino al giorno dopo.

## Interruttore (nasce SPENTO)
È la riga `correzione_foto` di `pvp_config`. A interruttore spento, sia il giro del Mac sia l'esportazione del
mattino non fanno nulla. Lo accende solo Daniele:

    update pvp_config set valore = '"accesa"' where chiave = 'correzione_foto';

Per spegnerlo si usa `'"spenta"'`. Senza accenderlo, `npx tsx src/foto/correzione-giro.ts --prova 20` fa un lotto
di prova senza scrivere né su Drive né nel database.

## Tetti di spesa
Sono variabili del `.env` del Mac:
- `FOTO_CORREZIONE_TETTO_GIORNO`: predefinito 6 $;
- `FOTO_CORREZIONE_TETTO_TOTALE`: predefinito 50 $, il tetto approvato per il primo ripasso.

Il conto è in `~/Library/Application Support/AsteControlloFoto/giro/spesa_totale.json`. A tetto raggiunto il giro si
ferma e lo scrive nel resoconto.

## Installazione sul Mac mini (dopo l'ok alla PR e alla migrazione)
1. Compilare lo strumento di Apple Vision:
   `swiftc scripts/controllo-foto/correzione/persone.swift -o "$HOME/Library/Application Support/AsteControlloFoto/persone"`.
   C'è già dalla prova del 28/12.
2. Servono i modelli in `~/Library/Application Support/AsteControlloFoto/modelli` e LaMa in `AstePulizia/lama`, con
   i loro venv. Ci sono già dalla prova.
3. `cp scripts/controllo-foto/correzione/it.asteonline.correzione-foto*.plist ~/Library/LaunchAgents/`, poi
   `launchctl load` su tutti e due.
4. Accendere l'interruttore.
5. **Togliere la variabile `SITO_SENZA_FOTO`** del repository, se è impostata: altrimenti né il giro notturno né
   quello del mattino caricano le foto approvate.

## Tornare indietro
- Spegnere l'interruttore. Il giro del Mac e l'esportazione del mattino si fermano subito.
- Togliere le colonne con `supabase/indietro/0035_stato_foto_indietro.sql`. Il sito non pubblica comunque foto non
  controllate, perché l'esportazione vede che le colonne mancano e non prepara foto nuove. Le copie corrette restano
  su Drive, gli originali non sono mai stati toccati.
