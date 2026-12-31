"""Trial only: takes views of a sample of cameras, several times, and keeps the numbers."""
import json, pathlib, queue, sys, threading, time, random, subprocess
sys.path.insert(0, "cameras")
import cv2, numpy as np
from pictures import picture
from views import view

catalog = json.loads(pathlib.Path(sys.argv[1]).read_text()); out = pathlib.Path(sys.argv[2]); MOST = int(sys.argv[3])
random.seed(7); owners = {}
have = {c["id"] for c in json.loads(pathlib.Path("cameras/cameras.json").read_text())["cameras"]}
for n in sorted(catalog):
    if catalog[n].get("station", 9999) <= 400: owners.setdefault(catalog[n]["owner"], []).append(n)
pick = {o: sorted(random.sample(v, min(MOST, len(v)))) for o, v in owners.items()}
rows, lock = {}, threading.Lock()
def go(names):
    for n in names:
        t = time.time()
        try:
            p = picture(catalog[n])
            if p is not None:
                xy, m, raw = view(p)
                with lock: rows[n] = (int(time.time()), p.shape[1], p.shape[0], float(p.mean()), raw, xy, m)
        except Exception as e: pass
        time.sleep(max(0, 1 - (time.time() - t)))
cv2.setNumThreads(1)
ts = [threading.Thread(target=go, args=(v,), daemon=True) for v in pick.values()]
[t.start() for t in ts]; [t.join(timeout=900) for t in ts]
with lock:
    names = sorted(rows); r = [rows[n] for n in names]
    np.savez_compressed(out, names=np.array(names), at=np.array([x[0] for x in r]), size=np.array([x[1:3] for x in r]), light=np.array([x[3] for x in r], np.float32), raw=np.array([x[4] for x in r]),
        count=np.array([len(x[5]) for x in r]), xy=np.round(np.concatenate([x[5] for x in r]) * 64).astype(np.uint16), marks=np.concatenate([x[6] for x in r]))
print(sum(map(len, pick.values())), "asked", len(names), "views", out.stat().st_size)
