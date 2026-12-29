"""Reads the three big digits of one price from a picture.

The reader straightens the spot where a price sits, tries it many slightly
different ways, and only trusts a price that nearly all of the tries agree on.
The text model is PP-OCRv3 (Apache-2.0) as the rapidocr-onnxruntime package
ships it. Nothing here writes a picture to disk.
"""
import importlib.util
import itertools
import pathlib

import cv2
import numpy as np
import onnxruntime as ort

HIGH = 48


def model_path():
    """Finds the model inside the package without importing the package."""
    spec = importlib.util.find_spec("rapidocr_onnxruntime")
    return pathlib.Path(spec.origin).parent / "models" / "ch_PP-OCRv3_rec_infer.onnx"


class Reader:
    def __init__(self, path=None):
        options = ort.SessionOptions()
        options.log_severity_level = 3
        self.session = ort.InferenceSession(str(path or model_path()), options, providers=["CPUExecutionProvider"])
        letters = self.session.get_modelmeta().custom_metadata_map["character"].splitlines()
        # The model's first output is "nothing here"; its letters follow, then a space.
        self.letters = [""] + letters + [" "]
        self.columns = [0] + [letters.index(str(d)) + 1 for d in range(10)]

    def steps(self, crops):
        """For each crop: how likely each digit (or nothing) is, step by step from left to right."""
        batch = np.stack([(c.astype(np.float32).transpose(2, 0, 1) / 255 - 0.5) / 0.5 for c in crops])
        out = self.session.run(None, {"x": batch})[0]
        return out[:, :, self.columns]

    def read(self, picture, corners):
        """The likeliest three digits, how much of the belief they get across all
        tries, the runners-up, and how much the spot looks like digits at all."""
        totals, clear = {}, []
        crops = list(variants(picture, corners))
        for start in range(0, len(crops), 9):
            for steps in self.steps(crops[start:start + 9]):
                mass = steps.sum(axis=1)
                clear.append(float(np.exp(np.log(mass + 1e-6).mean())))
                for digits, p in three_digits(steps / (mass[:, None] + 1e-6)).items():
                    totals[digits] = totals.get(digits, 0) + p
        ranked = sorted(totals, key=totals.get, reverse=True)[:4]
        shares = {digits: round(float(totals[digits]) / len(crops), 3) for digits in ranked}
        best = ranked[0] if ranked else ""
        return {"digits": best, "share": shares.pop(best, 0.0), "others": shares, "clear": round(float(np.mean(clear)), 3)}

    def text(self, picture, corners):
        """Plain reading of any text, for the clock that some cameras print in the picture."""
        (left, top), _, (right, bottom), _ = corners
        spot = picture[top:bottom, left:right]
        wide = max(48, round(HIGH * spot.shape[1] / spot.shape[0]))
        strip = cv2.resize(spot, (wide, HIGH), interpolation=cv2.INTER_CUBIC).astype(np.float32).transpose(2, 0, 1)
        out = self.session.run(None, {"x": ((strip / 255 - 0.5) / 0.5)[None]})[0][0].argmax(axis=1)
        return "".join(self.letters[i] for i, before in zip(out, [0, *out[:-1]]) if i and i != before)


def straighten(picture, corners, wide, margin, shift):
    """The four corners (top left, top right, bottom right, bottom left) become an upright strip."""
    dx, dy = wide * margin, HIGH * margin
    to = np.float32([[dx, dy], [wide - dx, dy], [wide - dx, HIGH - dy], [dx, HIGH - dy]])
    turn = cv2.getPerspectiveTransform(np.float32(corners) + np.float32(shift), to)
    return cv2.warpPerspective(picture, turn, (wide, HIGH), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


def variants(picture, corners):
    """The same spot, moved by less than a pixel, wider or tighter, and with more contrast."""
    for wide, margin, dx, dy in itertools.product((96, 120), (0.06, 0.14), (-0.5, 0.5), (-0.5, 0.5)):
        strip = straighten(picture, corners, wide, margin, (dx, dy))
        strip = cv2.copyMakeBorder(strip, 0, 0, 0, 120 - wide, cv2.BORDER_REPLICATE)
        yield strip
        gray = cv2.cvtColor(strip, cv2.COLOR_BGR2GRAY).astype(np.float32)
        low, high = np.percentile(gray, (3, 97))
        gray = np.clip((gray - low) * 255 / max(high - low, 1), 0, 255).astype(np.uint8)
        yield cv2.cvtColor(gray, cv2.COLOR_GRAY2BGR)


def three_digits(steps, keep=60):
    """CTC prefix search over digits only. A fourth digit is allowed and ignored:
    it's the small nine tenths at the end of the price."""
    beams = {"": (1.0, 0.0)}  # text: (chance it ends in nothing, chance it ends in its last digit)
    for row in steps:
        nxt = {}
        for text, (blank, last) in beams.items():
            b, l = nxt.get(text, (0.0, 0.0))
            b += (blank + last) * row[0]
            if text:
                l += last * row[1 + int(text[-1])]
            nxt[text] = (b, l)
            if len(text) >= 4:
                continue
            for d in range(10):
                p = row[1 + d]
                if p < 1e-4:
                    continue
                longer = text + str(d)
                came = blank if text and text[-1] == str(d) else blank + last
                b2, l2 = nxt.get(longer, (0.0, 0.0))
                nxt[longer] = (b2, l2 + came * p)
        beams = dict(sorted(nxt.items(), key=lambda kv: -sum(kv[1]))[:keep])
    out = {}
    for text, (blank, last) in beams.items():
        if len(text) >= 3:
            out[text[:3]] = out.get(text[:3], 0.0) + blank + last
    return out
