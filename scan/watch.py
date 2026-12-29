"""Fetches a few road-camera pictures several times and prints what the reader
makes of each price, also when the spot is moved a little, to learn how much a
camera's view drifts. Keeps no picture.

  python scan/watch.py <rounds> <minutes between> <part> <parts>
"""
import json
import pathlib
import sys
import time
import urllib.request

import cv2
import numpy as np

HERE = pathlib.Path(__file__).parent
sys.path.insert(0, str(HERE.parent / "cameras"))
from reader import Reader  # noqa: E402

rounds, pause, part, parts = map(int, sys.argv[1:])
mine = json.loads((HERE / "watch.json").read_text())[part::parts]
reader, before = Reader(), {}
for turn in range(rounds):
    start = time.time()
    for camera in mine:
        try:
            ask = urllib.request.Request(camera["url"], headers={"User-Agent": "gas-price-sign-reader/1.0"})
            with urllib.request.urlopen(ask, timeout=30) as answer:
                data, changed = answer.read(8_000_000), answer.headers.get("Last-Modified")
            if data == before.get(camera["id"]):
                print("SAME", camera["id"], flush=True)
                continue
            before[camera["id"]] = data
            picture = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
            high, wide = picture.shape[:2]
            if "lake" in camera["id"]:
                print("CLOCK", camera["id"], repr(reader.text(picture, [[0, 2], [min(wide, 600), 2], [min(wide, 600), 28], [0, 28]])), changed)
            for name, corners in camera["signs"].items():
                home = reader.read(picture, corners)
                best = (home["share"], 0, 0, home)
                for dx in range(-6, 7, 2):
                    for dy in range(-4, 5, 2):
                        look = reader.read(picture, [[x + dx, y + dy] for x, y in corners])
                        best = max(best, (look["share"], dx, dy, look), key=lambda k: k[0])
                print("WATCH", json.dumps([camera["id"], name, changed, [wide, high], home, best[1:]]), flush=True)
        except Exception as problem:  # one broken camera must not stop the others
            print("ERR", camera["id"], type(problem).__name__, problem, flush=True)
        time.sleep(3)
    if turn < rounds - 1:
        time.sleep(max(0, pause * 60 - (time.time() - start)))
