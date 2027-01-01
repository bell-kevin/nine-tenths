"""One round: get each camera's picture once, read its prices, look at the
pages where an owner posts its own prices, and write

  prices.json    what the site shows
  looks.json     the readings behind it, so the next round can compare

Pictures stay in memory and are gone when the round ends.

  python cameras/run.py <folder with the last round's files, updated in place>
"""
import hashlib
import json
import pathlib
import queue
import sys
import threading
import time
from email.utils import parsedate_to_datetime
from zoneinfo import ZoneInfo

import numpy as np

import pictures
import published
import views
from reader import Reader, lit, moved
from rules import FAINT, average_for, clock_time, face, good, in_order, in_turns, outdated, possible, sensible, settle, with_nitro

HERE = pathlib.Path(__file__).parent
OLD = 45 * 60
REMEMBER = 3 * 24 * 3600  # single readings; a price itself is kept for a week
PAUSE = 4  # seconds between two pictures from the same owner
TRIES, SWING = 30, 5  # for a camera that swings around all day: how often to look whether it faces its sign, and how many seconds apart
LONG, ROUND = 150, 7 * 60  # the most seconds to spend on that, and to wait for all pictures: a slow owner must not hold up the others
NOTHING = {"digits": "", "share": 0, "clear": 0}
KNOWN = 6  # views to remember of each camera, by day, by night and in between
STALE = 10 * 24 * 3600  # when a camera hasn't shown a known view for so long, start over


def newest(camera):
    """The camera's picture, a mark that tells it from the last one, and when its owner says it was taken."""
    if "picture" not in camera:
        picture = pictures.picture({k: camera[k] for k in ("video", "packed") if k in camera})
        return picture, None if picture is None else hashlib.sha256(picture.tobytes()).hexdigest()[:16], None
    data, headers = pictures.get(camera["picture"], timeout=30)
    changed = headers.get("Last-Modified")
    return pictures.decode(data), hashlib.sha256(data).hexdigest()[:16], int(parsedate_to_datetime(changed).timestamp()) if changed else None


def faces(memory, picture, now):
    """Whether a camera that swings around is turned to its sign, going by the views in which the sign was read before."""
    return bool(memory.get("views")) and place({"views": memory["views"]}, picture, now)[1] is not None


def add(kept, picture):
    """Keep a picture, but no more than two from each direction."""
    small = views.gray(picture)
    seen = views.view(small)
    if sum(views.compare(before, small, seen)[0] == "same" for _, before in kept) < 2:
        kept.append((picture, seen))


def swinging(cameras, memory):
    """Pictures from cameras that never stand still, in turn: (camera, [the one in which it faces its sign]),
    or two from each direction, when it's new or wasn't seen to face it."""
    films = {}
    for camera in cameras:
        films.setdefault(camera["video"], ([], []))[0].append(camera)
    end, problem = time.monotonic() + LONG, None
    for i in range(TRIES):
        start = time.time()
        for video, (left, kept) in films.items():
            if not left or time.monotonic() > end:
                continue
            try:
                picture = pictures.frame(video, 6)
            except Exception as trouble:  # the next try may work
                picture, problem = None, trouble
            if picture is not None:
                add(kept, picture)
                for camera in [c for c in left if faces(memory[c["id"]], picture, int(time.time()))]:
                    left.remove(camera)
                    yield camera, [picture]
            time.sleep(1)
        if not any(left for left, _ in films.values()) or time.monotonic() > end:
            break
        if i >= 2 and not any(kept for _, kept in films.values()):
            print(f"{len(films)} cameras that swing around don't answer: {type(problem).__name__}: {problem}")
            break
        time.sleep(max(0, SWING - (time.time() - start)))
    for left, kept in films.values():
        for camera in left:
            yield camera, [picture for picture, _ in kept]


def tune(camera, some, reader, averages):
    """Trial: the corners with which each sign reads best."""
    import itertools
    likely = lambda sign, digits: sensible(digits, averages[sign["fuel"]])
    try:
        top = [max(reader.clearest(p, camera["signs"], likely).values()) for p in some]
        picture = some[int(np.argmax(top))]
        print("TUNE", camera["id"], [round(float(v), 2) for v in top])
        step = reader.find(picture, camera["signs"], likely, (0, 0), False)
        for sign in camera["signs"]:
            (x0, y0), (x1, y1), (x2, y2), (x3, y3) = moved(sign["corners"], step)
            w, h, rows = x1 - x0, y3 - y0, []
            for l, r, u, d in itertools.product((-0.1, -0.03, 0.04), (-0.15, -0.08, 0, 0.08), (-0.25, -0.1, 0.05), (-0.05, 0.1, 0.25)):
                c = [[x0 + l * w, y0 + u * h], [x1 + r * w, y1 + u * h], [x2 + r * w, y2 + d * h], [x3 + l * w, y3 + d * h]]
                k = reader.read(picture, c)
                rows.append((k["digits"], round(k["share"], 2), round(k["clear"], 2), [[round(x - step[0], 1), round(y - step[1], 1)] for x, y in c]))
            rows.sort(key=lambda r: -min(r[1], 3 * (r[2] - 0.7)) if r[0] else 0)
            said = {}
            for r in rows:
                said[r[0]] = said.get(r[0], 0) + 1
            print("TUNE", camera["id"], sign["fuel"], step, sorted(said.items(), key=lambda s: -s[1])[:5])
            for r in rows[:5]:
                print("    TUNE", *r)
        return picture
    except Exception as trouble:
        print("TUNE", trouble)
        return some[0]


def facing(camera, some, reader, averages):
    """Of several pictures, one in which all of the camera's signs read well, or None."""
    likely = lambda sign, digits: sensible(digits, averages[sign["fuel"]])
    some = some and isinstance(reader, Reader) and [tune(camera, some, reader, averages)] + some or some
    if len(some) > 3:  # a quick look at all of them first
        some = sorted(some, key=lambda picture: -max(reader.clearest(picture, camera["signs"], likely).values()))[:3]
    best, most = None, 0
    for picture in some if len(some) > 1 else []:
        step = reader.find(picture, camera["signs"], likely, (0, 0), False)
        looks = [possible(reader.read(picture, moved(s["corners"], step)), averages[s["fuel"]]) for s in camera["signs"]]
        sure = min(k["share"] if good(k) and likely(s, k["digits"]) else 0 for s, k in zip(camera["signs"], looks))
        if sure > most:
            best, most = picture, sure
        if most > 0.5:
            break
    return some[0] if len(some) == 1 else best


def collect(cameras, memory):
    """Every camera's newest picture, as they come in: one at a time from each owner, with a pause in between."""
    owners, done = {}, queue.Queue(maxsize=8)
    for camera in cameras:
        owners.setdefault(camera["source"], []).append(camera)

    def ask(mine):
        for camera in [c for c in mine if "swings" not in c]:
            start = time.time()
            try:
                done.put((camera, *newest(camera), None))
            except Exception as problem:  # one broken camera must not stop the others
                done.put((camera, None, None, None, f"{type(problem).__name__}: {problem}"))
            time.sleep(max(0, PAUSE - (time.time() - start)))
        swings = {c["id"]: c for c in mine if "swings" in c}
        try:
            for camera, some in swinging(list(swings.values()), memory):
                done.put((swings.pop(camera["id"]), some, None, None, None if some else "no picture"))
        except Exception as problem:
            for camera in swings.values():
                done.put((camera, None, None, None, f"{type(problem).__name__}: {problem}"))

    for mine in owners.values():
        threading.Thread(target=ask, args=(mine,), daemon=True).start()
    end, left = time.monotonic() + ROUND, {c["id"]: c for c in cameras}
    while left:
        try:
            camera, *rest = done.get(timeout=max(0.01, end - time.monotonic()))
        except queue.Empty:
            yield from ((c, None, None, None, "no picture in time") for c in left.values())
            return
        del left[camera["id"]]
        yield camera, *rest


def place(memory, picture, now):
    """Where the signs are in this picture: (what happened, a matrix for the corners, what to remember when a price confirms it).

    The matrix is None when the camera seems to point elsewhere. A view is only remembered along
    with a price that was read in it, so it stands for the corners in cameras.json."""
    small, scale = views.gray(picture), picture.shape[1] / views.WIDE
    seen = views.view(small)
    known = [k for k in memory.get("views", []) if k["at"] > now - STALE]
    memory["views"] = known
    said = [(k, *views.compare(views.unpacked(k["view"]), small, seen)) for k in known]
    if not said:
        return "new", np.eye(2, 3), seen
    for how in ("same", "turned a little"):
        for k, what, turn in said:
            if what == how:
                over = np.float64([[1, 0, turn[0, 2] * scale], [0, 1, turn[1, 2] * scale]])
                over[:, :2] = turn[:, :2]
                k["at"] = now
                return how, over @ np.vstack([k["turn"], [0, 0, 1]]), seen
    return next((how for how in ("can't tell", "turned away") if how in [s[1] for s in said])), None, seen


def confirmed(memory, seen, over, step, now):
    """Remembers a view in which each sign gave its own price. One like it that's known already is enough."""
    if len(seen[0]) < views.ENOUGH or any(views.alike(views.unpacked(k["view"]), seen) for k in memory["views"]):
        return
    turn = over + np.float64([[0, 0, step[0]], [0, 0, step[1]]])
    newest = sorted(memory["views"], key=lambda k: -k["at"])[:KNOWN - 1]
    memory["views"] = [{"at": now, "turn": np.round(turn, 5).tolist(), "view": views.packed(seen)}, *newest]


def expected(digits, price, sign):
    """Whether a reading says what the sign said before."""
    return bool(price) and digits in (str(price["tenths"])[:3], str(price["tenths"] // 10 - sign.get("turns", 0)))


def look_at(camera, source, reader, memory, now, averages, picture, mark, changed):
    """Adds this round's readings to the camera's memory and says how it went."""
    memory.pop("seen", None)
    if picture is None:
        return "not a picture"
    if mark == memory.get("mark"):
        return "same picture as last time"
    high, wide = picture.shape[:2]
    if [wide, high] != camera.get("size", source["size"]):
        return f"unexpected size {wide} x {high}"
    memory["mark"] = mark
    printed = clock_time(reader.text(picture, source["clock"]), ZoneInfo(source["zone"]), now) if "clock" in source else None
    taken = printed or changed or now
    dates = [reader.text(picture, spot) for spot in source.get("dates", [])]
    if dates and outdated(dates, ZoneInfo(source["zone"]), now):
        return f"the date in the picture isn't today's: {dates}"
    if not now - OLD <= taken <= now + 600:
        return f"picture is {round((now - taken) / 60)} minutes old"
    if isinstance(reader, Reader) and "swings" not in camera and camera["source"] in ("missouri", "austin") and camera["id"][:9] in ("missouri-", "austin-12"):
        tune(camera, [picture], reader, averages)
    how, over, seen = place(memory, picture, now)
    lies = np.eye(2, 3) if over is None else over
    signs = [{**s, "corners": (np.float64(s["corners"]) @ lies[:, :2].T + lies[:, 2]).tolist()} for s in camera["signs"]]
    if not all(0 <= x < wide and 0 <= y < high for s in signs for x, y in s["corners"]):
        return f"{how}: the sign is out of the picture"
    spots = list({json.dumps(s["corners"]): s for s in signs}.values())
    sharing = {s["fuel"]: [o for o in signs if o["corners"] == s["corners"]] for s in signs}
    step = reader.find(picture, spots, lambda sign, digits: any(sensible(digits, averages[s["fuel"]]) for s in sharing[sign["fuel"]]), (0, 0) if memory["views"] else memory.get("step", (0, 0)), how in ("same", "turned a little"))
    memory["step"] = step
    said, read = [f"{how}, moved {step[0]}, {step[1]}"], {}
    for sign in spots:
        corners = moved(sign["corners"], step)
        look = {"at": taken, **reader.read(picture, corners)}
        if len(sharing[sign["fuel"]]) > 1:
            sign = face(sharing[sign["fuel"]], look["digits"], lit(picture, corners), averages) if look["share"] >= FAINT else None
            if not sign:
                said.append(f"no price showing ({look['digits']} {look['share']:.2f})")
                continue
        else:
            look = possible(look, averages[sign["fuel"]])
        text = f"{sign['fuel']} {look['digits']} ({look['share']:.2f}, clear {look['clear']:.2f}, then {look['others']})"
        if over is None and not expected(look["digits"], memory.get("prices", {}).get(sign["fuel"]), sign):
            said.append(f"left out {text}")  # a camera that points elsewhere can have another number in the same spot
            continue
        memory.setdefault("looks", {}).setdefault(sign["fuel"], []).append(look)
        read[sign["fuel"]] = look
        said.append(text)
    memory["seen"] = read, seen, lies, step
    return f"{'clock' if printed else 'no clock'}, {round((now - taken) / 60)} minutes old: " + "; ".join(said)


def main(folder):
    folder = pathlib.Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    setup = json.loads((HERE / "cameras.json").read_text())
    averages = json.loads((HERE.parent / "public/data/averages.json").read_text())
    kept = folder / "looks.json"
    memory = json.loads(kept.read_text()) if kept.exists() else {}
    memory = {k: memory.get(k, {}) for k in [c["id"] for c in setup["cameras"]] + [p["source"] for p in setup["published"]]}
    reader, stations, seen = Reader(), {}, {}

    for camera, picture, mark, changed, problem in collect(setup["cameras"], memory):
        source, mine = setup["sources"][camera["source"]], memory[camera["id"]]
        known = {s["fuel"]: average_for(averages, source["area"], s["fuel"]) for s in camera["signs"]}
        now = int(time.time())
        try:
            if "swings" in camera and picture:
                picture = facing(camera, picture, reader, known)
                problem = None if picture is not None else "didn't turn to the sign"
                mark = now
            print(f"{camera['id']}: {problem or look_at(camera, source, reader, mine, now, known, picture, mark, changed)}", flush=True)
        except Exception as problem:  # nor must one odd picture
            print(f"{camera['id']}: {type(problem).__name__}: {problem}")

        prices = {}
        for sign in camera["signs"]:
            fuel = sign["fuel"]
            looks = [k for k in mine.get("looks", {}).get(fuel, []) if k["at"] > now - REMEMBER]
            mine.setdefault("looks", {})[fuel] = looks
            before = mine.get("prices", {}).get(fuel)
            found = in_turns(looks, sign["turns"], known[fuel], now, before) if "turns" in sign else settle(looks, known[fuel], now, before)
            if found and "hold" not in sign:
                prices[fuel] = found
        mine["prices"] = prices
        read, *rest = mine.pop("seen", [{}])
        sure = [expected(read[s["fuel"]]["digits"], prices.get(s["fuel"]), s) for s in camera["signs"] if "hold" not in s and good(read.get(s["fuel"], NOTHING))]
        if sure and all(sure):
            confirmed(mine, *rest, now)
        prices = in_order(prices)
        if prices:
            seen[camera["id"]] = {"source": camera["source"], "place": camera["place"], "prices": with_nitro(prices, camera["signs"]) if camera.get("brand") == "Maverik" else prices}

    for camera in setup["cameras"]:  # in the list's own order, whichever picture came first
        if camera["id"] in seen:
            stations[camera["station"]] = seen[camera["id"]]

    for entry in setup["published"]:
        area = setup["sources"][entry["source"]]["area"]
        known = {fuel: average_for(averages, area, fuel) for fuel in entry["fuels"]}
        prices = published.ask(entry, memory[entry["source"]], known, lambda url: pictures.get(url, timeout=30)[0], int(time.time()))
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
