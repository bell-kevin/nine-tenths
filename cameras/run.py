"""One round: fetch each camera's picture once, read its prices, look at the
pages where an owner posts its own prices, and write

  prices.json    what the site shows
  looks.json     the readings behind it, so the next round can compare

Pictures stay in memory and are gone when the round ends.

  python cameras/run.py <folder with the last round's files, updated in place>
"""
import hashlib
import json
import pathlib
import sys
import time
import urllib.request
from email.utils import parsedate_to_datetime
from zoneinfo import ZoneInfo

import cv2
import numpy as np

import published
from reader import Reader, lit, moved
from rules import FAINT, average_for, clock_time, dated_today, face, in_order, sensible, settle

HERE = pathlib.Path(__file__).parent
AGENT = "gas-price-sign-reader/1.0"
OLD = 45 * 60
REMEMBER = 3 * 24 * 3600  # single readings; a price itself is kept for a week
PAUSE = 6  # seconds between two pictures from the same owner


def fetch(url):
    request = urllib.request.Request(url, headers={"User-Agent": AGENT})
    with urllib.request.urlopen(request, timeout=30) as answer:
        changed = answer.headers.get("Last-Modified")
        return answer.read(8_000_000), int(parsedate_to_datetime(changed).timestamp()) if changed else None


def look_at(camera, source, reader, memory, now, averages):
    """Adds this round's readings to the camera's memory and says how it went."""
    data, changed = fetch(camera["picture"])
    mark = hashlib.sha256(data).hexdigest()[:16]
    if mark == memory.get("mark"):
        return "same picture as last time"
    picture = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if picture is None:
        return "not a picture"
    high, wide = picture.shape[:2]
    if [wide, high] != camera.get("size", source["size"]):
        return f"unexpected size {wide} x {high}"
    memory["mark"] = mark
    printed = clock_time(reader.text(picture, source["clock"]), ZoneInfo(source["zone"]), now) if "clock" in source else None
    taken = printed or changed or now
    if "dates" in source and not any(dated_today(reader.text(picture, spot), ZoneInfo(source["zone"]), now) for spot in source["dates"]):
        return "today's date isn't in the picture"
    if not now - OLD <= taken <= now + 600:
        return f"picture is {round((now - taken) / 60)} minutes old"
    signs = camera["signs"]
    spots = list({json.dumps(s["corners"]): s for s in signs}.values())
    sharing = {s["fuel"]: [o for o in signs if o["corners"] == s["corners"]] for s in signs}
    step = reader.find(picture, spots, lambda sign, digits: any(sensible(digits, averages[s["fuel"]]) for s in sharing[sign["fuel"]]), memory.get("step", (0, 0)))
    memory["step"] = step
    said = [f"moved {step[0]}, {step[1]}"]
    for sign in spots:
        corners = moved(sign["corners"], step)
        look = {"at": taken, **reader.read(picture, corners)}
        if len(sharing[sign["fuel"]]) > 1:
            sign = face(sharing[sign["fuel"]], look["digits"], lit(picture, corners), averages) if look["share"] >= FAINT else None
            if not sign:
                said.append(f"no price showing ({look['digits']} {look['share']:.2f})")
                continue
        memory.setdefault("looks", {}).setdefault(sign["fuel"], []).append(look)
        said.append(f"{sign['fuel']} {look['digits']} ({look['share']:.2f}, clear {look['clear']:.2f}, then {look['others']})")
    return f"{'clock' if printed else 'no clock'}, {round((now - taken) / 60)} minutes old: " + "; ".join(said)


def main(folder):
    folder = pathlib.Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    setup = json.loads((HERE / "cameras.json").read_text())
    averages = json.loads((HERE.parent / "public/data/averages.json").read_text())
    kept = folder / "looks.json"
    memory = json.loads(kept.read_text()) if kept.exists() else {}
    memory = {k: memory.get(k, {}) for k in [c["id"] for c in setup["cameras"]] + [p["source"] for p in setup["published"]]}
    reader, last = Reader(), {}
    stations = {}

    for camera in setup["cameras"]:
        source, mine = setup["sources"][camera["source"]], memory[camera["id"]]
        known = {s["fuel"]: average_for(averages, source["area"], s["fuel"]) for s in camera["signs"]}
        time.sleep(max(0, last.get(camera["source"], 0) + PAUSE - time.time()))
        now = int(time.time())
        try:
            print(f"{camera['id']}: {look_at(camera, source, reader, mine, now, known)}")
        except Exception as problem:  # one broken camera must not stop the others
            print(f"{camera['id']}: {type(problem).__name__}: {problem}")
        last[camera["source"]] = time.time()

        prices = {}
        for sign in camera["signs"]:
            fuel = sign["fuel"]
            looks = [k for k in mine.get("looks", {}).get(fuel, []) if k["at"] > now - REMEMBER]
            mine.setdefault("looks", {})[fuel] = looks
            found = settle(looks, known[fuel], now, mine.get("prices", {}).get(fuel))
            if found and "hold" not in sign:
                prices[fuel] = found
        mine["prices"] = prices
        prices = in_order(prices)
        if prices:
            stations[camera["station"]] = {"source": camera["source"], "place": camera["place"], "prices": prices}

    for entry in setup["published"]:
        area = setup["sources"][entry["source"]]["area"]
        known = {fuel: average_for(averages, area, fuel) for fuel in entry["fuels"]}
        prices = published.ask(entry, memory[entry["source"]], known, lambda url: fetch(url)[0], int(time.time()))
        if prices:
            for station, place in entry["stations"].items():
                stations[station] = {"source": entry["source"], "place": place, "prices": prices}

    used = {s["source"] for s in stations.values()}
    sources = {k: {f: v[f] for f in ("kind", "name", "link")} for k, v in setup["sources"].items() if k in used}
    out = {"v": 1, "made": int(time.time()), "sources": sources, "stations": stations}
    (folder / "prices.json").write_text(json.dumps(out, separators=(",", ":")) + "\n")
    kept.write_text(json.dumps(memory, separators=(",", ":")) + "\n")
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main(sys.argv[1])
