# Controllo automatico delle foto (lavoro, non nella catena)

Programmi della prova sulle foto PVP (dicembre 2026). Non sono collegati alla catena e non vanno online.
Si tengono qui perché la cartella temporanea della sessione (/private/tmp) si svuota quando il Mac si spegne: il 28/12 è successo.

- `visione.mts`: controllo con il modello Claude, per esempio Haiku.
  - Uso: `npx tsx scripts/controllo-foto/visione.mts <rif.json> <out.jsonl> [quante] [modello]`, con le variabili `ISTRUZIONI=2` e `LATO=1568`.
  - **Usa la chiave API: va lanciato solo con l'ok di Daniele.**
- `valuta_visione.py`: confronta le risposte del modello con gli esiti della V3.
- `locale/`: controllo gratuito sul Mac con Apple Vision, già dentro macOS, senza chiamate API.
  - `vis.swift`: persone, sulla foto intera e divisa in 4 parti; testo; rotazione.
  - `txt.swift`: testo sulle 4 parti.
  - `valuta_locale.py`: confronto con la V3.
  - Si compila con: `swiftc -O -sdk /Library/Developer/CommandLineTools/SDKs/MacOSX15.5.sdk vis.swift -o vis`
- `prova-25-aste/`: gli script della prova V1–V3 (scelta, classificazione, fogli, prima foto).
  - Sono stati ricostruiti il 28/12 dal registro della sessione dopo la perdita della cartella temporanea.
  - Leggono e scrivono nella cartella di lavoro (out/, classifica3.json…). I percorsi vanno adattati prima di rilanciarli.

I risultati stanno su Drive: 00_CENTRO_PROGETTI_DANIELE/01_PROGETTI/14_SAAS_ASTE_IMMOBILIARI/03_LAVORI_IN_CORSO/2026-12-27_PROVA_FOTO_PVP_25_ASTE_V3
