#!/bin/zsh
# Prova della correzione automatica, versione 4 (regola sulle persone del 28/12/2026 sera). Uso: prova_v4.sh <cartella> [tetto_usd]
# La cartella contiene lista.json ([{"id","path",...}]). Gira sul Mac mini (Apple Vision, LaMa).
# Nessuna fase scrive online: produce file locali (prima/, dopo1/, dopo2/, perizia/, zoom_*/, esiti.jsonl, foglio/).
set -e
P="$1"; T="${2:-1}"
PY="$HOME/Library/Application Support/AstePulizia/venv/bin/python"
PD="$P/.pdfium"; mkdir -p "$PD"
SP=$(ls -d "$HOME/Library/Application Support/AsteServizio/venv/lib/"python*/site-packages)
for x in pypdfium2 pypdfium2_cfg pypdfium2_raw; do ln -sfn "$SP/$x" "$PD/$x"; done
C="$(cd "$(dirname "$0")" && pwd)"; R="$(cd "$C/../../.." && pwd)"
# FOTO_CORREZIONE_BATCH=1 (predefinito nel giro, Daniele 29/12 sera): controlli e ricontrolli con la Message Batches API,
# a metà prezzo; stesse regole (controllo_v4_regole.mts) e stesso formato d'uscita. Con 0 le chiamate singole di prima.
if [ "${FOTO_CORREZIONE_BATCH:-0}" = 1 ]; then CTRL=controllo_v4_batch.mts; else CTRL=controllo_v4.mts; fi
haiku() { (cd "$R" && npx tsx "$C/$CTRL" "$1" "$2" "$P/spesa.json" "$T") }
zoom()  { "$PY" "$C/correzione_v4.py" zoom "$P" "$1"
          (cd "$R" && npx tsx "$C/zoom_v4.mts" "$P/lista_zoom_$1.json" "$P/zoom_$1.jsonl" "$P/spesa.json" "$T")
          "$PY" "$C/correzione_v4.py" applica "$P" "$1" }
rm -f "$P/fermo.json"
haiku "$P/lista.json" "$P/controllo_prima.jsonl"
"$PY" "$C/correzione_v4.py" prepara "$P"
(cd "$R" && npx tsx "$C/verso_v3.mts" "$P/lista_verso.json" "$P/verso_ritagli.jsonl" "$P/spesa.json" "$T")
"$PY" "$C/correzione_v4.py" raddrizza "$P"
haiku "$P/lista_ritagli.json" "$P/controllo_ritagli.jsonl"
zoom prima
"$PY" "$C/correzione_v4.py" correggi "$P" 1
haiku "$P/lista_dopo1.json" "$P/ricontrollo1.jsonl"
zoom 1
"$PY" "$C/correzione_v4.py" correggi "$P" 2
haiku "$P/lista_dopo2.json" "$P/ricontrollo2.jsonl"
zoom 2
"$PY" "$C/correzione_v4.py" correggi "$P" 3
haiku "$P/lista_dopo3.json" "$P/ricontrollo3.jsonl"
zoom 3
PYTHONPATH="$PD" "$PY" "$C/correzione_v4.py" perizia "$P"
haiku "$P/lista_perizia.json" "$P/ricontrollo_perizia.jsonl"
zoom perizia
"$PY" "$C/correzione_v4.py" esiti "$P"
[ "${SENZA_FOGLIO:-}" = 1 ] || "$PY" "$C/foglio_v4.py" "$P" "$P/foglio"
