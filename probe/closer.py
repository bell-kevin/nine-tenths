"""Trial only: reads everything around a likely sign, as words and colors, so that its brand and fuels can be told without a picture."""
import json, pathlib, sys, threading, time
import numpy as np, cv2
sys.path.insert(0, str(pathlib.Path(__file__).parent.parent / "cameras"))
from finder import Finder
from pictures import picture
from reader import Reader, lit
from scan import scale_for

NAMES = {"black": (20, 20, 20), "gray": (128, 128, 128), "white": (240, 240, 240), "red": (30, 30, 210), "orange": (20, 130, 240), "yellow": (30, 220, 240), "green": (50, 160, 40), "teal": (150, 150, 30), "blue": (200, 70, 20), "purple": (150, 40, 130), "brown": (40, 70, 120)}
keys, table = list(NAMES), np.float32(list(NAMES.values()))


def colors(im, box):
    x0, y0, x1, y1 = [int(max(0, v)) for v in box]
    part = im[y0:y1, x0:x1].reshape(-1, 3).astype(np.float32)
    if not len(part):
        return ""
    near = np.argmin(((part[:, None] - table[None]) ** 2).sum(-1), axis=1)
    count = np.bincount(near, minlength=len(keys)) / len(near)
    return " ".join(f"{keys[i]} {count[i] * 100:.0f}" for i in np.argsort(-count)[:4] if count[i] > 0.08)


todo = json.loads((pathlib.Path(__file__).parent / "closer.json").read_text())
lock = threading.Lock()


def work(names):
    finder = Finder(Reader(1), 1)
    for name in names:
        try:
            im = picture(todo[name])
            out = [f"== {name} {im.shape[1]}x{im.shape[0]} light {im.mean():.0f}"]
            found, _ = finder.prices(im, scale_for(im.shape))
            for f in found[:8]:
                c = f["corners"]
                tall = max(6, float(np.hypot(*(c[2] - c[1]))))
                out.append(f"  price {f['digits']} spot {f['spot']} share {f['share']} clear {f['clear']} {lit(im, c)} at {[round(float(v)) for v in (*c[0], *c[2])]}")
            seen = []
            for spot in todo[name].get("spots", [])[:3]:
                xs, ys = spot[0::2], spot[1::2]
                tall, x, y = max(6, max(ys) - min(ys)), sum(xs) / 4, sum(ys) / 4
                left, top = max(0, int(x - 14 * tall)), max(0, int(y - 14 * tall))
                crop = im[top:int(y + 10 * tall), left:int(x + 14 * tall)]
                for w, sure, k in finder.words(crop, float(np.clip(28 / tall, 1, 4))):
                    a, b = k.mean(axis=0) + (left, top)
                    if sure > 0.5 and w and not any(abs(a - p) < 5 and abs(b - q) < 5 for _, p, q in seen):
                        seen.append((w, a, b))
                        out.append(f"  word {w!r} {sure:.2f} at {a:.0f},{b:.0f}  ({(a - x) / tall:+.1f},{(b - y) / tall:+.1f})")
                for row in (-6, -4.5, -3, -1.5, 0, 1.5, 3):
                    out.append(f"  colors {row:+.1f}: {colors(im, (x - 1.6 * tall, y + (row - 0.7) * tall, x + 1.6 * tall, y + (row + 0.7) * tall))}")
        except Exception as problem:
            out = [f"== {name} {type(problem).__name__} {problem}"]
        with lock:
            print("\n".join(out), flush=True)
        time.sleep(0.5)


owners = {}
for name, camera in todo.items():
    owners.setdefault(camera.get("owner", "x"), []).append(name)
cv2.setNumThreads(1)
threads = [threading.Thread(target=work, args=(names,)) for names in owners.values()]
for t in threads: t.start()
for t in threads: t.join()
