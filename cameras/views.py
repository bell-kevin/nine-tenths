"""Tells whether a road camera has moved since an earlier picture, without keeping the picture.

What's kept is a "view": up to 80 spots with a corner or a texture, and 16 bytes each for
what the picture looks like around them (SIFT, cut down to one bit per number). Then a new
picture is asked, spot by spot, whether it still looks like that there. Buildings, poles
and painted lines do, in sun, in rain and with other cars on the road. In a trial with 1,800
cameras, one that stood still kept four of five spots, and one that pointed elsewhere one
of fourteen, by chance. When a camera turns only a little, all spots shift together.

  python cameras/views.py <catalog> <folder with the day's parts> <views.npz, updated in place>
"""
import base64
import json
import pathlib
import sys
import time

import cv2
import numpy as np

WIDE = 640  # every picture is brought to this width first
CELLS = (8, 5)
EACH = 2  # spots per cell, so one busy tree doesn't take them all
ALIKE = 40  # of 128 bits; spots that differ in more don't look the same
SAME, GONE = 0.35, 0.18  # of the spots
ENOUGH = 24  # spots, to say anything
STEPS = [(x, y) for x in (0, -4, 4) for y in (0, -4, 4)]  # wind and heat move a view that much


def gray(picture):
    high, wide = picture.shape[:2]
    small = cv2.resize(picture, (WIDE, round(high * WIDE / wide)), interpolation=cv2.INTER_AREA if wide > WIDE else cv2.INTER_LINEAR)
    return cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)


def marks(small, spots):
    """The 16 bytes for each spot, given as rows of x, y, size and level."""
    keys = [cv2.KeyPoint(float(x), float(y), float(size), 0.0, 1.0, int(level)) for x, y, size, level in spots]
    kept, found = cv2.SIFT_create().compute(small, keys)
    if len(kept) != len(keys):
        raise ValueError("a spot is missing")
    return np.packbits(found > np.median(found, axis=1, keepdims=True), axis=1)


def view(small):
    """(spots, marks) of a gray picture."""
    room, keep, taken = {}, [], set()
    for k in sorted(cv2.SIFT_create(nfeatures=900, contrastThreshold=0.02).detect(small, None), key=lambda k: -k.response):
        cell = int(k.pt[0] / WIDE * CELLS[0]), int(k.pt[1] / small.shape[0] * CELLS[1])
        spot = round(k.pt[0]), round(k.pt[1])
        if room.get(cell, 0) < EACH and spot not in taken:
            room[cell] = room.get(cell, 0) + 1
            taken.add(spot)
            keep.append((*(round(v * 16) / 16 for v in (*k.pt, k.size)), k.octave))
    spots = np.float64(keep).reshape(-1, 4)
    return spots, marks(small, spots) if keep else np.zeros((0, 16), np.uint8)


def differ(one, other):
    """In how many of the 128 bits each mark differs from each other one."""
    return np.bitwise_count(one[:, None] ^ other[None]).sum(axis=2, dtype=np.int32)


def still(old, small):
    """The part of an earlier view's spots that look the same in this picture, and the small step where most of them do."""
    spots, before = old
    if not len(spots):
        return 0.0, STEPS[0]
    now = marks(small, np.concatenate([spots + (x, y, 0, 0) for x, y in STEPS])).reshape(len(STEPS), len(spots), 16)
    left = (np.bitwise_count(now ^ before[None]).sum(axis=2) <= ALIKE).mean(axis=1)
    return float(left.max()), STEPS[int(left.argmax())]


def shift(old, new):
    """How a view that turned or zoomed a little lies over the new one, as a 2 x 3 matrix in 640-wide pixels, or None."""
    if min(len(old[0]), len(new[0])) < ENOUGH:
        return None
    far = differ(old[1], new[1])
    there, back, here = far.argmin(axis=1), far.argmin(axis=0), np.arange(len(far))
    best, second = far[here, there], np.partition(far, 1, axis=1)[:, 1]
    fine = (back[there] == here) & (best <= ALIKE) & (best <= 0.85 * second)
    if fine.sum() < 9:
        return None
    a, b = np.float32(old[0][here[fine], :2]), np.float32(new[0][there[fine], :2])
    cv2.setRNGSeed(1)
    turn, fits = cv2.estimateAffinePartial2D(a, b, method=cv2.RANSAC, ransacReprojThreshold=4)
    if turn is None or fits.sum() < 9:
        return None
    a = a[fits.ravel() > 0]
    if len({(x // 80, y // 80) for x, y in a}) < 6 or not 0.5 < np.hypot(*turn[:, 0]) < 2:  # a logo in one corner isn't a view
        return None
    return turn


def compare(old, small, new):
    """An earlier view next to a new picture and its own view: "same", "turned a little", "turned away"
    or "can't tell", and for the first two, how the earlier view lies over the picture (a 2 x 3 matrix)."""
    left, step = still(old, small)
    if left >= SAME and step == STEPS[0]:
        return "same", np.eye(2, 3)
    turn = shift(old, new)
    if turn is not None:
        middle = np.float32([WIDE / 2, small.shape[0] / 2, 1])
        little = np.hypot(*(turn @ middle - middle[:2])) < 8 and abs(np.hypot(*turn[:, 0]) - 1) < 0.02
        return "same" if little else "turned a little", turn
    if left >= SAME:
        return "same", np.float64([[1, 0, step[0]], [0, 1, step[1]]])
    # In fog or in the dark there's little to see. That says nothing about where the camera points.
    if left <= GONE and len(old[0]) >= ENOUGH and len(new[0]) >= max(ENOUGH, 0.6 * len(old[0])):
        return "turned away", None
    return "can't tell", None


def alike(one, other):
    """Whether two views show the same direction in the same light, without a picture of either."""
    turn = shift(one, other)
    return turn is not None and np.abs(turn - np.eye(2, 3))[:, 2].max() < 6


def stamps(views):
    """What an owner prints into its pictures, such as a logo or "camera not available": spots that several cameras share."""
    views = [v for v in views if len(v[0])][:60]
    if len(views) < 4:
        return np.zeros((0, 4)), np.zeros((0, 16), np.uint8)
    spots, bits = np.concatenate([v[0] for v in views]), np.concatenate([v[1] for v in views])
    whose = np.concatenate([[i] * len(v[0]) for i, v in enumerate(views)])
    keep = []
    for i in range(len(spots)):
        near = np.nonzero((np.abs(spots[:, :2] - spots[i, :2]) < 3).all(axis=1))[0]
        near = near[np.bitwise_count(bits[near] ^ bits[i]).sum(axis=1) <= 28]
        if len(set(whose[near])) >= max(3, 0.06 * len(views)) and not any(np.abs(spots[k, :2] - spots[i, :2]).max() < 1 and np.array_equal(bits[k], bits[i]) for k in keep):
            keep.append(i)
    return spots[keep], bits[keep]


def without(view, printed):
    """A view without the owner's own print."""
    spots, bits = view
    if not len(spots) or not len(printed[0]):
        return view
    near = (np.abs(spots[:, None, :2] - printed[0][None, :, :2]) < 4).all(axis=2)
    keep = ~(near & (differ(bits, printed[1]) <= 34)).any(axis=1)
    return spots[keep], bits[keep]


def packed(view):
    """A view as text, for a file in JSON."""
    return base64.b64encode(np.float32(view[0][:, :3]).tobytes() + np.int32(view[0][:, 3]).tobytes() + view[1].tobytes()).decode()


def unpacked(text):
    data = base64.b64decode(text)
    n = len(data) // 32
    place, level = np.frombuffer(data, np.float32, 3 * n).reshape(n, 3), np.frombuffer(data, np.int32, n, 12 * n)
    return np.column_stack([np.float64(place), level]), np.frombuffer(data, np.uint8, 16 * n, 16 * n).reshape(n, 16)


def save(file, views):
    """Writes {name: [(when it was last seen, view), ...]} to one small file."""
    rows = [(name, at, *view) for name, some in sorted(views.items()) for at, view in some]
    spots = np.concatenate([r[2] for r in rows] or [np.zeros((0, 4))])
    np.savez_compressed(file, names=np.array([r[0] for r in rows], dtype=str), at=np.array([r[1] for r in rows], dtype=np.int64), count=np.array([len(r[2]) for r in rows], dtype=np.int64),
                        place=np.uint16(spots[:, :3] * 16), level=np.int32(spots[:, 3]), marks=np.concatenate([r[3] for r in rows] or [np.zeros((0, 16), np.uint8)]))


def load(file):
    if not pathlib.Path(file).exists():
        return {}
    with np.load(file) as packed:
        data = {k: packed[k] for k in packed.files}
    spots, out, start = np.column_stack([data["place"] / 16, np.float64(data["level"])]), {}, 0
    for name, at, count in zip(data["names"], data["at"], data["count"]):
        out.setdefault(str(name), []).append((int(at), (spots[start:start + count], data["marks"][start:start + count])))
        start += count
    return out


def merged(before, parts, owners):
    """All views after today's look: those of cameras that were looked at come from the parts. Under
    "print <owner>" goes what the owner prints into its pictures, and no view keeps any of that."""
    views = {name: some for name, some in {**before, **parts}.items() if name in owners}
    out, mine = {}, {}
    for name in sorted(views):
        mine.setdefault(owners[name], []).append(name)
    for owner, names in mine.items():
        known = [v for _, v in before.get(f"print {owner}", [])][:1]
        some = [views[n][-1][1] for n in names[::max(1, len(names) // 60)]]
        fresh = stamps([without(v, known[0]) for v in some] if known else some)
        printed = tuple(np.concatenate([a, b])[-800:] for a, b in zip(known[0], fresh)) if known else fresh
        out[f"print {owner}"] = [(0, printed)]
        for name in names:
            left = [(at, without(v, printed)) for at, v in views[name]]
            if left := [(at, v) for at, v in left if len(v[0]) >= ENOUGH]:
                out[name] = left
    return out


def main(catalog, folder, target):
    owners = {name: c["owner"] for name, c in json.loads(pathlib.Path(catalog).read_text()).items()}
    parts = {}
    for part in sorted(pathlib.Path(folder).glob("*.npz")):
        parts.update(load(part))
    start = time.time()
    out = merged(load(target), parts, owners)
    save(target, out)
    print(f"{sum(map(len, out.values()))} views of {len(out)} cameras, {pathlib.Path(target).stat().st_size / 1e6:.0f} MB, {time.time() - start:.0f} seconds")


if __name__ == "__main__":
    main(*sys.argv[1:])
