#!/bin/zsh
# Prova della correzione automatica, versione 3 (28/12/2026). Uso: prova_v3.sh <cartella> [tetto_usd]
# La cartella contiene lista.json ([{"id","path",...}]). Gira sul Mac mini (Apple Vision, LaMa).
# Nessuna fase scrive online: produce file locali (prima/, dopo1/, dopo2/, perizia/, esiti.jsonl, foglio/).
set -e
P="$1"; T="${2:-1}"
PY="$HOME/Library/Application Support/AstePulizia/venv/bin/python"
# pypdfium2 sta nel venv del servizio: si collega solo lui, per non mescolare gli altri pacchetti
PD="$P/.pdfium"; mkdir -p "$PD"
SP=$(ls -d "$HOME/Library/Application Support/AsteServizio/venv/lib/"python*/site-packages)
for x in pypdfium2 pypdfium2_cfg pypdfium2_raw; do ln -sfn "$SP/$x" "$PD/$x"; done
C="$(cd "$(dirname "$0")" && pwd)"; R="$(cd "$C/../../.." && pwd)"
haiku() { (cd "$R" && npx tsx "$C/controllo_v3.mts" "$1" "$2" "$P/spesa.json" "$T") }
haiku "$P/lista.json" "$P/controllo_prima.jsonl"
"$PY" "$C/correzione_v3.py" prepara "$P"
(cd "$R" && npx tsx "$C/verso_v3.mts" "$P/lista_ritagli.json" "$P/verso_ritagli.jsonl" "$P/spesa.json" "$T")
"$PY" "$C/correzione_v3.py" raddrizza "$P"
haiku "$P/lista_ritagli.json" "$P/controllo_ritagli.jsonl"
"$PY" "$C/correzione_v3.py" correggi "$P" 1
haiku "$P/lista_dopo1.json" "$P/ricontrollo1.jsonl"
"$PY" "$C/correzione_v3.py" correggi "$P" 2
haiku "$P/lista_dopo2.json" "$P/ricontrollo2.jsonl"
PYTHONPATH="$PD" "$PY" "$C/correzione_v3.py" perizia "$P"
haiku "$P/lista_perizia.json" "$P/ricontrollo_perizia.jsonl"
"$PY" "$C/correzione_v3.py" esiti "$P"
"$PY" "$C/foglio_v3.py" "$P" "$P/foglio"
