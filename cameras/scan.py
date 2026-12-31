"""Looks once at every public camera on the list and notes what could be a gas price.

  python cameras/scan.py <catalog file> <file to write> [part/parts]

One picture from each camera, one at a time for each owner, with a pause in between.
Pictures stay in memory. What's kept is the numbers, where they were in the picture,
and brand names seen close by. None of it reaches the map: a person looks first.
"""
import json
import pathlib
import queue
import random
import re
import sys
import threading
import time
import zlib

import cv2

from finder import Finder, side
from pictures import picture
from reader import Reader, lit

PAUSE = 1.0  # seconds between two pictures from one owner
LIMIT = 75 * 60  # stop asking after this, and keep what there is
WORKERS = 4
LOW, HIGH = 190, 660  # cents
BRANDS = re.compile(r"(?i)maver|chevr|sincl|shell|exxon|mobil|conoco|phillip|texaco|valero|7.?elev|elevn|circle|costco|sam.?s|smith|walmart|murphy|love.?s|pilot|flying|speedw|marath|sunoco|wawa|sheetz|quik|qt|racet|kwik|holiday|casey|cenex|citgo|gulf|arco|76|thornt|buc|stripes|h.?e.?b|kum|^bp$|alon|amoco|kroger|raceway|safeway|meijer|getgo|cefco|diesel|unlead|regular|super|cash|credit|gas")


def due(cameras, day):
    """Today's cameras: each one within a kilometer of a station, and a seventh of the others."""
    return {name: c for name, c in cameras.items() if "station" in c or zlib.crc32(name.encode()) % 7 == day % 7}


def scale_for(shape, near=True):
    """How much to enlarge a picture: small signs in small pictures need it most.
    A sign farther off than 400 meters only shows when the camera is zoomed in on it."""
    wide = shape[1]
    if not near:
        return min(1.5, 1440 / wide)
    return 3.0 if wide <= 400 else 2.2 if wide <= 1000 else 1.5 if wide <= 1300 else 1.0 if wide <= 2000 else 2000 / wide


def look(finder, seen, near=True):
    prices, words = finder.prices(seen, scale_for(seen.shape, near))
    keep = [p for p in prices if p["share"] >= 0.05 and any(LOW <= int(d) <= HIGH for d in (p["digits"], *p["others"]))]
    return ([[p["digits"], p["share"], p["clear"], lit(seen, p["corners"]), [round(float(v), 1) for v in p["corners"].reshape(-1)], p["spot"], {d: s for d, s in p["others"].items() if s >= 0.05}] for p in keep[:12]],
            [[w, *(round(float(v)) for v in c.mean(axis=0))] for w, sure, c in words if sure > 0.6 and BRANDS.search(w) and len(w) < 24][:12])


def scan(cameras, finder_of=lambda: Finder(Reader(1), 1)):
    todo, done, out, end = {}, queue.Queue(maxsize=24), {}, time.time() + LIMIT
    for name, camera in random.sample(sorted(cameras.items()), len(cameras)):  # another order each day, should the time run out
        todo.setdefault(camera["owner"], []).append((name, camera))

    def fetch(mine):
        for name, camera in mine:
            start = time.time()
            if start > end:
                break
            try:
                seen = picture(camera)
                done.put((name, seen, None if seen is not None else "no picture"))
            except Exception as problem:  # a broken camera is normal
                done.put((name, None, f"{type(problem).__name__} {problem}"[:90]))
            time.sleep(max(0, PAUSE - (time.time() - start)))

    def work():
        finder = finder_of()
        while (job := done.get()) is not None:
            name, seen, problem = job
            row = {"at": int(time.time())}
            if problem:
                row["problem"] = problem
            else:
                try:
                    row["size"], row["light"] = [seen.shape[1], seen.shape[0]], round(float(seen.mean()))
                    prices, words = look(finder, seen, cameras[name].get("station", 9999) <= 400)
                    if prices:
                        row["prices"] = prices
                    if words:
                        row["words"] = words
                except Exception as problem:
                    row["problem"] = f"{type(problem).__name__} {problem}"[:90]
            out[name] = row

    cv2.setNumThreads(1)
    fetchers = [threading.Thread(target=fetch, args=(mine,)) for mine in todo.values()]
    workers = [threading.Thread(target=work) for _ in range(WORKERS)]
    for t in fetchers + workers:
        t.start()
    for t in fetchers:
        t.join()
    for _ in workers:
        done.put(None)
    for t in workers:
        t.join()
    return out


def mine(cameras, part, parts):
    """This machine's share. An owner's cameras all go to one machine, so its pause holds."""
    count = {}
    for c in cameras.values():
        count[c["owner"]] = count.get(c["owner"], 0) + 1
    load, goes = [0] * parts, {}
    for owner in sorted(count, key=lambda o: (-count[o], o)):
        goes[owner] = load.index(min(load))
        load[goes[owner]] += count[owner]
    return {k: c for k, c in cameras.items() if goes[c["owner"]] == part - 1}


def main(catalog, target, share="1/1"):
    cameras = due(json.loads(pathlib.Path(catalog).read_text()), int(time.time() // 86400))
    cameras = mine(cameras, *map(int, share.split("/")))
    start = time.time()
    out = scan(cameras)
    pathlib.Path(target).write_text(json.dumps(out, separators=(",", ":")))
    fine = [r for r in out.values() if "problem" not in r]
    print(f"{len(out)} cameras in {time.time() - start:.0f} seconds: {len(fine)} pictures, {sum('prices' in r for r in fine)} with something like a price")


if __name__ == "__main__":
    main(*sys.argv[1:])
