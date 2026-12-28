cd /private/tmp/claude-501/s/179509516117/scratchpad/p26
python3 -c "import json;[print(i,x[1]) for i,x in enumerate(json.load(open('sa_foto.json')),1)]" | while read n u; do
  c=$(curl -s -o sa_dl/f$(printf %02d $n).jpg -w '%{http_code}' -A 'Mozilla/5.0' "$u")
  echo "$n $c"
  if [ "$c" != "200" ]; then echo STOP; break; fi
  python3 -c "import time; time.sleep(7)"
done
