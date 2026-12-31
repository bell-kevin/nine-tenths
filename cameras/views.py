"""Tells whether a road camera has moved since an earlier picture. No picture is kept for that.

What's kept is a "view": up to 120 spots where the picture has a corner or a texture, with
16 bytes each for what's around it (SIFT, cut down to one bit per number). Buildings, poles
and painted lines give the same spots tomorrow, cars don't.
"""
import cv2
import numpy as np

WIDE = 640
CELLS = (8, 5)
EACH = 3  # spots per cell, so one busy tree doesn't take them all


def view(picture):
    """(spots, marks): n x 2 places in a picture 640 wide, and n x 16 bytes."""
    high, wide = picture.shape[:2]
    small = cv2.resize(picture, (WIDE, round(high * WIDE / wide)), interpolation=cv2.INTER_AREA if wide > WIDE else cv2.INTER_LINEAR)
    gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
    sift = cv2.SIFT_create(nfeatures=900, contrastThreshold=0.02)
    found = sorted(sift.detect(gray, None), key=lambda k: -k.response)
    room, keep, taken = {}, [], set()
    for k in found:
        cell = int(k.pt[0] / gray.shape[1] * CELLS[0]), int(k.pt[1] / gray.shape[0] * CELLS[1])
        spot = round(k.pt[0]), round(k.pt[1])
        if room.get(cell, 0) < EACH and spot not in taken:
            room[cell] = room.get(cell, 0) + 1
            taken.add(spot)
            keep.append(k)
    if not keep:
        return np.zeros((0, 2), np.float32), np.zeros((0, 16), np.uint8), len(found)
    keep, marks = sift.compute(gray, keep)
    bits = marks > np.median(marks, axis=1, keepdims=True)
    return np.float32([k.pt for k in keep]), np.packbits(bits, axis=1), len(found)
