#!/usr/bin/env bash
# Controllo dell'ambiente (17/12/2026): primo passo di ogni lavoro di GitHub Actions che usa il database o l'FTP.
#
# Database, FTP e cartella del sito stanno negli AMBIENTI di GitHub (Settings → Environments), non più a livello di
# repository. Ogni ambiente ha gli stessi nomi:
#   segreti    DATABASE_URL, FTP_HOST, FTP_UTENTE, FTP_PASSWORD
#   variabili  AMBIENTE (il nome dell'ambiente stesso), FTP_CARTELLA, DB_LIMITE_MB
# «produzione» è usabile solo da main. Un ambiente «prova» si aggiunge con gli stessi nomi e i suoi valori.
#
# Questo controllo ferma il lavoro, prima di toccare qualcosa, se l'ambiente non è quello atteso o se manca un valore:
# così un ambiente incompleto non ripiega in silenzio su valori di un altro (per esempio la cartella del sito vero).
# AMBIENTE non va mai messa a livello di repository, altrimenti il controllo non distingue più gli ambienti.
#
# Uso: controllo-ambiente.sh <ambiente atteso> [database] [ftp]
# Legge: AMBIENTE, FTP_CARTELLA e HA_DATABASE_URL, HA_FTP_HOST, HA_FTP_UTENTE, HA_FTP_PASSWORD («true» se il segreto c'è).
# I segreti non arrivano mai a questo script: solo se ci sono o no.
set -u
atteso="${1:-}"
[ $# -gt 0 ] && shift
errori=()
case "$atteso" in
  produzione | prova) ;;
  *) errori+=("ambiente atteso non valido: «$atteso» (produzione o prova)") ;;
esac
if [ "${AMBIENTE:-}" != "$atteso" ]; then
  errori+=("la variabile AMBIENTE vale «${AMBIENTE:-}», ma questo lavoro gira nell'ambiente «$atteso»: nell'ambiente «$atteso» di GitHub va impostata AMBIENTE=$atteso")
fi
for cosa in "$@"; do
  case "$cosa" in
    database)
      [ "${HA_DATABASE_URL:-}" = "true" ] || errori+=("manca il segreto DATABASE_URL") ;;
    ftp)
      for nome in FTP_HOST FTP_UTENTE FTP_PASSWORD; do
        presente="HA_$nome"
        [ "${!presente:-}" = "true" ] || errori+=("manca il segreto $nome")
      done
      [ -n "${FTP_CARTELLA:-}" ] || errori+=("manca la variabile FTP_CARTELLA (la cartella del sito sul server: senza, il programma ne sceglierebbe una da solo)") ;;
    *) errori+=("controllo sconosciuto: «$cosa» (database o ftp)") ;;
  esac
done
if [ ${#errori[@]} -gt 0 ]; then
  echo "⛔ Ambiente «$atteso» non pronto: il lavoro si ferma prima di toccare database o sito."
  for e in "${errori[@]}"; do echo "   - $e"; done
  echo "   Dove si impostano: GitHub → Settings → Environments → $atteso."
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
    { echo "⛔ **Ambiente «$atteso» non pronto**"; for e in "${errori[@]}"; do echo "- $e"; done; } >> "$GITHUB_STEP_SUMMARY"
  fi
  exit 1
fi
echo "✓ Ambiente «$atteso»: $([ $# -gt 0 ] && echo "$* presenti" || echo "nessun valore richiesto")${FTP_CARTELLA:+, cartella del sito $FTP_CARTELLA}"
