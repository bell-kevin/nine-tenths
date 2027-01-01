"""Lists what the daily look at all cameras found: the likely price signs that aren't on the site yet.

  python cameras/finds.py [signs.json]

Without a file, it reads today's from the camera-finds branch. Open each picture, and read
the brand and the fuel off the sign before adding it to cameras.json. When it turns out to
be something else, add it to looked.json with the reason, and it isn't listed again.
"""
import json
import math
import pathlib
import sys
import time
import urllib.request

from tally import middle

HERE = pathlib.Path(__file__).parent
FINDS = "https://raw.githubusercontent.com/bell-kevin/nine-tenths/camera-finds/signs.json"
FAR = 400  # meters; from further away, digits are too small


def around(camera, stations):
    """The stations close to a camera, nearest first."""
    wide = 111320 * math.cos(math.radians(camera["lat"]))
    rows = [(round(math.hypot((r[1] - camera["lat"]) * 111320, (r[2] - camera["lng"]) * wide)), r[3] or "no brand", r[0]) for r in stations]
    return sorted(r for r in rows if r[0] < FAR)


def looked_at(name, spot, looked):
    """Whether someone looked at this spot before and saw that it's no use."""
    x, y = middle(spot["corners"])
    reach = 0.03 * spot["size"][0]
    return any(abs(at[0] - x) < reach and abs(at[1] - y) < reach for at in (row["at"] for row in looked if row["id"] == name))


def fresh(cameras, have, looked):  # `have` holds the names and addresses of the cameras on the site
    """The finds that nobody looked at yet, without the cameras that are read already."""
    for name, camera in cameras.items():
        spots = [s for s in camera["spots"] if not looked_at(name, s, looked)]
        if spots and not have & {name, camera.get("still"), camera.get("video")}:
            yield name, {**camera, "spots": spots}


def main(file=None):
    text = pathlib.Path(file).read_text() if file else urllib.request.urlopen(FINDS, timeout=60).read()
    cameras, listed = json.loads(text)["cameras"], json.loads((HERE / "cameras.json").read_text())["cameras"]
    have = {c.get(key) for c in listed if "swings" not in c for key in ("id", "picture", "video")} - {None}
    looked = json.loads((HERE / "looked.json").read_text())
    looked += [{"id": name, "at": middle(sum(s["corners"], []))} for name, camera in cameras.items()
               for c in listed if "swings" in c and c["video"] == camera.get("video") for s in c["signs"]]  # it can show more signs
    stations = [row for part in (HERE.parent / "public/data/stations").glob("*.json") for row in json.loads(part.read_text())]
    count = 0
    for name, camera in fresh(cameras, have, looked):
        near = around(camera, stations)
        if not near:
            continue
        count += 1
        print(f"\n{name}, {camera['place']}{time.strftime(', moved on %b %d', time.gmtime(camera['moved'])) if 'moved' in camera else ''}\n  {camera.get('still') or camera.get('video') or camera.get('packed')}")
        print("  near: " + ", ".join(f"{brand} {far} m ({station})" for far, brand, station in near[:4]))
        for spot in camera["spots"][:4]:
            seen = ", ".join(f"{look[1]}{' ' + look[4] if look[4] else ''} ({time.strftime('%b %d', time.gmtime(look[0]))})" for look in spot["seen"][-5:])
            print(f"  {seen}  corners {[[round(v, 1) for v in spot['corners'][i:i + 2]] for i in range(0, 8, 2)]}")
        if camera.get("words"):
            print("  words: " + ", ".join(word[0] for word in camera["words"]))
    print(f"\n{count} cameras to look at")


if __name__ == "__main__":
    main(*sys.argv[1:])
