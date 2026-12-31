"""Counts each list and tries a few pictures of cameras close to a gas station."""
import sys, json, time, math, glob, collections, random, traceback, re, os
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, "cameras")
import catalog, pictures
rows = [r for f in glob.glob("public/data/stations/*.json") for r in json.load(open(f))]
grid = collections.defaultdict(list)
for r in rows: grid[(math.floor(r[1]*50), math.floor(r[2]*50))].append(r)
def nearest(lat, lng):
    best = 9999; gy, gx = math.floor(lat*50), math.floor(lng*50)
    for a in (-1,0,1):
        for b in (-1,0,1):
            for r in grid.get((gy+a, gx+b), ()):
                best = min(best, math.hypot((r[1]-lat)*111320, (r[2]-lng)*111320*math.cos(math.radians(lat))))
    return best
names = sys.argv[1:] or [n for n, f in vars(catalog).items() if callable(f) and getattr(f, "__code__", None) and f.__code__.co_varnames[:1] == ("owner",)]
def one(name):
    out = [f"\n### {name}"]; found = {}
    try:
        t = time.time()
        for code, lat, lng, place, link in getattr(catalog, name)({}):
            found[catalog.slug(code)] = (float(lat), float(lng), place, link)
        d = {k: nearest(v[0], v[1]) for k, v in found.items()}
        sites = {(round(v[0], 4), round(v[1], 4)) for v in found.values()}
        out.append(f"views={len(found)} sites={len(sites)} views<=100m={sum(x<=100 for x in d.values())} <=200m={sum(x<=200 for x in d.values())} <=400m={sum(x<=400 for x in d.values())} <=1km={sum(x<=1000 for x in d.values())} list took {time.time()-t:.0f}s")
    except Exception as e:
        out.append("LIST FAILED " + traceback.format_exc()[-500:]); return name, "\n".join(out), {}
    random.seed(4); near = [k for k in found if d[k] <= 200] or list(found)
    for k in random.sample(near, min(5, len(near))):
        t = time.time()
        try:
            p = pictures.picture(found[k][3]); out.append(f"  {k} {p.shape[1]}x{p.shape[0]} mean={p.mean():.0f} {time.time()-t:.1f}s" if p is not None else f"  {k} no picture")
        except Exception as e: out.append(f"  {k} {type(e).__name__} {str(e)[:120]} {list(found[k][3].values())[0][:140]}")
        time.sleep(1)
    return name, "\n".join(out), {k: [round(v[0],5), round(v[1],5), v[2], v[3], round(d[k])] for k, v in found.items()}
os.makedirs("/tmp/out", exist_ok=True); everything = {}
with ThreadPoolExecutor(12) as ex:
    for name, text, found in ex.map(one, names):
        print(text, flush=True); everything[name] = found
json.dump(everything, open("/tmp/out/catalog.json", "w"), separators=(",", ":"))
