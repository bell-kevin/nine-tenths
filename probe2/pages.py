import re, json, urllib.request, urllib.parse
from concurrent.futures import ThreadPoolExecutor
AGENT = "gas-price-sign-reader/1.0"
def get(url, n=30_000_000, timeout=20):
    r = urllib.request.Request(url, headers={"User-Agent": AGENT, "Accept": "application/json, */*"})
    with urllib.request.urlopen(r, timeout=timeout) as a: return a.status, a.headers.get("Content-Type"), a.read(n)
def show(name, url, words=None, w=150, most=10, head=0):
    out = [f"\n### {name} {url}"]
    try: s, t, b = get(url)
    except Exception as e:
        return "\n".join(out + [f"FAILED {e}"])
    txt = b.decode("utf8", "replace"); out.append(f"{s} {t} {len(b)}")
    if head: out.append(re.sub(r"\s+", " ", txt[:head]))
    if words:
        last = -9999; n = 0
        for m in re.finditer(words, txt):
            if m.start() - last < w: continue
            last = m.start(); n += 1; out.append("  - " + re.sub(r"\s+", " ", txt[max(0, m.start()-w): m.end()+w]))
            if n >= most: break
    return "\n".join(out)
def va():
    out = ["\n### va strings"]
    _, _, b = get("https://511.vdot.virginia.gov/"); page = b.decode()
    names = set(re.findall(r'(?:src|href)="([\w-]+\.js)"', page)); seen = set(); todo = list(names)
    while todo and len(seen) < 60:
        n = todo.pop(); 
        if n in seen: continue
        seen.add(n)
        try: t = get("https://511.vdot.virginia.gov/" + n)[2].decode("utf8", "replace")
        except Exception: continue
        todo += [x for x in re.findall(r'\./(chunk-[\w-]+\.js)', t) if x not in seen]
        for m in set(re.findall(r'["`](/?(?:layers|services|map|cams|cameras)/[\w/${}.-]*)["`]', t)): out.append(f"  {n}: {m}")
    return "\n".join(out[:60])
JOBS = [
 ("va-shape", "https://511.vdot.virginia.gov/services/511/map/layers/map/cams", None, 0, 0, 2600),
]
with ThreadPoolExecutor(8) as ex:
    for r in ex.map(lambda j: show(*j), JOBS): print(r)
import collections
d = json.loads(get("https://511.vdot.virginia.gov/services/511/map/layers/map/cams")[2])["features"]
print("### VA", len(d), collections.Counter(str(f["properties"].get("active")) for f in d), collections.Counter(f["properties"].get("jurisdiction") for f in d).most_common(12), [f["properties"].get("description") for f in d[::150]])
