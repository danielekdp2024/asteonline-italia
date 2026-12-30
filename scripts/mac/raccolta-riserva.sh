#!/bin/zsh
# Avvio di riserva della raccolta notturna (Mac mini). Copia installata:
#   ~/Library/Application Support/AsteServizio/raccolta-riserva.sh, lanciata da it.asteonline.raccolta-riserva (launchd).
# GitHub avvia il cron delle 02:30/03:30 con molte ore di ritardo (dal 10/12 anche 14-19 ore): in pratica la raccolta
# vera parte da qui.
#
# Due passaggi al giorno (Daniele 16/12: il 16/12 alle 05:00 il PVP non rispondeva e nessuno ha riprovato):
#   05:00  primo avvio: parte se su GitHub non c'è già una raccolta in corso o in coda;
#   08:00  secondo tentativo (--secondo-tentativo): parte SOLO se oggi la raccolta avviata da qui o a mano non è
#          riuscita (o non c'è stata). Se è riuscita, o è ancora in corso, non fa niente.
#
# Due raccolte in parallelo non partono mai:
#  1. se su GitHub c'è già una raccolta in corso o in coda, qui non si avvia niente;
#  2. il programma (src/index.ts, --notturna) esce subito se oggi c'è già stata una raccolta vera (almeno 200 richieste, #75)
#     o se un'altra esecuzione è in corso;
#  3. il workflow ha concurrency raccolta-pvp senza annullamento: un avvio in più resta in coda, non in parallelo.
# Se qui qualcosa non va (GitHub non risponde, avvio non riuscito) arriva una notifica sul Mac.
#
# Pianificazione sempre attiva (Daniele 17/12): GitHub spegne i workflow pianificati di un repository pubblico dopo 60 giorni
# senza attività nel repository, e un workflow spento non parte né all'orario né da qui. Prima lo evitava il giro, scrivendo
# ogni 30 giorni config/regioni.json su main; ora main accetta solo PR, quindi ci pensa questo script: a ogni passaggio legge
# lo stato dei workflow pianificati e, se uno è stato spento da GitHub per inattività («disabled_inactivity»), lo riaccende
# e avvisa. Così resta spento al massimo fino al passaggio successivo. L'elenco PIANIFICATI deve contenere ogni workflow
# con «schedule» (lo controlla una prova).
# Un workflow spento a mano (o in qualunque altro stato) NON si riaccende (Daniele 20/12): è una scelta di chi l'ha spento.
# Arriva solo l'avviso; se è la raccolta a essere spenta, da qui non si avvia niente.
#
# Uso: raccolta-riserva.sh [--secondo-tentativo] [--prova]   (--prova: dice solo cosa farebbe)
set -u
REPO=danielekdp2024/asteonline-italia
ora() { date "+%d/%m %H:%M:%S"; }
avvisa() { osascript -e "display notification \"$1\" with title \"Raccolta aste\"" >/dev/null 2>&1 || true; }
errore() { echo "$(ora) ERRORE: $1"; avvisa "$1"; exit 1; }
secondo=false; prova=false
for a in "$@"; do
  case "$a" in
    --secondo-tentativo) secondo=true ;;
    --prova) prova=true ;;
    *) errore "opzione sconosciuta: $a" ;;
  esac
done
# launchd non passa argomenti diversi per orario: dalle 07:00 in poi è il secondo tentativo
(( $(date +%-H) >= 7 )) && secondo=true

PIANIFICATI=(raccolta.yml pulizia-richieste.yml sito-mattino.yml)
raccolta_ferma=false
for w in $PIANIFICATI; do
  stato=$(gh api "repos/$REPO/actions/workflows/$w" --jq .state 2>&1)
  [[ "$stato" == "active" ]] && continue
  if [[ ! "$stato" =~ ^[a-z_]+$ ]]; then echo "$(ora) non riesco a leggere lo stato di $w: $stato"; continue; fi
  if [[ "$stato" != "disabled_inactivity" ]]; then
    echo "$(ora) $w è «$stato» (non spento da GitHub per inattività): non lo riaccendo"
    $prova || avvisa "Workflow $w spento su GitHub ($stato): non lo riaccendo, va riacceso a mano"
    [[ "$w" == "raccolta.yml" ]] && raccolta_ferma=true
    continue
  fi
  if $prova; then echo "$(ora) PROVA: $w è «$stato», lo riaccenderei"; continue; fi
  if gh api -X PUT "repos/$REPO/actions/workflows/$w/enable" >/dev/null 2>&1; then
    echo "$(ora) $w era spento ($stato): riacceso"; avvisa "Workflow $w riacceso su GitHub (era $stato)"
  else
    echo "$(ora) ERRORE: $w è spento ($stato) e non riesco a riaccenderlo"; avvisa "Workflow $w spento su GitHub ($stato): non riesco a riaccenderlo"
  fi
done
if $raccolta_ferma; then echo "$(ora) raccolta.yml non è attivo e non va riacceso da qui: non avvio niente"; exit 0; fi

attive=$(gh run list -R $REPO -w raccolta.yml -L 20 --json status --jq '[.[] | select(.status=="in_progress" or .status=="queued" or .status=="waiting" or .status=="pending")] | length' 2>&1)
[[ "$attive" =~ ^[0-9]+$ ]] || errore "non riesco a leggere le esecuzioni su GitHub: $attive"
if (( attive > 0 )); then echo "$(ora) raccolta già in corso o in coda su GitHub ($attive): non avvio niente"; exit 0; fi

if $secondo; then
  # Esito dell'ultima raccolta avviata oggi da qui o a mano (workflow_dispatch). I cron in ritardo («schedule») non contano:
  # partono quando la raccolta del giorno è già fatta e aggiornano solo il sito.
  mezzanotte=$(date -j -f "%Y-%m-%d %H:%M:%S" "$(date +%Y-%m-%d) 00:00:00" +%s)
  esito=$(gh run list -R $REPO -w raccolta.yml -e workflow_dispatch -L 20 --json createdAt,conclusion \
    --jq "[.[] | select((.createdAt | fromdateiso8601) >= $mezzanotte)] | sort_by(.createdAt) | last | if . == null then \"nessuna\" elif (.conclusion // \"\") == \"\" then \"in_corso\" else .conclusion end" 2>&1)
  [[ "$esito" =~ ^[a-z_]+$ ]] || errore "non riesco a leggere l'esito della raccolta di oggi: $esito"
  if [[ "$esito" == "success" ]]; then echo "$(ora) secondo tentativo: la raccolta di oggi è riuscita, non serve"; exit 0; fi
  if [[ "$esito" == "in_corso" ]]; then echo "$(ora) secondo tentativo: la raccolta di oggi è ancora in corso"; exit 0; fi
  echo "$(ora) secondo tentativo: esito della raccolta di oggi «$esito»: la riavvio"
fi

if $prova; then echo "$(ora) PROVA: avvierei il workflow con notturna=true"; exit 0; fi
if gh workflow run raccolta.yml -R $REPO --ref main -f notturna=true; then
  echo "$(ora) avviato il workflow con notturna=true (parte davvero solo se oggi non c'è già stata una raccolta vera)"
else
  errore "avvio del workflow non riuscito"
fi
