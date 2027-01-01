"""How often do the cameras' pictures change? It asks a few cameras of each owner once a minute and compares
the answers. It keeps the number of minutes between two new pictures and no pictures.

  python crossings/fresh.py <camera list> <crossings/near.json>
"""
import base64
import collections
import concurrent.futures
import hashlib
import json
import pathlib
import sys
import time
import urllib.parse
import urllib.request

ROUNDS, EACH = 16, 3


def ask(camera):
    link = camera.get("still") or camera["packed"]
    request = urllib.request.Request(urllib.parse.quote(link, safe=":/?&=%@+,;~()'!*$#[]"), headers={"User-Agent": "train-crossing-count/1.0"})
    with urllib.request.urlopen(request, timeout=15) as answer:
        data = answer.read(8_000_000)
    if "packed" in camera:
        data = base64.b64decode((json.loads(data).get("snippet") or ",").split(",")[-1])
    return hashlib.sha256(data).hexdigest()[:12]


def watch(cameras):
    """One owner's cameras, one picture at a time."""
    seen = collections.defaultdict(list)
    for turn in range(ROUNDS):
        start = time.time()
        for name, camera in cameras:
            try:
                now = ask(camera)
                if not seen[name] or seen[name][-1][1] != now:
                    seen[name].append((turn, now))
            except Exception as problem:
                seen[name].append((turn, type(problem).__name__))
            time.sleep(2)
        time.sleep(max(0, 60 - time.time() + start))
    return {name: [turn for turn, _ in looks] for name, looks in seen.items()}


def main(cameras, near):
    cameras, near = json.loads(pathlib.Path(cameras).read_text()), json.loads(pathlib.Path(near).read_text())
    owners = collections.defaultdict(list)
    for name, crossing, meters, _ in sorted(near["pairs"], key=lambda p: p[2]):
        camera = cameras[name]
        if near["crossings"][crossing]["crossingposition"] != "At Grade" or not ("still" in camera or "packed" in camera):
            continue
        mine = owners[camera["owner"]]
        if len(mine) < EACH and name not in dict(mine):
            mine.append((name, camera))
    with concurrent.futures.ThreadPoolExecutor(len(owners)) as pool:
        for owner, found in zip(owners, pool.map(watch, owners.values())):
            for name, turns in found.items():
                print("FRESH", owner, name, "new picture at minute", turns)


if __name__ == "__main__":
    main(*sys.argv[1:])
