import sys, json, random, time, collections; sys.path.insert(0, "cameras")
import catalog, pictures
from concurrent.futures import ThreadPoolExecutor
catalog.main("/tmp/c.json"); d = json.load(open("/tmp/c.json"))
va = {k: c for k, c in d.items() if c["owner"] == "virginia"}
near = [k for k, c in va.items() if c.get("station", 9999) <= 250]; random.seed(3)
def one(k):
    t = time.time()
    try: p = pictures.picture(va[k]); return f"{k} {va[k]['place']} {None if p is None else (p.shape[1], p.shape[0])} {time.time()-t:.1f}s"
    except Exception as e: return f"{k} {e} {va[k]['video']}"
with ThreadPoolExecutor(3) as ex:
    for r in ex.map(one, random.sample(near, 12)): print(r)
