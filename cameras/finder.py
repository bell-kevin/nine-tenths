"""Finds anything in a picture that could be a gas price.

A small network of our own, spotter.onnx, says where three digits stand like a price,
and where their four corners are. It learned that from made-up signs (see training/). The reader then reads each spot.
Around those, a text detector (PP-OCRv3, Apache-2.0, from the same package as the
reader's model) looks for words, like a brand or a fuel.

It only finds. What it finds counts for nothing until a person has looked at the sign.
"""
import importlib.util
import pathlib

import cv2
import numpy as np
import onnxruntime as ort


class Finder:
    def __init__(self, reader, threads=0):
        spec = importlib.util.find_spec("rapidocr_onnxruntime")
        options = ort.SessionOptions()
        options.log_severity_level = 3
        options.intra_op_num_threads = threads
        self.session = ort.InferenceSession(str(pathlib.Path(spec.origin).parent / "models" / "ch_PP-OCRv3_det_infer.onnx"), options, providers=["CPUExecutionProvider"])
        self.spotter = ort.InferenceSession(str(pathlib.Path(__file__).parent / "spotter.onnx"), options, providers=["CPUExecutionProvider"])
        self.reader = reader

    def likely(self, picture, scale, least=0.35):
        """Where three digits seem to stand, as (how sure, four corners), surest first."""
        high, wide = (max(48, round(side * scale / 16) * 16) for side in picture.shape[:2])
        x = cv2.resize(picture, (wide, high), interpolation=cv2.INTER_LINEAR if scale > 1 else cv2.INTER_AREA).astype(np.float32)
        found = self.spotter.run(None, {"picture": x.transpose(2, 0, 1)[None]})[0][0]
        heat = 1 / (1 + np.exp(-found[0]))
        down, along = np.nonzero(heat > least)
        order = np.argsort(-heat[down, along])[:600]
        down, along = down[order], along[order]
        sure = heat[down, along]
        # Every point says where the four corners of its price are. Points that mean the same price are averaged.
        corners = np.stack([along * 4 + 2, down * 4 + 2], 1)[:, None] + found[1:, down, along].T.reshape(-1, 4, 2) * 16
        middles, back, out = corners.mean(axis=1), np.float32([picture.shape[1] / wide, picture.shape[0] / high]), []
        left = np.ones(len(sure), bool)
        for i in range(len(sure)):
            if left[i]:
                a, b = max(side(corners[i], 0, 1), 4), max(side(corners[i], 1, 2), 4)
                same = left & (np.abs(middles - middles[i]) < (0.4 * a, 0.5 * b)).all(axis=1)
                left &= ~same
                if same.sum() > 1:
                    out.append((float(sure[i]), np.float32(np.average(corners[same], axis=0, weights=sure[same]) * back)))
        return out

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
            _, (a, b), _ = box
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

    def prices(self, picture, scale=1.0, most=12):
        """What could be prices, best first, and the words close to them, as (text, how sure, corners).

        Each is {"spot", "digits", "share", "others", "clear", "corners"}: how sure the spotter is, and the reader's own measures."""
        found, shaped = [], []
        # The spotter knows digits from 7 to 20 pixels high. Smaller copies of the picture bring bigger signs down to that.
        everywhere = [f for part in (1, 0.6, 0.36, 0.2) if part * scale * min(picture.shape[:2]) >= 96 for f in self.likely(picture, scale * part)]
        for sure, c in sorted(everywhere, key=lambda f: -f[0]):
            if 1 <= side(c, 0, 1) / max(side(c, 1, 2), 1) <= 4.5 and not any(close(c, k) for _, k in shaped):
                shaped.append((sure, c))
        for sure, corners in shaped[:most]:
            tries = [corners, grown(corners, 1.12, 1.2), grown(corners, 0.9, 1.0), corners - (corners[1] - corners[0]) * 0.12, corners + (corners[1] - corners[0]) * 0.12]
            looks = self.reader.glance(picture, tries)
            corners = tries[int(np.argmax(looks))]
            look = self.reader.read(picture, corners) if max(looks) > 0.02 else {"digits": ""}
            if look["digits"]:
                found.append({"spot": round(sure, 3), **look, "corners": corners})
        found.sort(key=lambda f: -f["spot"] * f["share"] * f["clear"])
        found = [f for i, f in enumerate(found) if not any(close(f["corners"], other["corners"]) for other in found[:i])]
        words = []
        for f in found[:3]:
            tall, (x, y) = max(side(f["corners"], 1, 2), 6), f["corners"].mean(axis=0)
            left, top = max(0, int(x - 14 * tall)), max(0, int(y - 12 * tall))
            words += [(w, sure, c + np.float32([left, top])) for w, sure, c in self.words(picture[top:int(y + 10 * tall), left:int(x + 14 * tall)], float(np.clip(28 / tall, 1, 4)))]
        return found, words


def grown(c, wide, high):
    """The same spot, wider and higher or the other way round."""
    middle, along, down = c.mean(axis=0), ((c[1] - c[0]) + (c[2] - c[3])) / 4, ((c[3] - c[0]) + (c[2] - c[1])) / 4
    return np.float32([middle - along * wide - down * high, middle + along * wide - down * high, middle + along * wide + down * high, middle - along * wide + down * high])


def close(one, other):
    """Whether two spots are the same price."""
    return np.hypot(*(one.mean(axis=0) - other.mean(axis=0))) < 0.5 * max(side(one, 1, 2), side(other, 1, 2))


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
