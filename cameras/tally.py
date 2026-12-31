"""Adds one day's look at all cameras to what earlier days saw, and lists the likely price signs.

  python cameras/tally.py <catalog> <folder with the day's parts> <signs.json, updated in place>

A number that turns up in the same spot on several days is probably a sign. Nothing here
reaches the map: a person looks at the picture, reads the brand and the fuel off the
sign, and then adds the camera to cameras.json.
"""
import json
import pathlib
import re
import sys
import time

from rules import average_for, possible, sensible

HERE = pathlib.Path(__file__).parent
AREAS = {"CA": "SCA", "WA": "SWA", "CO": "SCO", "TX": "STX", "MN": "SMN", "OR": "R50", "UT": "R40", "NM": "R30", "AL": "R30",
         "DE": "R1Y", "MD": "R1Y", "VA": "R1Z"}  # the others are in the Midwest, R20
KEEP = 21 * 24 * 3600
MOST = 12  # looks per spot
MOVED = ("turned a little", "turned away")  # what scan.py says of a camera that points elsewhere than before


def as_a_price(price, averages, state):
    """The same reading, as the likeliest number that regular or diesel could cost next to the area's averages, or None."""
    look = {"digits": price[0], "share": price[1], "others": price[6]}
    for fuel in ("regular", "diesel"):
        average = average_for(averages, AREAS.get(state, "R20"), fuel)
        fits = possible(look, average)
        if sensible(fits["digits"], average):
            return [fits["digits"], fits["share"], *price[2:6]]
    return None


def middle(corners):
    return sum(corners[0::2]) / 4, sum(corners[1::2]) / 4


def zone(price, size, dx=0, dy=0):
    """The part of the picture a number is in, in fortieths."""
    x, y = middle(price[4])
    return round(x / size[0] * 40) + dx, round(y / size[1] * 40) + dy


def printed(finds, catalog):
    """Where an owner's cameras print a clock or a name into their pictures: a spot with numbers in five of them or more."""
    where = {}
    for name, row in finds.items():
        for price in row.get("prices", []) if name in catalog else []:
            where.setdefault((catalog[name]["owner"], tuple(row["size"]), zone(price, row["size"])), set()).add(name)
    return {key for key, names in where.items() if len(names) >= 5}


def a_sign(price, row, name, camera, stamps):
    """Whether a number could be on a sign, not in a clock or a road's name."""
    if any(price[0] in (n[:3], n[-3:]) for n in re.findall(r"\d+", f"{camera['place']} {name}")):  # 3300 S can look like 3.30
        return False
    y = middle(price[4])[1] / row["size"][1]
    near = {(camera["owner"], tuple(row["size"]), zone(price, row["size"], a, b)) for a in (-1, 0, 1) for b in (-1, 0, 1)}
    return 0.05 < y < 0.95 and not near & stamps


def add(spots, price, at, size):
    """Puts one number with the spot it belongs to: the same place in the picture, give or take the wind."""
    digits, share, clear, color, corners, sure = price
    x, y = middle(corners)
    reach = max(10, 0.012 * size[0])
    for spot in spots:
        a, b = middle(spot["corners"])
        if spot["size"] == size and abs(a - x) < reach and abs(b - y) < reach * 0.6:
            break
    else:
        spot = {"size": size, "corners": corners, "best": 0, "seen": []}
        spots.append(spot)
    if share * clear * sure > spot["best"]:
        spot["best"], spot["corners"] = round(share * clear * sure, 3), corners
    spot["seen"] = [*spot["seen"], [at, digits, share, clear, color, sure]][-MOST:]


def score(spot):
    """More days and surer readings first. The same place on two days beats one clear look."""
    days = {look[0] // 86400 for look in spot["seen"]}
    return len(days) + max(look[2] * look[3] * look[5] for look in spot["seen"])


def tally(catalog, finds, before, averages, states, now):
    cameras, owners, stamps = dict(before.get("cameras", {})), {}, printed(finds, catalog)
    for name, row in finds.items():
        camera = catalog.get(name)
        if not camera:
            continue
        count = owners.setdefault(camera["owner"], {"cameras": 0, "pictures": 0, "moved": 0, "turning": 0})
        count["cameras"] += 1
        if "problem" in row:
            continue
        count["pictures"] += row.get("looks", 1)
        count["moved"] += row.get("view") in MOVED
        count["turning"] += "ways" in row
        kept = {**cameras.get(name, {"spots": []}), **{k: v for k, v in camera.items() if k != "owner"}, "owner": camera["owner"]}
        for price in row.get("prices", []):
            fits = as_a_price(price, averages, states[camera["owner"]])
            if fits and a_sign(price, row, name, camera, stamps):
                add(kept["spots"], fits, row["at"], row["size"])
        if kept["spots"]:
            if row.get("view") in MOVED or "ways" in row:
                kept["moved"] = row["at"]
            kept["words"] = [*{w[0]: w for w in [*kept.get("words", []), *row.get("words", [])]}.values()][-16:]  # each word where it was last
            cameras[name] = kept
    for name in list(cameras):
        spots = [{**s, "seen": [k for k in s["seen"] if k[0] > now - KEEP]} for s in cameras[name]["spots"]]
        spots = sorted((s for s in spots if s["seen"]), key=score, reverse=True)[:8]
        if spots and name in catalog:
            cameras[name]["spots"] = spots
        else:
            del cameras[name]
    ranked = sorted(cameras, key=lambda n: -score(cameras[n]["spots"][0]))
    return {"v": 1, "made": now, "looked": dict(sorted(owners.items())), "cameras": {n: cameras[n] for n in ranked}}


def main(catalog, folder, target):
    target = pathlib.Path(target)
    finds = {}
    for part in sorted(pathlib.Path(folder).glob("*.json")):
        finds.update(json.loads(part.read_text()))
    states = {o["id"]: o["state"] for o in json.loads((HERE / "owners.json").read_text())["owners"]}
    averages = json.loads((HERE.parent / "public/data/averages.json").read_text())
    before = json.loads(target.read_text()) if target.exists() else {}
    out = tally(json.loads(pathlib.Path(catalog).read_text()), finds, before, averages, states, int(time.time()))
    target.write_text(json.dumps(out, separators=(",", ":")) + "\n")
    looked = out["looked"].values()
    print(f"{sum(o['cameras'] for o in looked)} cameras, {sum(o['pictures'] for o in looked)} pictures, {sum(o['moved'] for o in looked)} had moved, {sum(o['turning'] for o in looked)} showed several directions, {len(out['cameras'])} with a number that could be a price")


if __name__ == "__main__":
    main(*sys.argv[1:])
