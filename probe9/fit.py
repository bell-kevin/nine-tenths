"""Trial only: the corners at which a swinging camera's sign reads best. Numbers only."""
import json, sys, time
sys.path.insert(0, "cameras")
import numpy as np
import pictures
from reader import Reader
want = json.load(open("probe9/signs.json"))
r, rng = Reader(4), np.random.default_rng(1)
for video, signs in want.items():
    frames = []
    for _ in range(60):
        try: p = pictures.frame(video)
        except Exception: p = None
        if p is not None and r.read(p, np.float32(signs[0]["corners"]))["digits"] == signs[0]["digits"]: frames.append(p)
        if len(frames) >= 5: break
        time.sleep(5)
    print(video[-40:], len(frames), "pictures")
    for s in signs:
        base = np.float32(s["corners"]); wide = np.linalg.norm(base[1] - base[0]); high = np.linalg.norm(base[3] - base[0])
        def score(c):
            looks = [r.read(p, np.float32(c)) for p in frames]
            return min((k["share"] * k["clear"] ** 3 if k["digits"] == s["digits"] else 0) for k in looks), looks
        best = base; top, looks = score(base)
        print(s["digits"], "start", round(top, 3), [(k["digits"], round(k["share"], 2), round(k["clear"], 2)) for k in looks])
        for i in range(260):
            c = best + rng.normal(0, 1, (1, 2)) * 0.02 * wide * (1 if i % 3 else 2) + (rng.normal(0, 0.05 * high, (4, 2)) if i % 2 else 0)
            got, seen = score(c)
            if got > top: best, top, looks = c, got, seen
        print(s["digits"], "best", round(top, 3), np.round(best, 1).tolist(), [(k["digits"], round(k["share"], 2), round(k["clear"], 2)) for k in looks])
