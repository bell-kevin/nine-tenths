# Trial only: a few rounds of just the cameras that swing around, in a copy of the folder
mkdir -p /tmp/x/public && cp -r cameras /tmp/x/ && cp -r public/data /tmp/x/public/
python - <<'P'
import json
f = "/tmp/x/cameras/cameras.json"; d = json.load(open(f)); d["cameras"] = [c for c in d["cameras"] if c.get("swings")]; d["published"] = []; json.dump(d, open(f, "w"))
P
mkdir -p /tmp/d
for wait in $(cat probe8/go); do
  sleep "$wait"; date -u; time python /tmp/x/cameras/run.py /tmp/d | grep -v '^[ {}]'
  python -c "import json; m=json.load(open('/tmp/d/looks.json')); print({k: (len(v.get('views', [])), v.get('prices'), v.get('step')) for k, v in m.items()})"
done
