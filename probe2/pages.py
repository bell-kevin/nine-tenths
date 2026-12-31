import sys, json, re; sys.path.insert(0, "cameras")
from pictures import get
from concurrent.futures import ThreadPoolExecutor
L = []
for o in json.load(open("cameras/owners.json"))["owners"]: L += [(o["id"], "link", o["link"])] + [(o["id"], "rules", o["rules"])] * bool(o["rules"])
L += [("austin","alt",u) for u in ("https://data.mobility.austin.gov/","https://data.austintexas.gov/Transportation-and-Mobility/Traffic-Cameras/b4k4-adkb")] + [("loveland","alt","https://www.lovelandcolorado.gov/")]
def one(j):
    try:
        b, h = get(j[2], timeout=15); t = re.search(rb"(?is)<title[^>]*>(.*?)</title>", b); return "## %s %s %s OK %s" % (*j, t and t[1].decode("utf8","replace").strip()[:90])
    except Exception as e: return "## %s %s %s FAILED %s" % (*j, e)
with ThreadPoolExecutor(8) as ex:
    for r in ex.map(one, L): print(re.sub(r"\s+", " ", r))
