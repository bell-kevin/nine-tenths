"""Tells whether a road camera has moved since an earlier picture, without keeping the picture.

What's kept is a "view": up to 120 spots with a corner or a texture, and 16 bytes each for
what the picture looks like around them (SIFT, cut down to one bit per number). Buildings,
poles and painted lines give the same spots again tomorrow, and cars don't. When a camera
turns a little, all of its spots shift together. When it turns away, none of them fit.
"""
import cv2
import numpy as np

WIDE = 640  # every picture is brought to this width first
CELLS = (8, 5)
EACH = 3  # spots per cell, so one busy tree doesn't take them all
SAME = 40  # of 128 bits; two spots that differ in more aren't the same thing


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
            keep.append((round(k.pt[0] * 16) / 16, round(k.pt[1] * 16) / 16, round(k.size * 16) / 16, k.octave))
    spots = np.float64(keep).reshape(-1, 4)
    return spots, marks(small, spots) if keep else np.zeros((0, 16), np.uint8)


def still(old, small, steps=((0, 0),)):
    """For each step: in how many bits each old spot differs from what's there now."""
    spots, before = old
    moved = np.concatenate([spots + (dx, dy, 0, 0) for dx, dy in steps])
    now = marks(small, moved).reshape(len(steps), len(spots), 16)
    return np.bitwise_count(now ^ before[None]).sum(axis=2, dtype=np.int32)


def apart(one, other):
    """In how many of the 128 bits each mark differs from each other one."""
    return np.bitwise_count(one[:, None] ^ other[None]).sum(axis=2, dtype=np.int32)


def pairs(old, new):
    """Which spots look the same in both views: each the other's best, and clearly better than the next."""
    if min(len(old[0]), len(new[0])) < 8:
        return np.zeros((0, 2), int)
    far = apart(old[1], new[1])
    there, back, here = far.argmin(axis=1), far.argmin(axis=0), np.arange(len(far))
    best, second = far[here, there], np.partition(far, 1, axis=1)[:, 1]
    fine = (back[there] == here) & (best <= SAME) & (best <= 0.85 * second)
    return np.stack([here[fine], there[fine]], axis=1)
