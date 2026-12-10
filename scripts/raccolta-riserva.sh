#!/bin/zsh
# Avvio di riserva della raccolta notturna (Mac mini, ogni giorno alle 05:00 ora di Roma).
# GitHub a volte non avvia il cron delle 03:30 o lo avvia con ore di ritardo (10/12: asta 4672492 mancante).
#
# Due raccolte in parallelo non partono mai:
#  1. se su GitHub c'è già una raccolta in corso o in coda, qui non si avvia niente;
#  2. altrimenti si avvia il workflow con notturna=true: il programma (src/index.ts, --notturna) esce subito
#     se oggi c'è già stata una raccolta vera (almeno 200 richieste, #75) o se un'altra esecuzione è in corso;
#  3. il workflow ha concurrency raccolta-pvp senza annullamento: un avvio in più resta in coda, non in parallelo.
#
# Uso: raccolta-riserva.sh            → decide e, se serve, avvia
#      raccolta-riserva.sh --prova    → dice solo cosa farebbe
set -u
REPO=danielekdp2024/asteonline-italia
ora() { date "+%d/%m %H:%M:%S"; }
attive=$(gh run list -R $REPO -w raccolta.yml -L 20 --json status --jq '[.[] | select(.status=="in_progress" or .status=="queued" or .status=="waiting" or .status=="pending")] | length' 2>&1)
if ! [[ "$attive" =~ ^[0-9]+$ ]]; then echo "$(ora) ERRORE: non riesco a leggere le esecuzioni su GitHub: $attive"; exit 1; fi
if (( attive > 0 )); then echo "$(ora) raccolta già in corso o in coda su GitHub ($attive): non avvio niente"; exit 0; fi
if [[ "${1:-}" == "--prova" ]]; then echo "$(ora) PROVA: nessuna raccolta in corso, avvierei il workflow con notturna=true"; exit 0; fi
if gh workflow run raccolta.yml -R $REPO --ref main -f notturna=true; then
  echo "$(ora) avviato il workflow con notturna=true (parte davvero solo se oggi non c'è già stata una raccolta vera)"
else
  echo "$(ora) ERRORE: avvio del workflow non riuscito"; exit 1
fi
