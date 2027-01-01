"""Teaches the spotter: a small network that marks where three-digit prices are in a picture.

  python cameras/training/train.py <catalog.json or a folder of pictures> <spotter.onnx> <minutes>

The scenes are pictures of public road cameras, taken once into memory and gone when this
ends, or a folder of pictures. The signs in them are made up, see signs.py.
"""
import glob
import json
import multiprocessing
import os
import pathlib
import random
import sys
import threading
import time

import cv2
import numpy as np
import torch
from torch import nn

HERE = pathlib.Path(__file__).parent
sys.path[:0] = [str(HERE), str(HERE.parent)]
import signs  # noqa: E402

SIZE, BATCH = 384, 16


def block(a, b, stride=1):
    return nn.Sequential(nn.Conv2d(a, a, 3, stride, 1, groups=a, bias=False), nn.BatchNorm2d(a), nn.ReLU(True), nn.Conv2d(a, b, 1, bias=False), nn.BatchNorm2d(b), nn.ReLU(True))


class Spotter(nn.Module):
    """Answers at a quarter of the picture's size: how likely a point is on a price, and the way to its four corners.
    It sees fine strokes first, then what's around them."""

    def __init__(self):
        super().__init__()
        self.fine = nn.Sequential(nn.Conv2d(3, 20, 3, 2, 1, bias=False), nn.BatchNorm2d(20), nn.ReLU(True), nn.Conv2d(20, 28, 3, 1, 1, bias=False), nn.BatchNorm2d(28), nn.ReLU(True), block(28, 48, 2), block(48, 48), block(48, 48))
        self.mid = nn.Sequential(block(48, 72, 2), block(72, 72), block(72, 72), block(72, 72))
        self.wide = nn.Sequential(block(72, 96, 2), block(96, 96), block(96, 96))
        self.a, self.b = nn.Conv2d(96, 72, 1), nn.Conv2d(72, 48, 1)
        self.end = nn.Sequential(block(48, 48), block(48, 48), nn.Conv2d(48, 9, 1))
        self.up = nn.Upsample(scale_factor=2, mode="nearest")

    def forward(self, x):
        x = x / 127.5 - 1
        fine = self.fine(x)
        mid = self.mid(fine)
        mid = mid + self.up(self.a(self.wide(mid)))
        return self.end(fine + self.up(self.b(mid)))


def make(scenes, seed, out):
    cv2.setNumThreads(1)
    random.seed(seed)
    np.random.seed(seed)
    while True:
        pictures, answers = [], []
        for _ in range(BATCH):
            picture, corners = signs.example(scenes, SIZE)
            pictures.append(picture)
            answers.append(signs.mask(corners, SIZE))
        out.put((np.stack(pictures), np.stack(answers)))


def scenes_from(source, most=900):
    if os.path.isdir(source):
        found = [cv2.imread(p) for p in glob.glob(f"{source}/**/*.*g", recursive=True)]
        return [f for f in found if f is not None and min(f.shape[:2]) >= 240 and f.std() > 12]
    from pictures import picture  # in memory only
    by_owner, found, lock, end = {}, [], threading.Lock(), time.time() + 6 * 60
    for camera in json.loads(pathlib.Path(source).read_text()).values():
        by_owner.setdefault(camera["owner"], []).append(camera)

    def fetch(cameras):
        for camera in cameras:
            if time.time() > end:  # some owners are slow, and a few scenes more or less don't matter
                break
            try:
                got = picture(camera)
                if got is not None and got.std() > 12:
                    if max(got.shape) > 1920:
                        got = cv2.resize(got, None, fx=1920 / max(got.shape), fy=1920 / max(got.shape), interpolation=cv2.INTER_AREA)
                    with lock:
                        found.append(got)
            except Exception:
                pass
            time.sleep(1)
    each = most // len(by_owner)
    threads = [threading.Thread(target=fetch, args=(random.sample(c, min(each, len(c))),), daemon=True) for c in by_owner.values()]
    [t.start() for t in threads]
    [t.join(max(0, end + 90 - time.time())) for t in threads]
    return list(found)


def main(source, target, minutes):
    minutes, start = float(minutes), time.time()
    random.seed(time.time())
    cv2.setNumThreads(1)  # its own threads would get stuck in the processes started below
    scenes = scenes_from(source)
    print(f"{len(scenes)} scenes in {time.time() - start:.0f} seconds", flush=True)
    queue = multiprocessing.Queue(24)
    workers = [multiprocessing.Process(target=make, args=(scenes, i + 1, queue), daemon=True) for i in range(2)]
    [w.start() for w in workers]
    torch.set_num_threads(3)
    net = Spotter()
    if (old := pathlib.Path(target).with_suffix(".pt")).exists():
        net.load_state_dict(torch.load(old, weights_only=True))
        print("going on from the last one")
    print(sum(p.numel() for p in net.parameters()), "weights")
    learn = torch.optim.AdamW(net.parameters(), 3e-3, weight_decay=1e-3)
    begin, steps, sums = time.time(), 0, np.zeros(6)
    while (part := (time.time() - begin) / (minutes * 60)) < 1:
        for g in learn.param_groups:
            g["lr"] = 3e-3 * min(1, steps / 100 + 0.05) * (0.02 + 0.98 * (0.5 + 0.5 * np.cos(np.pi * part)))
        pictures, answers = queue.get(timeout=120)
        x, y = torch.from_numpy(pictures.transpose(0, 3, 1, 2)).float(), torch.from_numpy(answers)
        both, y, way = net(x), y[:, 0], y[:, 1:]
        guess = both[:, 0]
        p = torch.sigmoid(guess)
        plain = nn.functional.binary_cross_entropy_with_logits(guess, y, reduction="none")
        focal = (plain * (1 + 8 * y) * (y - p).abs().detach()).sum() / (y.sum() + 200)
        dice = 1 - (2 * (p * y).sum() + 1) / (p.sum() + y.sum() + 1)
        off = (nn.functional.smooth_l1_loss(both[:, 1:], way, reduction="none", beta=0.1).mean(1) * y).sum() / (y.sum() + 1)
        loss = focal + dice + 2 * off
        learn.zero_grad()
        loss.backward()
        learn.step()
        steps += 1
        with torch.no_grad():
            hit = (p > 0.5).float()
            sums += [loss.item(), (hit * y).sum().item(), hit.sum().item(), (y > 0.5).sum().item(), 1, off.item()]
        if steps % 100 == 0:
            print(f"{steps} steps, {time.time() - begin:.0f} s, loss {sums[0] / sums[4]:.3f}, right {sums[1] / max(sums[2], 1):.3f}, found {sums[1] / max(sums[3], 1):.3f}, corners off {sums[5] / sums[4]:.3f}", flush=True)
            sums[:] = 0
    [w.terminate() for w in workers]
    net.eval()
    torch.save(net.state_dict(), pathlib.Path(target).with_suffix(".pt"))
    torch.onnx.export(net, torch.zeros(1, 3, 384, 384), target, input_names=["picture"], output_names=["heat"], dynamic_axes={"picture": {0: "n", 2: "h", 3: "w"}, "heat": {0: "n", 1: "h", 2: "w"}}, opset_version=17, dynamo=False)
    print(f"{steps} steps, {pathlib.Path(target).stat().st_size} bytes")


if __name__ == "__main__":
    main(*sys.argv[1:])
