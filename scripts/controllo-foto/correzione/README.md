# Correzione automatica delle foto (regole foto di Daniele, 28/12/2026)

Ogni foto PVP acquisita viene controllata e corretta in automatico sul Mac mini. **Va online solo quando è
«approvata»**, e va online la copia corretta. L'originale resta nell'archivio interno e non si modifica mai.

## Percorso di una foto
1. **Arrivo**: la foto nasce «da_controllare» (migrazione 0035) e così resta fuori dal sito.
2. **Controllo con Haiku** (`controllo_v4.mts`): marchi dei portali, visi, targhe, nomi, immagini Google, pagine con più foto.
3. **Rilevatori locali** (`rilevatori.py`, gratis, sempre la stessa risposta; Daniele, 30/12 sera). Girano su ogni
   foto prima della correzione e sul DOPO, perché il controllo con l'AI non dà sempre la stessa risposta
   (4647914/9453):
   - visi con Apple Vision;
   - targhe con l'OCR del Mac e con il rilevatore YOLO di open-image-models (`yolo-v9-t-640-license-plate-end2end`,
     ONNX, solo CPU, a riquadri di 640 px, soglia 0,35);
   - la scritta «È vietata la riproduzione in qualsiasi forma» con l'OCR.

   Quello che trovano si corregge anche se Haiku non l'ha segnalato. Se sul DOPO trovano ancora qualcosa, la foto va
   «da guardare»; una targa del rilevatore dentro una zona già sfocata non conta. Anche **ogni targa che Haiku vede si
   sfoca**, anche se la dà non leggibile. YuNet resta solo sul veicolo indicato da Haiku.

   Installazione nel venv di AstePulizia: `pip install "open-image-models[onnx]==0.6.0"`; il modello (circa 8 MB) si
   scarica al primo uso in `~/.cache/open-image-models/`. Licenza: MIT per il codice e i modelli pubblicati dal
   progetto; l'architettura YOLOv9 originale è GPL-3.0, ma qui il modello si usa solo sul Mac, senza distribuirlo.

   **Visi** (scelte di Daniele del 30/12):
   - si sfoca ogni persona vera con il viso visibile, anche piccolo o dato «non riconoscibile»;
   - si sfoca il viso che il primo controllo, il ricontrollo o il ritaglio ingrandito (`zoom_v4.mts`) danno
     «riconoscibile», e quello su cui il controllo resta in dubbio: **nel dubbio si sfoca**.

   Restano come sono:
   - solo le persone di spalle o con il viso già coperto;
   - quadri, statue e TV, quando il controllo ne è sicuro.

   La sfocatura copre il viso trovato da Apple Vision o, se manca, un riquadro ragionevole attorno alla testa. Se il
   viso è già sfocato **in quel tentativo** (il suo riquadro cade su una zona sfocata, registrata in `zone_visi`), il
   ricontrollo è solo in dubbio e Vision non trova più un viso, la foto si approva. Un viso in dubbio dove non si è
   sfocato niente resta un problema: il tentativo seguente lo sfoca.

   I marchi fermano la foto solo se si legge ancora una lettera o un pezzo di scritta, o se si riconosce il logo.
   Aloni e macchie senza lettere vanno bene.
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

## Due interruttori (nascono SPENTI)
Le foto già presenti nel sito non si toccano (Daniele, 29/12/2026): per questo i lavori sono due, con due righe di
`pvp_config`, e li accende solo Daniele, uno alla volta.
- **A, `correzione_foto_nuove`**: corregge le foto già scaricate delle aste che non hanno foto online. La coda è fatta
  prima di appartamenti con la vendita più vicina, poi il resto, terreni per ultimi. Le aste con foto online, lette
  dall'indice pubblico del sito, restano fuori. Il mattino si pubblicano le approvate; il ripasso non parte.
- **B, `ripasso_gallerie`**: corregge e rifà le gallerie già online, prima quelle di `ELENCHI_ASTE_PRIMA`: le 57 con
  immagini Google, le 6 del 28/12 e le 82 della notte del 29/12. Serve un ok a parte.

Comandi:

    update pvp_config set valore = '"accesa"' where chiave = 'correzione_foto_nuove';   -- A
    update pvp_config set valore = '"accesa"' where chiave = 'ripasso_gallerie';        -- B, solo con l'ok a parte

Per spegnere si usa `'"spenta"'`. Con A e B spenti, né il giro del Mac né l'esportazione del mattino fanno nulla.
Senza accendere nulla, `npx tsx src/foto/correzione-giro.ts --prova 20` fa un lotto di prova come con solo A, senza
scrivere né su Drive né nel database.

## Tetti di spesa e regole per spendere meno (Daniele, 29/12/2026 sera)
Sono variabili del `.env` del Mac:
- `FOTO_CORREZIONE_TETTO_GIORNO`: predefinito 6 $;
- `FOTO_CORREZIONE_TETTO_MESE`: predefinito 50 $ per mese di calendario. Sostituisce il vecchio tetto totale
  (`FOTO_CORREZIONE_TETTO_TOTALE` non si usa più);
- `FOTO_CORREZIONE_BATCH`: predefinito 1. I controlli e i ricontrolli di Haiku passano per la Message Batches API,
  che costa la metà. Un lotto finisce di solito in pochi minuti. Con 0 si torna alle chiamate singole.
- Lotti che non si perdono (punto 3 del 29/12 sera): l'id di ogni lotto va subito in
  `~/Library/Application Support/AsteControlloFoto/giro/lotti_batch.json`. Se il lotto supera
  `FOTO_BATCH_ATTESA_MAX_MIN` (predefinito 360) o lo stato non si legge, non si annulla: il giro si ferma, le foto restano
  «da controllare» e il giro dopo riprende quel lotto. La spesa si registra una volta sola, quando il lotto è finito, e gli
  esiti si riusano per impronta del file (byte della foto più regole): la stessa foto non si paga due volte. Gli esiti
  salvati valgono 90 giorni. Codice in `lotti_batch.mts`, prove in `test/lotti-batch.test.ts`.
- Caso raro: un lotto che non è più leggibile in modo definitivo (non esiste più, 404/410, o esiti scaduti) esce dal
  registro, l'avviso con l'id va in `giro/lotti_batch_persi.jsonl` e nel resoconto del giorno, e le sue foto tornano in
  coda. Con gli errori di rete o del server il lotto resta e si riprova al giro dopo.

Il conto è in `~/Library/Application Support/AsteControlloFoto/giro/spesa_totale.json`, per giorno e per mese. A tetto
raggiunto il giro si ferma e lo scrive nel resoconto.

Quante foto si controllano:
- 8 per asta, più 4 di riserva. Una foto di riserva si controlla solo al posto di una delle prime che è da guardare o
  esclusa;
- terreni e box: 3, più 1 di riserva. La loro galleria nuova ha al massimo 3 foto;
- le aste con il termine delle offerte entro 3 giorni non entrano in coda (senza termine vale la data della vendita).

Le gallerie già online non cambiano: valgono le regole del 29/12.

## Installazione sul Mac mini (dopo l'ok alla PR e alla migrazione)
1. Compilare lo strumento di Apple Vision:
   `swiftc scripts/controllo-foto/correzione/persone.swift -o "$HOME/Library/Application Support/AsteControlloFoto/persone"`.
   C'è già dalla prova del 28/12.
2. Servono i modelli in `~/Library/Application Support/AsteControlloFoto/modelli` e LaMa in `AstePulizia/lama`, con
   i loro venv. Ci sono già dalla prova.
3. `cp scripts/controllo-foto/correzione/it.asteonline.correzione-foto*.plist ~/Library/LaunchAgents/`, poi
   `launchctl load` su tutti e due.
4. Accendere l'interruttore A (`correzione_foto_nuove`) solo dopo che Daniele ha tolto `SITO_SENZA_FOTO`
   (scelta del 29/12 sera: mai A acceso con `SITO_SENZA_FOTO` a «true»). B resta spento fino all'ok a parte.
5. **Togliere la variabile `SITO_SENZA_FOTO`** del repository, se è impostata: altrimenti né il giro notturno né
   quello del mattino caricano le foto approvate.

## Tornare indietro
- Spegnere A (e B, se acceso). Il giro del Mac e l'esportazione del mattino si fermano subito.
- Togliere le colonne con `supabase/indietro/0035_stato_foto_indietro.sql`. Il sito non pubblica comunque foto non
  controllate, perché l'esportazione vede che le colonne mancano e non prepara foto nuove. Le copie corrette restano
  su Drive, gli originali non sono mai stati toccati.
