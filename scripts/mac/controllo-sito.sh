#!/bin/zsh
# Rapporto giornaliero di controllo del sito (Mac mini). Copia installata:
#   ~/Library/Application Support/AsteServizio/controllo-sito.sh, lanciata da it.asteonline.controllo-sito (launchd)
#   ogni 15 minuti; lo script lavora solo tra le 05:00 e le 13:45.
#
# Scrive AAAA-MM-GG_CONTROLLO_SITO.json nella cartella di Drive 00_STATO_PROGETTO del progetto (Daniele, 26/12):
#   - a fine giro: appena la raccolta di oggi è riuscita e il sito è stato aggiornato (rapporto definitivo);
#   - comunque dalle 09:30: anche con il giro in corso, fallito o non partito (rapporto provvisorio, si riscrive a ogni
#     passaggio finché non diventa definitivo). Alle 10:17 lo legge il controllo automatico.
# Il file definitivo non si riscrive più.
#
# Perché dal Mac mini e non da GitHub: il giro su GitHub parte con ore di ritardo e le sue credenziali Drive vedono solo
# i file creati dal programma, quindi in questa cartella non può scrivere. Qui si scrive attraverso Drive per computer,
# dopo aver controllato che la cartella sia proprio quella (identificativo di Drive).
#
# Il programma è src/sito/rapporto.ts: legge il database in sola lettura e l'indice pubblico del sito. Gira in una copia
# del repository tenuta solo per questo (allineata a main a ogni passaggio), mai nella cartella di lavoro.
# L'indirizzo del database resta dov'è (~/asteonline-italia/.env): qui non si copia e non si stampa.
#
# Uso: controllo-sito.sh [--prova]   (--prova: stampa il rapporto e non scrive niente)
set -u
REPO=danielekdp2024/asteonline-italia
CARTELLA_ID=1aqNXCD18zd18YNkefVv__rQ8XB7lEtNj
CARTELLA_NOME="Il mio Drive/00_CENTRO_PROGETTI_DANIELE/01_PROGETTI/14_SAAS_ASTE_IMMOBILIARI/00_STATO_PROGETTO"
# (CONTROLLO_SITO_BASE: solo per provare lo script senza installarlo)
BASE="${CONTROLLO_SITO_BASE:-$HOME/Library/Application Support/AsteServizio/controllo-sito}"
COPIA="$BASE/asteonline-italia"
ENV_FILE="$HOME/asteonline-italia/.env"
ora() { date "+%d/%m %H:%M:%S"; }
avvisa() { osascript -e "display notification \"$1\" with title \"Controllo sito\"" >/dev/null 2>&1 || true; }
prova=false
for a in "$@"; do
  case "$a" in
    --prova) prova=true ;;
    *) echo "$(ora) ERRORE: opzione sconosciuta: $a"; exit 1 ;;
  esac
done

adesso=$(( $(date +%-H) * 100 + $(date +%-M) ))
if ! $prova && (( adesso < 500 || adesso > 1345 )); then exit 0; fi
comunque=false
(( adesso >= 930 )) && comunque=true
oggi=$(date +%Y-%m-%d)
file="${oggi}_CONTROLLO_SITO.json"

# la cartella di Drive: quella con l'identificativo giusto, non una con lo stesso nome
dest=""
for d in "$HOME"/Library/CloudStorage/GoogleDrive-*/"$CARTELLA_NOME"(N); do
  [[ "$(xattr -p 'com.google.drivefs.item-id#S' "$d" 2>/dev/null)" == "$CARTELLA_ID" ]] && dest="$d" && break
done

# Se il rapporto non si riesce a fare, dalle 09:30 resta comunque un file che lo dice (solo se non ce n'è già uno).
rinuncia() {
  echo "$(ora) ERRORE: $1"
  if $comunque && ! $prova && [[ -n "$dest" && ! -e "$dest/$file" ]]; then
    printf '{\n "file": "%s",\n "versione": 1,\n "data": "%s",\n "scritto_il": "%s",\n "definitivo": false,\n "rapporto": "non riuscito",\n "motivo": "%s"\n}\n' \
      "$file" "$oggi" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" > "$dest/$file"
    avvisa "Rapporto di controllo non riuscito: $1"
  fi
  exit 1
}

if ! $prova; then
  [[ -n "$dest" ]] || { echo "$(ora) ERRORE: cartella di Drive non trovata (o identificativo diverso da quello atteso)"; $comunque && avvisa "Controllo sito: cartella di Drive non trovata"; exit 1; }
  if [[ -e "$dest/$file" ]] && grep -q '"definitivo": true' "$dest/$file"; then exit 0; fi
fi

[[ -d "$COPIA/.git" ]] || rinuncia "copia del repository non installata"
[[ -r "$ENV_FILE" ]] || rinuncia "impostazioni del database non trovate"
git -C "$COPIA" fetch -q origin main 2>/dev/null && git -C "$COPIA" checkout -q --detach origin/main 2>/dev/null \
  || echo "$(ora) non riesco ad allineare la copia a main: uso quella che c'è" >&2
[[ -f "$COPIA/src/sito/rapporto.ts" ]] || rinuncia "programma del rapporto non presente nella copia"
# dipendenze: si reinstallano solo quando cambia package-lock.json
impronta=$(shasum "$COPIA/package-lock.json" | cut -d' ' -f1)
if [[ ! -d "$COPIA/node_modules" || "$(cat "$BASE/dipendenze.txt" 2>/dev/null)" != "$impronta" ]]; then
  (cd "$COPIA" && npm ci --no-audit --no-fund >/dev/null 2>&1) && echo "$impronta" > "$BASE/dipendenze.txt" || rinuncia "installazione delle dipendenze non riuscita"
fi

# esecuzioni di oggi su GitHub (solo numeri, stati e orari); se GitHub non risponde il rapporto esce lo stesso
giri=$(gh run list -R $REPO -w raccolta.yml -L 20 --json number,event,status,conclusion,createdAt,updatedAt 2>/dev/null) || giri=""

cd "$COPIA" || rinuncia "copia del repository non raggiungibile"
if $prova; then
  GIRI_GITHUB="$giri" DOTENV_CONFIG_PATH="$ENV_FILE" DOTENV_CONFIG_QUIET=true npx tsx src/sito/rapporto.ts
  exit $?
fi
opzioni=(--uscita "$dest")
$comunque && opzioni+=(--comunque)
if esito=$(GIRI_GITHUB="$giri" DOTENV_CONFIG_PATH="$ENV_FILE" DOTENV_CONFIG_QUIET=true npx tsx src/sito/rapporto.ts $opzioni 2>&1); then
  echo "$(ora) $esito" | tail -n 1
else
  # nel registro solo l'ultima riga del programma, che non contiene mai l'indirizzo del database
  echo "$(ora) $(echo "$esito" | tail -n 1)"
  rinuncia "programma del rapporto terminato con errore"
fi
