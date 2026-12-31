"""Finds anything in a picture that could be a gas price.

The first model (PP-OCRv3's detector, Apache-2.0, in the same package as the
reader's model) marks where there is text. The second reads each spot. What's left
is what looks like a price: three digits, maybe with a small nine tenths after them.
It only finds. What it finds counts for nothing until a person has looked at the sign.
"""
import importlib.util
import pathlib
import re

import cv2
import numpy as np
import onnxruntime as ort

LETTERS = re.compile(r"[A-Za-z]")


class Finder:
    def __init__(self, reader, threads=0):
        spec = importlib.util.find_spec("rapidocr_onnxruntime")
        options = ort.SessionOptions()
        options.log_severity_level = 3
        options.intra_op_num_threads = threads
        self.session = ort.InferenceSession(str(pathlib.Path(spec.origin).parent / "models" / "ch_PP-OCRv3_det_infer.onnx"), options, providers=["CPUExecutionProvider"])
        self.reader = reader

    def spots(self, picture, scale):
        """Where there is text, as four corners each, in the picture's own pixels."""
        high, wide = (max(32, round(side * scale / 32) * 32) for side in picture.shape[:2])
        x = cv2.resize(picture, (wide, high), interpolation=cv2.INTER_CUBIC if scale > 1 else cv2.INTER_AREA).astype(np.float32)
        x = (x / 255 - (0.485, 0.456, 0.406)) / (0.229, 0.224, 0.225)
        heat = self.session.run(None, {"x": x.transpose(2, 0, 1)[None].astype(np.float32)})[0][0, 0]
        shapes, _ = cv2.findContours((heat > 0.3).astype(np.uint8), cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
        back = np.float32([picture.shape[1] / wide, picture.shape[0] / high])
        for shape in shapes:
            box = cv2.minAreaRect(shape)
            (_, (a, b), _) = box
            if min(a, b) < 3 or max(a, b) > 0.5 * wide:
                continue
            mask = np.zeros(heat.shape, np.uint8)
            cv2.drawContours(mask, [shape], -1, 1, -1)
            if heat[mask > 0].mean() < 0.45:
                continue
            grow = 1.6 * a * b / (2 * (a + b))
            yield upright(cv2.boxPoints((box[0], (a + 2 * grow, b + 2 * grow), box[2]))) * back

    def words(self, picture, scale=1.0):
        """Every piece of text: (text, how sure, corners)."""
        spots = [s for s in self.spots(picture, scale) if side(s, 0, 1) > side(s, 1, 2) * 0.8]
        strips = [strip(picture, s) for s in spots]
        out = []
        order = sorted(range(len(strips)), key=lambda i: strips[i].shape[1])
        for start in range(0, len(order), 16):
            some = order[start:start + 16]
            wide = max(strips[i].shape[1] for i in some)
            batch = np.stack([cv2.copyMakeBorder(strips[i], 0, 0, 0, wide - strips[i].shape[1], cv2.BORDER_CONSTANT) for i in some])
            seen = self.reader.session.run(None, {"x": ((batch.astype(np.float32).transpose(0, 3, 1, 2) / 255 - 0.5) / 0.5)})[0]
            for i, steps in zip(some, seen):
                best = steps.argmax(axis=1)
                keep = [k for k in range(len(best)) if best[k] and (k == 0 or best[k] != best[k - 1])]
                if keep:
                    out.append(("".join(self.reader.letters[best[k]] for k in keep).strip(), float(steps[keep, best[keep]].mean()), spots[i]))
        return out

    def prices(self, picture, scale=1.0):
        """What could be prices, best first, and the words in the picture.

        Each is {"digits", "share", "clear", "corners"}: the same measures as the reader's.
        Small signs fool the first look, so each spot gets a closer one too."""
        words = self.words(picture, scale)
        found, seen = [], []
        for text, sure, corners in words:
            tall, long = side(corners, 1, 2), side(corners, 0, 1)
            if not 1.2 <= long / tall <= 9 or tall > 90 or (sure > 0.75 and len(LETTERS.findall(text)) > 2) or re.search(r"\d[:/-]\d", text):
                continue
            middle = corners.mean(axis=0)
            if any(np.abs(middle - m).max() < t for m, t in seen):
                continue
            seen.append((middle, tall))
            spots = [corners] + halves(corners) * (long / tall > 3.6)
            left, top = np.maximum(0, middle - (max(long, 5 * tall), 3.5 * tall)).astype(int)
            right, bottom = (middle + (max(long, 5 * tall), 3.5 * tall)).astype(int)
            for spot in self.spots(picture[top:bottom, left:right], float(np.clip(30 / tall, 1, 8))):
                spot = spot + np.float32([left, top])
                spots += [spot] + halves(spot) * (side(spot, 0, 1) / max(side(spot, 1, 2), 1) > 3.6)
            spots = [s for s in spots if 1.1 <= side(s, 0, 1) / max(side(s, 1, 2), 1) <= 5 and side(s, 1, 2) >= 5]
            for spot, clear in zip(spots, self.reader.glance(picture, spots)):
                if clear > 0.75:
                    look = self.reader.read(picture, spot)
                    if look["digits"] and look["clear"] > 0.5:
                        found.append({"digits": look["digits"], "share": look["share"], "clear": look["clear"], "corners": spot})
        best = []
        for f in sorted(found, key=lambda f: -f["share"] * f["clear"]):
            if all(np.abs(f["corners"].mean(axis=0) - k["corners"].mean(axis=0)).max() > 0.6 * side(k["corners"], 1, 2) for k in best):
                best.append(f)
        return best, words


def halves(c):
    """The left and right half of a spot: two prices side by side often look like one."""
    top, bottom = (c[0] + c[1]) / 2, (c[3] + c[2]) / 2
    return [np.float32([c[0], top, bottom, c[3]]), np.float32([top, c[1], c[2], bottom])]


def side(corners, i, j):
    return float(np.hypot(*(corners[i] - corners[j])))


def upright(points):
    """Orders four corners as top left, top right, bottom right, bottom left."""
    points = points[np.argsort(points[:, 0])]
    left, right = points[:2][np.argsort(points[:2, 1])], points[2:][np.argsort(points[2:, 1])]
    return np.float32([left[0], right[0], right[1], left[1]])


def strip(picture, corners, high=48):
    wide = int(np.clip(round(high * side(corners, 0, 1) / max(side(corners, 1, 2), 1)), 48, 480))
    to = np.float32([[0, 0], [wide, 0], [wide, high], [0, high]])
    return cv2.warpPerspective(picture, cv2.getPerspectiveTransform(np.float32(corners), to), (wide, high), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
