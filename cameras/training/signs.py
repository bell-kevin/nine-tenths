"""Draws made-up gas price signs into pictures, to teach the spotter what to look for.

Nothing here is a real price or a real station's sign. A sign is a dark or colored board
with one to four prices in lit seven-segment, dot or printed digits, small and blurry,
as a road camera would show it.
"""
import glob
import random

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

FONTS = [f for f in glob.glob("/usr/share/fonts/**/*.[to]tf", recursive=True) if any(n in f for n in ("LiberationSans-", "DejaVuSans", "FreeSansBold", "Carlito-Bold", "Inter-", "InterDisplay-")) and "Thin" not in f and "Light" not in f]
SEGMENTS = {"0": "abcdef", "1": "bc", "2": "abged", "3": "abgcd", "4": "fgbc", "5": "afgcd", "6": "afgedc", "7": "abc", "8": "abcdefg", "9": "abcdfg"}
WORDS = ["Regular", "Unleaded", "Diesel", "Plus", "Premium", "Cash", "Credit", "Super", "UNLEADED", "DIESEL", "Self", "E85", "Food Mart", "Car Wash", "ATM", "OPEN", "Subway", "Market"]
LIT = [(40, 40, 255), (70, 90, 255), (80, 255, 80), (120, 255, 60), (255, 255, 255), (235, 235, 235), (60, 190, 255), (255, 200, 120)]


def color(dark):
    if dark:
        return random.choice([(18, 18, 18), (40, 36, 34), (30, 30, 80), (70, 40, 20), (120, 60, 20), (40, 70, 20), (20, 20, 120), (60, 60, 60)])
    return random.choice([(255, 255, 255), (235, 240, 240), (60, 220, 250), (200, 230, 240)])


def segment(text, high, ink, board):
    """Seven-segment digits, slanted a little."""
    wide, gap = high * random.uniform(0.5, 0.66), high * random.uniform(0.12, 0.3)
    thick, cut, hook = high * random.uniform(0.1, 0.25), high * random.uniform(0, 0.05), random.random() < 0.3
    total = int(len(text) * wide + (len(text) - 1) * gap + high * 0.3)
    image = np.full((int(high * 1.1), total, 3), board, np.uint8)
    lean = random.choice([0, 0, high * random.uniform(0.03, 0.14)])
    dots = high >= 60 and random.random() < 0.3
    for i, digit in enumerate(text):
        x, y, h = high * 0.05 + i * (wide + gap), high * 0.05, high
        t, w = thick, wide
        shapes = {
            "a": (x + cut, y, x + w - cut, y + t), "d": (x + cut, y + h - t, x + w - cut, y + h), "g": (x + cut, y + h / 2 - t / 2, x + w - cut, y + h / 2 + t / 2),
            "f": (x, y + cut, x + t, y + h / 2 - cut / 2), "b": (x + w - t, y + cut, x + w, y + h / 2 - cut / 2),
            "e": (x, y + h / 2 + cut / 2, x + t, y + h - cut), "c": (x + w - t, y + h / 2 + cut / 2, x + w, y + h - cut)}
        for name in SEGMENTS[digit] + ("f" if digit == "7" and hook else ""):
            a, b, c, d = shapes[name]
            cv2.rectangle(image, (int(a), int(b)), (int(c), int(d)), ink, -1)
    if dots:
        step = max(4, int(high / 14))
        image[::step], image[:, ::step] = board, board
    if lean:
        image = cv2.warpAffine(image, np.float32([[1, -lean / high, lean], [0, 1, 0]]), (image.shape[1] + int(lean), image.shape[0]), borderValue=tuple(map(int, board)))
    return image


def glow(image, high):
    """Lit digits at night: they spill light around them, and their middle turns white."""
    light = np.clip(image.astype(np.float32).max(axis=2, keepdims=True) - 150, 0, 105) / 105
    halo = cv2.GaussianBlur(image.astype(np.float32) * light, (0, 0), high * random.uniform(0.08, 0.35))
    core = cv2.GaussianBlur(light, (0, 0), high * 0.03)
    core = core if core.ndim == 3 else core[:, :, None]
    out = image + halo * random.uniform(0.6, 2.2)
    return np.clip(out + (255 - out) * core * random.uniform(0, 0.9), 0, 255).astype(np.uint8)


def printed(text, high, ink, board, font=None):
    face = ImageFont.truetype(font or random.choice(FONTS), int(high * 1.35))
    left, top, right, bottom = face.getbbox(text)
    image = Image.new("RGB", (right - left + 4, bottom - top + 4), tuple(board[::-1]))
    ImageDraw.Draw(image).text((2 - left, 2 - top), text, font=face, fill=tuple(ink[::-1]))
    return np.array(image)[:, :, ::-1]


def sign(high=64):
    """One sign at a large size: (picture, corners of each price's three big digits)."""
    rows = random.choice([1, 1, 2, 2, 2, 3, 3, 4])
    kind = random.choices(["segment", "printed"], [0.8, 0.2])[0]
    dark = kind == "segment" or random.random() < 0.4
    board = color(dark)
    font, parts = random.choice(FONTS), []
    first = random.randint(2, 4)
    labeled, ink = random.random() < 0.7, None
    side = random.random() < 0.25  # the word stands beside the price instead of above it
    for row in range(rows):
        value = f"{min(9, first + (row > 0 and random.random() < 0.5))}{random.randint(0, 9)}{random.choice('99999987654321053')}"
        ink = ink if ink and random.random() < 0.5 else (random.choice(LIT) if dark else random.choice([(20, 20, 20), (30, 30, 200), (120, 40, 20)]))
        cell = board if random.random() < 0.6 else (random.choice([(12, 12, 12), (25, 25, 25), (30, 20, 60), (20, 50, 15), (90, 40, 10)]) if dark else board)
        big = segment(value, high, ink, cell) if kind == "segment" else printed(value if random.random() < 0.3 else f"{value[0]}.{value[1:]}", high, ink, cell, font)
        tall, wide = big.shape[:2]
        nine = random.random()
        if nine < 0.85:
            small = (segment if kind == "segment" and random.random() < 0.6 else printed)(random.choice(["9", "9", "9"]), int(high * random.uniform(0.35, 0.55)), ink, cell)
            line = np.full((tall, wide + small.shape[1] + 6, 3), cell, np.uint8)
            line[:, :wide] = big
            line[2:2 + small.shape[0], wide + 3:wide + 3 + small.shape[1]] = small[:tall - 2]
        else:
            line = big.copy()
        pad = [int(high * random.uniform(0.08, 0.5)) for _ in range(4)]
        line = cv2.copyMakeBorder(line, *pad, cv2.BORDER_CONSTANT, value=tuple(map(int, cell)))
        box = [pad[2], pad[0], pad[2] + wide, pad[0] + tall]
        if labeled:
            tag = printed(random.choice(WORDS[:12]), high * random.uniform(0.25, 0.6), random.choice(LIT) if dark else (30, 30, 30), board)
            if side:
                height = max(line.shape[0], tag.shape[0])
                both = np.full((height, tag.shape[1] + line.shape[1] + 10, 3), board, np.uint8)
                both[(height - tag.shape[0]) // 2:][:tag.shape[0], :tag.shape[1]] = tag
                both[:line.shape[0], tag.shape[1] + 10:] = line
                box = [box[0] + tag.shape[1] + 10, box[1], box[2] + tag.shape[1] + 10, box[3]]
            else:
                both = np.full((line.shape[0] + tag.shape[0] + 8, max(line.shape[1], tag.shape[1]) + 8, 3), board, np.uint8)
                both[4:4 + tag.shape[0], 4:4 + tag.shape[1]] = tag
                both[tag.shape[0] + 8:, :line.shape[1]] = line
                box = [box[0], box[1] + tag.shape[0] + 8, box[2], box[3] + tag.shape[0] + 8]
            line = both
        parts.append((line, box))
    along = len(parts) > 1 and random.random() < 0.2
    gap = random.choice([0, 2, int(high * 0.3), int(high * 0.8)])
    if along:
        image = np.full((max(p.shape[0] for p, _ in parts) + 8, sum(p.shape[1] + gap for p, _ in parts) + 8, 3), board, np.uint8)
    else:
        image = np.full((sum(p.shape[0] + gap for p, _ in parts) + 8, max(p.shape[1] for p, _ in parts) + 8, 3), board, np.uint8)
    boxes, x, y = [], 4, 4
    for part, box in parts:
        image[y:y + part.shape[0], x:x + part.shape[1]] = part
        boxes.append([box[0] + x, box[1] + y, box[2] + x, box[3] + y])
        x, y = (x + part.shape[1] + gap, y) if along else (x, y + part.shape[0] + gap)
    if random.random() < 0.75:  # the brand, above or beside
        brand = np.full((random.randint(40, 200), random.randint(60, 260), 3), random.choice([(30, 30, 200), (180, 60, 20), (40, 140, 40), (245, 245, 245), (40, 210, 250), (20, 20, 20)]), np.uint8)
        tag = printed(random.choice(["Chevron", "Shell", "BP", "Exxon", "MAVERIK", "Smith's", "Circle K", "7-Eleven", "Sinclair", "76", "Valero", "Mobil", "Texaco"]), 40, random.choice([(255, 255, 255), (30, 30, 200), (20, 20, 20)]), brand[0, 0])
        h, w = min(tag.shape[0], brand.shape[0]), min(tag.shape[1], brand.shape[1])
        brand[:h, :w] = tag[:h, :w]
        if random.random() < 0.7:
            brand = cv2.resize(brand, (image.shape[1], brand.shape[0]))
            image, boxes = np.vstack([brand, image]), [[a, b + brand.shape[0], c, d + brand.shape[0]] for a, b, c, d in boxes]
        else:
            brand = cv2.resize(brand, (brand.shape[1], image.shape[0]))
            left = random.random() < 0.5
            image = np.hstack([brand, image] if left else [image, brand])
            boxes = [[a + left * brand.shape[1], b, c + left * brand.shape[1], d] for a, b, c, d in boxes]
    if random.random() < 0.5:
        image = cv2.copyMakeBorder(image, *[random.randint(2, 14)] * 4, cv2.BORDER_CONSTANT, value=random.choice([(200, 200, 200), (20, 20, 20), (120, 120, 120)]))
        d = (image.shape[0] - 1, image.shape[1] - 1)
        edge = image[0, 0]
        n = next(i for i in range(20) if (image[i, d[1] // 2] != edge).any() or i == 19)
        boxes = [[a + n, b + n, c + n, e + n] for a, b, c, e in boxes]
    return image, [np.float32([[a, b], [c, b], [c, d], [a, d]]) for a, b, c, d in boxes]


def caption(scene):
    """What cameras print into their own pictures: a place, a date, a clock."""
    street = lambda: random.choice([f"{random.randint(1, 99)}00 {random.choice('NSEW')}", f"SR-{random.randint(1, 299)}", f"US {random.randint(1, 499)}", f"I-{random.randint(4, 95)}", f"MP {random.randint(1, 400)}.{random.randint(0, 99)}", "Main St", "Airport Blvd", "River Rd", f"{random.randint(1, 99)}th Ave"])
    text = random.choice([f"{street()} @ {street()}", f"{street()}/{street()}", f"{random.randint(1, 12):02}-{random.randint(1, 31):02}-2026 {random.randint(0, 23):02}:{random.randint(0, 59):02}:{random.randint(0, 59):02}", f"{random.randint(1, 12)}/{random.randint(1, 31)}/2026", f"CAM {random.randint(1, 999)}", f"Dec {random.randint(1, 31)} 2026 {random.randint(0, 23):02}:{random.randint(0, 59):02}"])
    face = ImageFont.truetype(random.choice(FONTS), random.randint(9, 30))
    image = Image.fromarray(scene[:, :, ::-1].copy())
    ink, edge = random.choice([((255, 255, 255), (0, 0, 0)), ((0, 0, 0), (255, 255, 255)), ((255, 255, 60), (0, 0, 0))])
    ImageDraw.Draw(image).text((random.randint(-60, scene.shape[1] // 2), random.randint(0, scene.shape[0] - 30)), text, font=face, fill=ink, stroke_width=random.choice([0, 1, 1, 2]), stroke_fill=edge)
    scene[:] = np.array(image)[:, :, ::-1]


def shield():
    """A route's number on its shield."""
    image = np.full((110, 120, 3), random.choice([(20, 20, 20), (60, 110, 0), (130, 130, 130)]), np.uint8)
    white = random.random() < 0.8
    cv2.ellipse(image, (60, 55), (56, 50), 0, 0, 360, (255, 255, 255) if white else (150, 60, 20), -1)
    text = printed(str(random.randint(10, 499)), random.randint(44, 56), (10, 10, 10) if white else (255, 255, 255), image[55, 60])
    text = cv2.resize(text, (min(text.shape[1], 100), text.shape[0]))
    top, left = 55 - text.shape[0] // 2, 60 - text.shape[1] // 2
    image[top:top + text.shape[0], left:left + text.shape[1]] = text
    return image


def decoy(high=64):
    """Something with digits or bars that isn't a price: a route shield, an exit sign, a clock, a window front."""
    what = random.random()
    if what < 0.2:
        return shield()
    if what < 0.7:
        text = random.choice([str(random.randint(1, 999)), f"EXIT {random.randint(1, 400)}", f"{random.randint(1, 12)}:{random.randint(0, 59):02}", "SPEED", f"{random.randint(100, 9999)}", random.choice(WORDS), f"MILE {random.randint(1, 300)}", f"{random.randint(1, 12)}/{random.randint(1, 31)}/2026", "ONE WAY", "LEFT LANE"])
        board = random.choice([(80, 110, 0), (60, 90, 10), (255, 255, 255), (160, 70, 20), (20, 20, 20), (30, 180, 240)])
        ink = (255, 255, 255) if sum(board) < 420 else (20, 20, 20)
        image = printed(text, high, ink, board)
        return cv2.copyMakeBorder(image, *[random.randint(5, 40)] * 4, cv2.BORDER_CONSTANT, value=tuple(map(int, board)))
    rows, columns = random.randint(1, 4), random.randint(2, 6)
    image = np.full((rows * 50, columns * 40, 3), color(True), np.uint8)
    for r in range(rows):
        for c in range(columns):
            cv2.rectangle(image, (c * 40 + 6, r * 50 + 6), (c * 40 + random.randint(18, 34), r * 50 + 42), random.choice(LIT + [(90, 90, 90), (150, 150, 140)]), -1)
    return image


def place(scene, image, boxes, tall):
    """Puts a sign into a scene, turned a bit, so that its digits are `tall` pixels high."""
    scale = tall / 64
    lit = bool(boxes) and random.random() < 0.4
    if lit:
        image = glow(image, 64)
    high, wide = image.shape[:2]
    w, h = wide * scale * random.uniform(0.7, 1.1), high * scale
    lean, skew = h * random.uniform(-0.04, 0.04), w * random.uniform(-0.16, 0.16)
    grow = random.uniform(0.92, 1.08)
    to = np.float32([[0, 0], [w, skew], [w + lean, skew + h * grow], [lean, h]])
    to -= to.min(axis=0)
    size = np.ceil(to.max(axis=0)).astype(int) + 2
    if size[0] >= scene.shape[1] - 2 or size[1] >= scene.shape[0] - 2:
        return None
    at = np.array([random.randint(0, scene.shape[1] - size[0] - 1), random.randint(0, scene.shape[0] - size[1] - 1)])
    turn = cv2.getPerspectiveTransform(np.float32([[0, 0], [wide, 0], [wide, high], [0, high]]), np.float32(to))
    # Shrinks in steps, so thin strokes fade the way they do in a camera, not at random.
    shrink = max(1, int(1 / max(scale, 1e-3) / 2))
    small = cv2.resize(image, (max(4, wide // shrink), max(4, high // shrink)), interpolation=cv2.INTER_AREA)
    back = np.diag([wide / small.shape[1], high / small.shape[0], 1])
    patch = cv2.warpPerspective(small, turn @ back, tuple(int(v) for v in size), flags=cv2.INTER_LINEAR)
    mask = cv2.warpPerspective(np.ones(small.shape[:2], np.float32), turn @ back, tuple(int(v) for v in size))[:, :, None]
    spot = scene[at[1]:at[1] + size[1], at[0]:at[0] + size[0]].astype(np.float32)
    bright = np.clip(spot.mean() / 110, 0.35, 1.4) if random.random() < 0.7 else random.uniform(0.6, 1.3)
    if lit:  # its own light, whatever the scene's
        bright = random.uniform(0.9, 1.6)
    patch = np.clip(patch.astype(np.float32) * bright * random.uniform(0.6, 1.1) + random.uniform(0, 50), 0, 255)
    if random.random() < 0.12:  # washed out at night
        patch = np.clip(patch * random.uniform(1.2, 2) + 20, 0, 255)
    scene[at[1]:at[1] + size[1], at[0]:at[0] + size[0]] = (spot * (1 - mask) + patch * mask).astype(np.uint8)
    return [cv2.perspectiveTransform(b[None], turn)[0] + at for b in boxes]


def dusk(piece):
    """A day scene as it could look at night: dark, with a few lamps. Scenes are taken when the training runs, so half would be missing."""
    dark = np.clip(piece, 0, 255).astype(np.float32) * random.uniform(0.08, 0.4) * np.float32([random.uniform(0.8, 1.2), 1, random.uniform(0.8, 1.2)])
    for _ in range(random.randint(0, 5)):
        lamp = np.zeros(piece.shape[:2], np.float32)
        cv2.circle(lamp, (random.randrange(piece.shape[1]), random.randrange(piece.shape[0])), random.randint(2, 9), 1.0, -1)
        lamp += cv2.GaussianBlur(lamp, (0, 0), random.uniform(6, 25)) * random.uniform(1, 6)
        dark += lamp[:, :, None] * np.float32(random.choice([(255, 255, 255), (150, 220, 255), (80, 80, 255), (170, 255, 120)]))
    return np.clip(dark, 0, 255)


def example(scenes, size=384):
    """A piece of a scene with up to three signs and a few decoys: (picture, corners of the prices)."""
    scene = random.choice(scenes)
    zoom = random.choice([1, 1, 1, 1.5, 0.75])
    need = int(size / zoom)
    if min(scene.shape[:2]) < need:
        scene = cv2.resize(scene, None, fx=need / min(scene.shape[:2]) + 0.01, fy=need / min(scene.shape[:2]) + 0.01)
    y, x = random.randint(0, scene.shape[0] - need), random.randint(0, scene.shape[1] - need)
    piece = cv2.resize(scene[y:y + need, x:x + need], (size, size), interpolation=cv2.INTER_AREA if zoom < 1 else cv2.INTER_LINEAR)
    if random.random() < 0.5:
        piece = piece[:, ::-1]
    if piece.mean() > 75 and random.random() < 0.4:
        piece = dusk(piece)
    piece = np.clip(piece * random.uniform(0.5, 1.3) + random.uniform(-20, 30), 0, 255).astype(np.uint8).copy()
    corners = []
    for _ in range(random.choice([0, 1, 2, 4])):
        place(piece, decoy(), [], random.uniform(6, 26))
    if random.random() < 0.35:
        caption(piece)
    for _ in range(random.choice([0, 1, 1, 1, 2, 3])):
        placed = place(piece, *sign(), random.choice([random.uniform(6, 11), random.uniform(8, 18), random.uniform(12, 26)]))
        corners += placed or []
    if random.random() < 0.6:
        piece = cv2.GaussianBlur(piece, (0, 0), random.uniform(0.3, 1.1))
    if random.random() < 0.3:  # cameras sharpen too much
        piece = cv2.addWeighted(piece, 1.7, cv2.GaussianBlur(piece, (0, 0), 1.2), -0.7, 0)
    if random.random() < 0.5:
        piece = np.clip(piece + np.random.normal(0, random.uniform(1, 9), piece.shape), 0, 255).astype(np.uint8)
    if random.random() < 0.8:
        piece = cv2.imdecode(cv2.imencode(".jpg", piece, [1, random.randint(25, 90)])[1], 1)
    return piece, corners


CORE = 0.8, 0.5  # the part of a price's box that the spotter marks: rows of prices stay apart that way
REACH = 16  # pixels: the unit of the way from a point to a price's corners


def mask(corners, size, step=4):
    """The answers the spotter should give for each point: 1 in the middle part of a price, and the way to that price's four corners."""
    out = np.zeros((9, size // step, size // step), np.float32)
    down, along = np.mgrid[0:size // step, 0:size // step].astype(np.float32) * step + step / 2
    for c in corners:
        middle = c.mean(axis=0)
        spot = np.zeros(out.shape[1:], np.float32)
        cv2.fillPoly(spot, [np.round((middle + (c - middle) * np.float32(CORE)) / step * 16 - 8).astype(np.int32)], 1, shift=4)
        inside = spot > 0
        out[0][inside] = 1
        for k, (x, y) in enumerate(c):
            out[1 + 2 * k][inside], out[2 + 2 * k][inside] = (x - along[inside]) / REACH, (y - down[inside]) / REACH
    return out
