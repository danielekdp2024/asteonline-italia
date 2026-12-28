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
# Da launchd macOS lascia a ogni programma, nella cartella di Drive, solo i file che ha creato lui (provato il 26/12/2026):
# node scrive e rilegge i propri file; lo script non può leggere l'identificativo della cartella, né elencarla, né leggere
# un file scritto da altri, e node resta fermo se prova a leggere un file non suo. Per questo:
#   - l'identificativo della cartella si controlla quando lo script parte dal terminale (anche con --prova), e il percorso
#     verificato resta in cartella-verificata.txt; da launchd vale solo quel percorso;
#   - «il rapporto di oggi è già definitivo» si ricorda in definitivo.txt, senza rileggere il file su Drive;
#   - nella cartella di Drive scrive solo node, anche il file di ripiego; il programma ha un tempo massimo;
#   - il file del giorno NON va mai scritto a mano dal terminale: il passaggio di launchd non riuscirebbe più a leggerlo.
#
# Uso: controllo-sito.sh [--prova]   (--prova: stampa il rapporto e non scrive niente su Drive; su stderr dice se trova
#      node, gh e la cartella di Drive)
set -u
REPO=danielekdp2024/asteonline-italia
CARTELLA_ID=1aqNXCD18zd18YNkefVv__rQ8XB7lEtNj
CARTELLA_NOME="Il mio Drive/00_CENTRO_PROGETTI_DANIELE/01_PROGETTI/14_SAAS_ASTE_IMMOBILIARI/00_STATO_PROGETTO"
# (CONTROLLO_SITO_BASE: solo per provare lo script senza installarlo)
BASE="${CONTROLLO_SITO_BASE:-$HOME/Library/Application Support/AsteServizio/controllo-sito}"
COPIA="$BASE/asteonline-italia"
ENV_FILE="$HOME/asteonline-italia/.env"
VERIFICATA="$BASE/cartella-verificata.txt"   # percorso della cartella di Drive con l'identificativo controllato
FATTO="$BASE/definitivo.txt"                 # giorno dell'ultimo rapporto definitivo scritto
TEMPO_MAX=600                                # secondi: oltre, il programma si ferma (lettura bloccata, rete ferma)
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
dest=""; come=""
for d in "$HOME"/Library/CloudStorage/GoogleDrive-*/"$CARTELLA_NOME"(N); do
  if id=$(xattr -p 'com.google.drivefs.item-id#S' "$d" 2>/dev/null); then
    if [[ "$id" == "$CARTELLA_ID" ]]; then
      dest="$d"; come="identificativo verificato adesso"
      mkdir -p "$BASE" && print -r -- "$d" > "$VERIFICATA"
      break
    fi
  elif [[ -d "$d" && "$(cat "$VERIFICATA" 2>/dev/null)" == "$d" ]]; then
    # da launchd l'identificativo non si legge: vale la cartella già verificata da un avvio dal terminale
    dest="$d"; come="percorso verificato in precedenza"
    break
  fi
done

# Se il rapporto non si riesce a fare, dalle 09:30 resta comunque un file che lo dice (solo se non ce n'è già uno).
# Lo scrive node (non lo script), così il passaggio dopo riesce a leggerlo e a sostituirlo con il rapporto vero.
rinuncia() {
  echo "$(ora) ERRORE: $1"
  if $comunque && ! $prova && [[ -n "$dest" && ! -e "$dest/$file" ]]; then
    testo=$(printf '{\n "file": "%s",\n "versione": 1,\n "data": "%s",\n "scritto_il": "%s",\n "definitivo": false,\n "rapporto": "non riuscito",\n "motivo": "%s"\n}\n' \
      "$file" "$oggi" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1")
    TESTO="$testo" node -e 'require("fs").writeFileSync(process.argv[1], process.env.TESTO + "\n")' "$dest/$file" 2>/dev/null \
      || echo "$(ora) ERRORE: nemmeno il file di ripiego si è potuto scrivere"
    avvisa "Rapporto di controllo non riuscito: $1"
  fi
  exit 1
}

if ! $prova; then
  [[ -n "$dest" ]] || { echo "$(ora) ERRORE: cartella di Drive non trovata (o identificativo diverso da quello atteso)"; $comunque && avvisa "Controllo sito: cartella di Drive non trovata"; exit 1; }
  [[ "$(cat "$FATTO" 2>/dev/null)" == "$oggi" ]] && exit 0
else
  # prova: su stderr quello che serve sapere prima di installare (lanciata da launchd dice cosa vede launchd)
  echo "node: $(command -v node || echo MANCA) $(node -v 2>/dev/null) · gh: $(command -v gh || echo MANCA) · git: $(command -v git || echo MANCA)" >&2
  if [[ -n "$dest" ]]; then echo "cartella di Drive: trovata ($come)" >&2; else echo "cartella di Drive: NON trovata" >&2; fi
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
# un solo processo node (niente npx), con un tempo massimo: se resta fermo si chiude e il passaggio dopo riprova
programma=(perl -e 'alarm shift; exec @ARGV' $TEMPO_MAX node --import tsx src/sito/rapporto.ts)
if $prova; then
  echo "esecuzioni di GitHub lette: $(print -r -- "$giri" | grep -o '"number"' | wc -l | tr -d ' ')" >&2
  GIRI_GITHUB="$giri" DOTENV_CONFIG_PATH="$ENV_FILE" DOTENV_CONFIG_QUIET=true $programma
  exit $?
fi
opzioni=(--uscita "$dest")
$comunque && opzioni+=(--comunque)
if esito=$(GIRI_GITHUB="$giri" DOTENV_CONFIG_PATH="$ENV_FILE" DOTENV_CONFIG_QUIET=true $programma $opzioni 2>&1); then
  echo "$(ora) $esito" | tail -n 1
  # definitivo: da qui in poi oggi non si riparte (senza rileggere il file su Drive)
  [[ "$esito" == *"Rapporto definitivo scritto"* || "$esito" == *"già definitivo"* ]] && print -r -- "$oggi" > "$FATTO"
else
  # nel registro solo l'ultima riga del programma, che non contiene mai l'indirizzo del database
  echo "$(ora) $(echo "$esito" | tail -n 1)"
  rinuncia "programma del rapporto terminato con errore"
fi
