"""Trial only: how long some cameras that swing around stay in each direction. Numbers only."""
import sys, time, threading
sys.path.insert(0, "cameras")
import pictures, views
def watch(name):
    ways, line, start = [], "", time.time()
    while time.time() - start < 540:
        at = time.time()
        try: p = pictures.frame(f"https://video.deldot.gov:443/live/{name}.stream/playlist.m3u8")
        except Exception: p = None
        if p is None: line += "-"
        else:
            small = views.gray(p); hit = "?"
            for i, w in enumerate(ways):
                if views.compare(w, small)[0] in ("same", "turned a little"): hit = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[i % 26]; break
            else:
                v = views.view(small)
                if v is not None: ways.append(v); hit = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[(len(ways) - 1) % 26]
            line += hit
        time.sleep(max(0, 5 - (time.time() - at)))
    print(name, len(line), line, flush=True)
T = [threading.Thread(target=watch, args=(n,)) for n in ("NCAM051", "NCAM035", "NCAM019")]
[t.start() for t in T]; [t.join() for t in T]
