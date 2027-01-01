"""Prints the columns of the government's list of train crossings, and what's in a few of them."""
import json
import urllib.parse
import urllib.request

SITE, LIST = "https://data.transportation.gov", "m2f8-22s6"


def ask(path):
    request = urllib.request.Request(SITE + path, headers={"User-Agent": "train-crossing-count/1.0"})
    with urllib.request.urlopen(request, timeout=120) as answer:
        return json.load(answer)


def rows(**query):
    return ask(f"/resource/{LIST}.json?" + urllib.parse.urlencode({f"${k}": v for k, v in query.items()}))


about = ask(f"/api/views/{LIST}.json")
print(about["name"], about.get("rowsUpdatedAt"), about.get("license"), about.get("attribution"))
names = [c["fieldName"] for c in about["columns"]]
print(len(names), " ".join(names))
print(json.dumps(rows(limit=2), indent=0)[:9000])
for name in names:
    if any(part in name for part in ("pos", "typex", "closed", "reason", "public", "purpose", "status")):
        try:
            print(name, rows(select=f"{name}, count(*) as n", group=name, order="n desc", limit=12))
        except Exception as problem:
            print(name, problem)
