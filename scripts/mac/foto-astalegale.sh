#!/bin/zsh
# Foto da astalegale.net (it.asteonline.foto-astalegale): parte ogni 15 minuti sul Mac mini, dalla copia di main.
# Il programma decide da solo se lavorare: interruttore acceso, dentro la fascia (vuota = H24), sotto il tetto del
# giorno, nessun cliente in coda; un solo giro alla volta (lucchetto). Registro: ~/Library/Logs/asteonline-foto-astalegale.log
# Al blocco o alla sessione PRO scollegata il programma spegne l'interruttore; qui in più una notifica sul Mac.
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
CARTELLA="${ASTEONLINE_REPO:-$HOME/asteonline-italia}"
quando=$(date "+%d/%m %H:%M:%S")
avvisa() { osascript -e "display notification \"$1\" with title \"Foto astalegale ferme\"" 2>/dev/null; }
cd "$CARTELLA" || { echo "$quando ERRORE: cartella $CARTELLA assente"; avvisa "cartella $CARTELLA assente"; exit 1; }
[[ "$1" == "--prova" ]] && { echo "$quando prova: avvierei npm run foto:astalegale da $CARTELLA"; exit 0; }
npm run --silent foto:astalegale -- --limite 300 --minuti 240
codice=$?
case $codice in
  2) avvisa "blocco o avviso di uso eccessivo: interruttore spento" ;;
  3) avvisa "sessione PRO scollegata o Chrome del servizio spento" ;;
  1) avvisa "errore del programma (vedi il registro)" ;;
esac
echo "$quando fine giro (codice $codice)"
exit 0
