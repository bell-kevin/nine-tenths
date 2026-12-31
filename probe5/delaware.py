"""Trial only: does a Delaware camera change its view within a minute or two, or are its frames broken?"""
import sys, time, threading, urllib.parse, os
sys.path.insert(0, "cameras")
import cv2, numpy as np
from pictures import get, lines
from views import gray, view, still
def film(url):
    master = lines(url); media = urllib.parse.urljoin(url, [l for l in master if not l.startswith("#")][-1]) if any("STREAM-INF" in l for l in master) else url
    play = lines(media); piece = [l for l in play if not l.startswith("#")][-1]
    data = get(urllib.parse.urljoin(media, piece))[0]; fd = os.memfd_create("f")
    with open(fd, "wb", closefd=False) as f: f.write(data)
    v = cv2.VideoCapture(f"/proc/self/fd/{fd}", cv2.CAP_FFMPEG); out = []
    while len(out) < 400:
        ok, p = v.read()
        if not ok: break
        out.append(gray(p))
    os.close(fd); return piece[-24:], out
share = lambda a, b: round(float((still(a, b) <= 40).mean()), 2)
def go(name):
    url = f"https://video.deldot.gov:443/live/{name}.stream/playlist.m3u8"; seen = []; said = []
    for k in range(7):
        try:
            piece, fr = film(url)
            v = [view(f) for f in (fr[0], fr[min(11, len(fr) - 1)], fr[-1])]
            said.append(f"{piece} frames {len(fr)} std {fr[0].std():.0f} {fr[min(11,len(fr)-1)].std():.0f} {fr[-1].std():.0f} first-12th {share(v[0], fr[min(11,len(fr)-1)])} 12th-last {share(v[1], fr[-1])} | to earlier pieces {[share(s, fr[-1]) for s in seen]}")
            seen.append(v[2])
        except Exception as e: said.append(f"{type(e).__name__} {e}"[:100])
        time.sleep(20)
    print("\n" + name + "\n  " + "\n  ".join(said), flush=True)
ts = [threading.Thread(target=go, args=(n,)) for n in sys.argv[1:]]
[t.start() or time.sleep(1) for t in ts]; [t.join() for t in ts]
