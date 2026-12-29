# Interruttore C: foto dai PDF di foto (Daniele, 29/12/2026)

Spento. Si accende solo dopo la fase A, con l'ok di Daniele, in questo ordine:

1. migrazione `0036_estrazione_pdf_foto.sql` (interruttore spento, indice su `allegati.sha256`);
2. registrazione dei PDF già archiviati: `npx tsx src/foto/fonti-foto-registra.ts` conta e basta, con `--scrivi` registra
   (è una scrittura nel database);
3. programma di Apple Vision per gli ambienti:
   `swiftc -O -sdk /Library/Developer/CommandLineTools/SDKs/MacOSX15.5.sdk scripts/controllo-foto/estrazione/stanze.swift -o ~/Library/Application\ Support/AsteControlloFoto/bin/stanze`;
4. launchd `it.asteonline.estrazione-foto.plist` (04:30, prima della correzione delle 05:15);
5. accensione: `update pvp_config set valore = '"accesa"' where chiave = 'estrazione_pdf_foto';`

Il giro estrae solo quando la coda della fase A è vuota, solo per aste senza foto online e senza foto PVP. Prima le case
con la vendita entro il 28/2. Per ogni asta:

- **lotto**: le foto entrano solo se il lotto è certo, cioè se il nome del file dice il lotto, se è un lotto unico,
  se la procedura ha un solo lotto e il file è solo in quell'asta, oppure se le didascalie delle pagine nominano il lotto
  (entrano solo quelle pagine). Altrimenti vanno «da guardare» e restano fuori dal controllo e dal sito;
- **scelta**: niente scarti, doppioni, case di confronto né pagine di altri lotti. Al massimo 12 foto: prima un esterno,
  poi un ambiente diverso alla volta (Apple Vision), da pagine lontane tra loro. Documenti e mappe solo se non resta altro;
- **controllo**: le foto entrano in `immagini` come foto PVP «da_controllare» e le corregge la fase A con la v4, con tutte
  le regole: Google mai, planimetrie e mappe fuori, visi, targhe e cognomi coperti. Online va solo la copia approvata,
  quando il controllo dell'asta è finito.

Prova senza scritture (database in sola lettura, niente Drive):
`npx tsx src/foto/estrazione-giro.ts --prova --aste 4658328,4653270 --uscita <cartella>`, poi
`scripts/controllo-foto/correzione/prova_v4.sh <cartella> <tetto>`.
