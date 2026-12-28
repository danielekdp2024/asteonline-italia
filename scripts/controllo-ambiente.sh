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
# Uso: controllo-ambiente.sh <ambiente atteso> [database] [ftp] [sito]
# Legge: AMBIENTE, FTP_CARTELLA e HA_DATABASE_URL, HA_FTP_HOST, HA_FTP_UTENTE, HA_FTP_PASSWORD («true» se il segreto c'è).
# I segreti non arrivano mai a questo script: solo se ci sono o no.
#
# Ambiente «prova» (sito di prova, 17/12/2026), in più:
#   - RAMO deve essere «prova»: il sito di prova non si pubblica mai da main;
#   - nessun valore può essere quello di produzione. Se nell'ambiente «prova» manca una variabile, GitHub passa in
#     silenzio quella con lo stesso nome a livello di repository: qui il lavoro si ferma invece di usarla;
#   - «sito» chiede ciò che serve a chiudere il sito con la password: SITO_URL, PROVA_UTENTE, HTPASSWD_PERCORSO
#     e il segreto PROVA_PASSWORD (HA_PROVA_PASSWORD).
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
# I segni della produzione: nessun valore dell'ambiente di prova può contenerli (stesso elenco in src/sito/prova.ts).
di_produzione() { case "$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')" in *asteonlineitalia*) return 0 ;; *) return 1 ;; esac; }
if [ "$atteso" = "prova" ]; then
  if [ "${RAMO:-}" != "prova" ]; then
    errori+=("il ramo è «${RAMO:-}»: l'ambiente «prova» si usa solo dal ramo «prova», mai da main")
  fi
  for nome in FTP_CARTELLA SITO_URL HTPASSWD_PERCORSO; do
    if di_produzione "${!nome:-}"; then
      errori+=("$nome è un valore di PRODUZIONE: nell'ambiente «prova» manca, e GitHub ha passato quello del repository")
    fi
  done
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
    sito)
      [ "$atteso" = "prova" ] || errori+=("il controllo «sito» vale solo per l'ambiente «prova»")
      [ "${HA_PROVA_PASSWORD:-}" = "true" ] || errori+=("manca il segreto PROVA_PASSWORD (la password per entrare nel sito di prova)")
      for nome in SITO_URL PROVA_UTENTE HTPASSWD_PERCORSO; do
        [ -n "${!nome:-}" ] || errori+=("manca la variabile $nome")
      done ;;
    *) errori+=("controllo sconosciuto: «$cosa» (database, ftp o sito)") ;;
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
