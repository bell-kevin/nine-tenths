"""Trial only: takes views of a sample of cameras, several times, and keeps the numbers."""
import json, pathlib, sys, threading, time, random
sys.path.insert(0, "cameras")
import cv2, numpy as np
from pictures import picture
from views import view, gray, still

folder = pathlib.Path(sys.argv[2]); MOST = int(sys.argv[3])
catalog = json.loads(pathlib.Path(sys.argv[1]).read_text())
out = folder / (time.strftime("%d%H%M", time.gmtime()) + ".npz")
STEPS = [(x, y) for x in (0, -4, 4) for y in (0, -4, 4)]

def load(f):
    d = dict(np.load(f)); e = np.cumsum(d["count"])
    return {str(n): (d["spots"][e[i] - d["count"][i]:e[i]], d["marks"][e[i] - d["count"][i]:e[i]]) for i, n in enumerate(d["names"])}

earlier = [(f.stem, load(f)) for f in sorted(folder.glob("*.npz"))]
earlier = earlier[:3] + earlier[3:][-3:]
sample = folder / "sample.json"
if sample.exists():
    pick = json.loads(sample.read_text())
else:
    random.seed(7); owners = {}
    for n in sorted(catalog):
        if catalog[n].get("station", 9999) <= 400: owners.setdefault(catalog[n]["owner"], []).append(n)
    pick = {o: random.sample(v, min(MOST, len(v))) for o, v in owners.items()}
    sample.write_text(json.dumps(pick))
rows, lock, tests = {}, threading.Lock(), []
def go(names):
    end = time.time() + 600
    for i, n in enumerate(names):
        t = time.time()
        if t > end: break
        try:
            p = picture(catalog[n])
            if p is not None:
                small = gray(p); v = view(small); mine = []
                for stem, views in earlier:
                    for kind, other in (("same", n), ("other", names[i - 1])):
                        if other in views and len(views[other][0]):
                            d = still(views[other], small, STEPS)
                            mine.append([stem, kind, n, d.shape[1], [int((r <= 40).sum()) for r in d], [int((r <= 32).sum()) for r in d], [int(np.median(r)) for r in d]])
                with lock:
                    rows[n] = (int(time.time()), p.shape[1], p.shape[0], float(p.mean()), float(small.std()), *v); tests.extend(mine)
        except Exception as e: print(n, type(e).__name__, str(e)[:80])
        time.sleep(max(0, 1 - (time.time() - t)))
cv2.setNumThreads(1)
start = time.time()
ts = [threading.Thread(target=go, args=(v,), daemon=True) for v in pick.values()]
[t.start() for t in ts]; [t.join(timeout=max(1, 700 - (time.time() - start))) for t in ts]
with lock:
    names = sorted(rows); r = [rows[n] for n in names]
    np.savez_compressed(out, names=np.array(names), at=np.array([x[0] for x in r]), size=np.array([x[1:3] for x in r]), light=np.array([x[3] for x in r], np.float32), spread=np.array([x[4] for x in r], np.float32),
        count=np.array([len(x[5]) for x in r]), spots=np.concatenate([x[5] for x in r]).astype(np.float64), marks=np.concatenate([x[6] for x in r]))
    (folder / f"{out.stem}.json").write_text(json.dumps(tests, separators=(",", ":")))
print(sum(map(len, pick.values())), "asked", len(names), "views", out.stat().st_size, round(time.time() - start), "seconds")
