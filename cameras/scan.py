"""Looks once at every public camera on the list and notes what could be a gas price.

  python cameras/scan.py <catalog file> <file to write> [part/parts] [views.npz of the days before]

One picture from each camera, one at a time for each owner, with a pause in between. A camera
that points elsewhere than on the days before gets a few more, for each direction it shows now.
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

import views
from finder import Finder, side
from pictures import picture, several
from reader import Reader, lit

PAUSE = 1.0  # seconds between two pictures from one owner
LIMIT = 75 * 60  # stop asking after this, and keep what there is
REFUSED = 40  # failures in a row, until an owner is left alone for the day
WORKERS = 4
MORE = 7  # more tries, for a camera that moved
AGAIN, LATER = 8, 60  # seconds between two of them: a video is live, and most still pictures are new once a minute
SETTLED = 3  # pictures of directions seen already, until a camera is done
TOURS = 3  # a camera with as many known directions turns all day, so each day it gets a look in each
WAYS = 8  # directions to remember
READS = 3  # pictures of one direction to look for signs in
DAY = 86400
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


class Turns:
    """What each camera has shown before and shows today, to tell when it points elsewhere."""

    def __init__(self, before):
        self.before, self.today, self.turning, self.one = before, {}, set(), threading.Lock()

    def first(self, name, owner, seen):
        """Compares the day's first picture with the views from earlier days, and says how it went."""
        small, now = self.view(owner, seen)
        old = self.before.get(name, [])
        said = [views.compare(v, small, now)[0] for _, v in old]
        how = next((h for h in ("same", "turned a little", "can't tell", "turned away") if h in said), "new")
        self.today[name] = {"how": how, "ways": [[now, 1]], "again": 0, "met": {i for i, h in enumerate(said) if h in ("same", "turned a little")}}
        if how in ("turned a little", "turned away") or len(old) >= TOURS:
            self.turning.add(name)
        return how

    def more(self, name, owner, seen):
        """Whether another picture, a little later, is worth reading: not when that direction was read often enough."""
        small, now = self.view(owner, seen)
        with self.one:
            today = self.today[name]
            way = next((w for w in today["ways"] if views.compare(w[0], small, now)[0] == "same"), None)
            if way:
                way[1] += 1
                today["again"] += 1
            else:
                today["ways"].append(way := [now, 1])
                today["again"] = 0
                today["met"] |= {i for i, (_, v) in enumerate(self.before.get(name, [])) if views.compare(v, small, now)[0] in ("same", "turned a little")}
            if today["again"] >= SETTLED or len(today["ways"]) >= WAYS:
                self.turning.discard(name)
            return way[1] <= READS

    def view(self, owner, seen):
        small = views.gray(seen)
        printed, now = self.before.get(f"print {owner}"), views.view(small)
        return small, views.without(now, printed[0][1]) if printed else now

    def after(self, now):
        """Every camera's views for the next days: today's, and the older ones that it may turn back to."""
        out = {}
        for name, today in self.today.items():
            old, ways = self.before.get(name, []), [w[0] for w in today["ways"] if len(w[0][0]) >= views.ENOUGH]
            if today["how"] == "can't tell" and len(ways) == 1 and len(ways[0][0]) < 0.6 * len(old[-1][1][0]):
                ways = []  # fog or snow, perhaps, and then the view from before is the better one
            left = [(at, v) for i, (at, v) in enumerate(old) if at > now - 30 * DAY and i not in today["met"]]
            if some := (left + [(now, w) for w in ways])[-WAYS:]:
                out[name] = some
        return out


def scan(cameras, finder_of=lambda: Finder(Reader(1), 1), before=None):
    todo, done, out, end = {}, queue.Queue(maxsize=24), {}, time.time() + LIMIT
    turns, waiting, change = Turns(before or {}), dict.fromkeys({c["owner"] for c in cameras.values()}, 0), threading.Condition()
    for name, camera in random.sample(sorted(cameras.items()), len(cameras)):  # another order each day, should the time run out
        todo.setdefault(camera["owner"], []).append((name, camera))

    def hand_over(name, seen, problem, first):
        with change:
            waiting[cameras[name]["owner"]] += 1
        done.put((name, seen, problem, first))

    def fetch(mine):
        last, failed = {}, 0
        for name, camera in mine:
            last[name] = start = time.time()
            if start > end or failed >= REFUSED:
                break
            try:
                seen = picture(camera)
                failed = 0
                hand_over(name, seen, None if seen is not None else "no picture", True)
            except Exception as problem:  # a broken camera is normal
                failed += 1
                hand_over(name, None, f"{type(problem).__name__} {problem}"[:90], True)
            time.sleep(max(0, PAUSE - (time.time() - start)))
        tries = dict.fromkeys(last, 0)
        while True:  # those that point elsewhere than before, until they've shown all their directions
            with change:
                change.wait_for(lambda: not waiting[mine[0][1]["owner"]])
                left = [(name, camera) for name, camera in mine if name in turns.turning and tries[name] < MORE]
            if not left or time.time() > end:
                break
            for name, camera in left:
                start = time.time()
                if start < last[name] + (AGAIN if "video" in camera else LATER):
                    continue
                last[name], tries[name] = start, tries[name] + 1
                try:
                    for seen in several(camera):
                        hand_over(name, seen, None, False)
                except Exception:
                    pass
                time.sleep(max(0, PAUSE - (time.time() - start)))
            time.sleep(PAUSE / 2)

    def work():
        finder = finder_of()
        while (job := done.get()) is not None:
            name, seen, problem, first = job
            row = out.setdefault(name, {}) if first or name in out else {}
            owner = cameras[name]["owner"]
            try:
                if first:
                    row["at"] = int(time.time())
                if problem:
                    row["problem"] = problem
                elif first:
                    row["size"], row["light"] = [seen.shape[1], seen.shape[0]], round(float(seen.mean()))
                    row["view"] = turns.first(name, owner, seen)
                if not problem and (first or turns.more(name, owner, seen) and row.get("size") == [seen.shape[1], seen.shape[0]]):
                    prices, words = look(finder, seen, cameras[name].get("station", 9999) <= 400)
                    row["looks"] = row.get("looks", 0) + 1
                    if prices:
                        row["prices"] = row.get("prices", []) + prices
                    if words:
                        row["words"] = row.get("words", []) + words
            except Exception as problem:
                if first:
                    row["problem"] = f"{type(problem).__name__} {problem}"[:90]
            with change:
                waiting[owner] -= 1
                change.notify_all()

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
    for name, today in turns.today.items():
        if len(today["ways"]) > 1:
            out[name]["ways"] = len(today["ways"])
    return out, turns.after(int(time.time()))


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


def main(catalog, target, share="1/1", before=None):
    cameras = due(json.loads(pathlib.Path(catalog).read_text()), int(time.time() // 86400))
    cameras = mine(cameras, *map(int, share.split("/")))
    start = time.time()
    out, after = scan(cameras, before=views.load(before) if before else None)
    pathlib.Path(target).write_text(json.dumps(out, separators=(",", ":")))
    views.save(pathlib.Path(target).with_suffix(".npz"), after)
    fine = [r for r in out.values() if "problem" not in r]
    print(f"{len(out)} cameras in {time.time() - start:.0f} seconds: {len(fine)} pictures, {sum('prices' in r for r in fine)} with something like a price")
    said = [r["view"] for r in out.values() if "view" in r]
    print(", ".join(f"{how}: {said.count(how)}" for how in sorted(set(said))) + f"; {sum('ways' in r for r in out.values())} showed several directions")


if __name__ == "__main__":
    main(*sys.argv[1:])
