#!/bin/zsh
# Avvia ogni giorno alle 10:00 il workflow «Foto da Aste Giudiziarie» (it.asteonline.foto-ag).
# Non parte se ce n'è già uno in corso. Registro: ~/Library/Logs/asteonline-foto-ag.log
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
REPO="danielekdp2024/asteonline-italia"
quando=$(date "+%d/%m %H:%M:%S")
errore() {
  echo "$quando ERRORE: $1"
  osascript -e "display notification \"$1\" with title \"Foto Aste Giudiziarie non avviate\"" 2>/dev/null
  exit 1
}
attivi=$(gh run list -R "$REPO" --workflow foto-ag.yml --json status -q '[.[]|select(.status!="completed")]|length' 2>&1) \
  || errore "GitHub non risponde: $attivi"
if [[ "$attivi" != "0" ]]; then
  echo "$quando già in corso ($attivi): non ne avvio un altro"
  exit 0
fi
[[ "$1" == "--prova" ]] && { echo "$quando prova: avvierei il workflow"; exit 0; }
gh workflow run foto-ag.yml -R "$REPO" -f limite=200 || errore "avvio del workflow non riuscito"
echo "$quando avviato il workflow Foto da Aste Giudiziarie (200 aste al massimo)"
