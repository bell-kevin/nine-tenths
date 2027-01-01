"""Trial only: what some swinging cameras show in each direction."""
import sys, time, collections
sys.path.insert(0, "cameras")
import cv2
import pictures, views
from finder import Finder
from reader import Reader
from scan import look
names = open("probe7/names").read().split()
film = {n: [] for n in names}  # name: [[small view, [pictures]]]
for turn in range(18):
    start = time.time()
    for n in names:
        try: seen = pictures.frame(f"https://video.deldot.gov:443/live/{n.upper()}.stream/playlist.m3u8")
        except Exception as e: seen = None
        if seen is None: continue
        small = views.gray(seen); now = views.view(small)
        for way in film[n]:
            if views.compare(way[0], small, now)[0] == "same":
                way[1] += 1
                if len(way[2]) < 3: way[2].append(seen)
                break
        else: film[n].append([now, 1, [seen]])
    time.sleep(max(0, 5 - (time.time() - start)))
finder = Finder(Reader(4), 4)
for n in names:
    print(f"\n{n}: {len(film[n])} directions, {[w[1] for w in film[n]]}")
    for i, (_, count, some) in enumerate(film[n]):
        spots, words = collections.defaultdict(list), set()
        for seen in some:
            p, w = look(finder, seen)
            words |= {x[0] for x in w}
            for digits, share, clear, color, corners, sure, others in p:
                spots[round(sum(corners[0::2]) / 120), round(sum(corners[1::2]) / 60)].append((digits, round(share, 2), round(clear, 2), color, [round(v) for v in corners], others))
        for s in sorted(spots.values(), key=lambda s: -max(k[1] for k in s)):
            if max(k[1] for k in s) > 0.15: print(f"  way {i} ({count}x, {some[0].shape[1]}x{some[0].shape[0]}):", "; ".join(f"{k[0]} {k[1]} {k[2]} {k[3]}" for k in s), "|", s[0][4], s[0][5])
        if words: print(f"  way {i} words: {sorted(words)}")
