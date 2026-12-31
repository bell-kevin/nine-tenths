"""Finds which data calls a few public camera pages make by themselves."""
import re, sys, urllib.parse
sys.argv = sys.argv[:1] + ["none"]
from lists import get
def hits(txt, words, w=160, most=14):
    out, last = [], -999
    for m in re.finditer(words, txt):
        if m.start() - last < w: continue
        last = m.start(); out.append(re.sub(r"\s+", " ", txt[max(0, m.start()-w//2): m.end()+w]))
        if len(out) >= most: break
    return out
PAGES = {
 "manatee-robots": "https://www.mymanatee.org/robots.txt",
 "manatee-viewer": "https://www.mymanatee.org/gisapps/traffic/go2rtc/viewer.html?src=44TH-E-45TH&mode=mse",
 "lincoln-viewer": "https://ticcamvw02.lincoln.ne.gov/video.html?8E2S",
 "beaufort": "https://apps.beaufortcountysc.gov/traffic-cameras/",
 "wv": "https://www.wv511.org/CameraListing.aspx?ROUTE=WV-705&CAM=CAM067",
 "tn": "https://smartway.tn.gov/allcams",
 "va": "https://511.vdot.virginia.gov/",
 "modot": "https://traveler.modot.org/mapv3/index.html",
 "modot-list": "https://traveler.modot.org/timconfig/feed/desktop/StreamingCams2.json",
 "kcscout": "https://www.kcscout.net/",
 "txdot": "https://its.txdot.gov/its/District/AUS",
 "txdot2": "https://its.txdot.gov/its/District/AUS/cameras",
 "hawaii": "https://www.goakamai.org/",
 "sd511": "https://www.sd511.org/",
 "srtmc": "https://www.srtmc.org/list/cameras",
 "aacounty": "https://www.aacounty.org/terms-and-conditions-use",
}
WORDS = r"(?i)m3u8|\.json\b|/api/|snapshot|camera[a-z]*url|cctv|apikey|api_key|x-api"
for name, url in PAGES.items():
    try:
        s, t, b = get(url, timeout=25); txt = b.decode("utf8", "replace")
    except Exception as e:
        print(f"\n### {name} FAILED {e}"); continue
    print(f"\n### {name} {s} {t} {len(b)}")
    if len(txt) < 3500: print(txt); 
    else:
        for h in hits(txt, WORDS): print("  -", h[:420])
    if "html" in (t or ""):
        for src in re.findall(r'<script[^>]+src=["\']([^"\']+)', txt)[:14] + re.findall(r'modulepreload" href="([^"]+)', txt)[:4]:
            u = urllib.parse.urljoin(url, src)
            if urllib.parse.urlparse(u).netloc != urllib.parse.urlparse(url).netloc or re.search(r"jquery|bootstrap|angular\.min|foundation|gtm|polyfill", u): continue
            try: _, _, b2 = get(u, timeout=25)
            except Exception as e: print("   js", u, e); continue
            t2 = b2.decode("utf8", "replace"); hs = hits(t2, WORDS)
            print(f"   js {u} {len(t2)} hits={len(hs)}")
            for h in hs: print("      *", h[:380])
