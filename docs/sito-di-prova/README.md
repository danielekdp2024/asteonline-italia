# Sito di prova: i due file di impostazioni PHP

Sul sito di prova (aoi-prova.it) i moduli funzionano solo se sul server ci sono due file che **non stanno nel repo**,
perché contengono valori riservati. Si creano una volta sola, a mano, dal pannello Aruba dell'account di **prova**.

| File da creare sul server | Modello da copiare | Serve a |
|---|---|---|
| `impostazioni-coda.php` | `impostazioni-coda.modello.php` | «Analizza un annuncio», pagamento, iscrizione, disiscrizione |
| `impostazioni-consulenza.php` | `impostazioni-consulenza.modello.php` | «Richiedi consulenza» |

## Come si fa

1. Pannello Aruba dell'account di prova → **File Manager** → cartella `www.aoi-prova.it`.
2. **Nuovo file**, con il nome esatto della prima colonna.
3. Incolla il testo del modello e sostituisci le scritte in maiuscolo tra `<<` e `>>` con i valori indicati nel modello.
   Le virgolette semplici attorno ai valori restano.
4. Salva. Ripeti per il secondo file.

## Regole

- I valori veri si scrivono **solo sul server di prova**: non nei modelli, non su Drive, non in una mail.
- La riga `'ambiente' => 'prova'` non si cambia: un file copiato dal sito vero viene rifiutato.
- I valori di Supabase sono quelli del progetto **aoi-prova**, mai quelli del progetto vero. Se si sbaglia, il database
  rifiuta la richiesta e non salva nulla.
- La chiave giusta è «anon public». La chiave «service_role» non va mai su un sito.
- Il workflow «Sito di prova» non carica, non modifica e non cancella questi due file.

## Come si vede se funzionano

Finché i file mancano, o un valore è sbagliato, le pagine si aprono ma i moduli rispondono con un errore
(«le impostazioni sono di un altro ambiente o incomplete»). Con i file giusti, «Analizza un annuncio» risponde
«Richiesta ricevuta».
