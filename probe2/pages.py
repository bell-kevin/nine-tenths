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
 ("va1", "https://511.vdot.virginia.gov/services/511/map/layers/map/cams", None, 0, 0, 500),
 ("va2", "https://511.vdot.virginia.gov/services/511/layers/map/cameras", None, 0, 0, 500),
 ("va3", "https://511.vdot.virginia.gov/services/511/layers/map/bridges", None, 0, 0, 500),
 ("beaufort", "https://s3.us-east-1.wasabisys.com/itms/itms/jpeg01.jpg", None, 0, 0, 1),
 ("beaufort2", "https://s3.us-east-1.wasabisys.com/itms/itms/jpeg01.jpg?1798686000000", None, 0, 0, 1),
 ("hawaii1", "https://a.cameraservice.goakamai.org/cameras", None, 0, 0, 600),
 ("hawaii2", "https://a.cameraservice.goakamai.org/cameratours", None, 0, 0, 600),
 ("hawaii-menu", "https://www.goakamai.org/data/menu-config.json", None, 0, 0, 2500),
 ("wy-all", "https://www.wyoroad.info/pls/Browse/WRR.Cameras", r"(?i)\.jpg|lat", 200, 6, 0),
 ("wy-map", "https://map.wyoroad.info/wtimap/data/wtimap-cameras.json", None, 0, 0, 500),
 ("ri-json", "https://www.dot.ri.gov/travel/cameras.php", r"(?i)stream|latitude|\{\"", 200, 5, 0),
 ("tn-robots", "https://mcleansfs1.us-east-1.skyvdn.com/robots.txt", None, 0, 0, 300),
 ("tn-stream", "https://mcleansfs1.us-east-1.skyvdn.com/rtplive/R1_010/playlist.m3u8", None, 0, 0, 400),
 ("va-stream", "http://s13.us-east-1.skyvdn.com:1935/rtplive/HamptonRoads885/playlist.m3u8", None, 0, 0, 400),
 ("va-stream2", "https://s13.us-east-1.skyvdn.com/rtplive/HamptonRoads885/playlist.m3u8", None, 0, 0, 400),
 ("wv", "https://www.wv511.org/", r"(?i)\.js\b|service|geojson", 80, 25, 0),
 ("wv-ids", "http://wv511.org/rest/unifiedEntityService/ids", None, 0, 0, 300),
 ("iowa-item", "https://www.arcgis.com/sharing/rest/content/items/c4063f200a7b4da5826e2ac86c677cf5?f=json", None, 0, 0, 5000),
 ("nh", "https://www.newengland511.org/robots.txt", None, 0, 0, 300),
 ("nj", "https://511nj.org/", None, 0, 0, 200),
]
with ThreadPoolExecutor(8) as ex:
    f = ex.submit(va)
    for r in ex.map(lambda j: show(*j), JOBS): print(r)
    try: print(f.result())
    except Exception as e: print("va", e)
