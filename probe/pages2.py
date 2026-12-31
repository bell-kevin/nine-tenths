import re, sys, json
sys.argv = sys.argv[:1] + ["none"]
from concurrent.futures import ThreadPoolExecutor
from lists import get
def show(name, url, words=None, w=200, most=12, head=0):
    out = [f"\n### {name} {url}"]
    try: s, t, b = get(url, timeout=20)
    except Exception as e: return "\n".join(out + [f"FAILED {e}"])
    txt = b.decode("utf8", "replace"); out.append(f"{s} {t} {len(b)}")
    if head: out.append(re.sub(r"[ \t]+", " ", txt[:head]))
    if words:
        last = -9999; n = 0
        for m in re.finditer(words, txt):
            if m.start() - last < w: continue
            last = m.start(); n += 1
            out.append("  - " + re.sub(r"\s+", " ", txt[max(0, m.start()-w): m.end()+w]))
            if n >= most: break
    return "\n".join(out)
JOBS = [
 ("beaufort-app", "https://apps.beaufortcountysc.gov/traffic-cameras/js/app.js", None, 0, 0, 5000),
 ("va-config", "https://511.vdot.virginia.gov/config.json", None, 0, 0, 3500),
 ("va-config2", "https://511.vdot.virginia.gov/assets/config.json", None, 0, 0, 1500),
 ("va-main", "https://511.vdot.virginia.gov/main-X64ZXORE.js", r"(?i)services/|layers/map|geojson|config\.json|rtplive|https_url", 150, 25, 0),
 ("txdot-calls", "https://its.txdot.gov/its/District/AUS", r"(?i)/its/DistrictIts|GetCctv[A-Za-z]*|Snapshot\w*\?|disclaimer", 250, 25, 0),
 ("txdot-list", "https://its.txdot.gov/its/DistrictIts/GetCctvStatusListByDistrict?districtCode=AUS", None, 0, 0, 1500),
 ("wv-cam", "https://www.wv511.org/CameraListing.aspx?ROUTE=WV-705&CAM=CAM067", r"(?i)CAM067|flowplayer|stream", 200, 12, 0),
 ("wv-js", "https://www.wv511.org/js/CameraListing.min.js?fingerprint=20251014173913", None, 0, 0, 5000),
 ("hawaii-config", "https://www.goakamai.org/data/config.json", None, 0, 0, 3000),
 ("hawaii-page", "https://www.goakamai.org/", None, 0, 0, 4000),
 ("sd-cams", "https://sd.cdn.iteris-atis.com/geojson/icons/metadata/icons.cameras.geojson", None, 0, 0, 1500),
 ("sd-page", "https://www.sd511.org/", r"(?i)geojson|cdn\.iteris|terms|disclaimer", 150, 10, 1200),
 ("srtmc", "https://www.srtmc.org/list/cameras", r"(?i)carsprogram|api|config", 150, 10, 800),
 ("srtmc-api", "https://srtmctg.carsprogram.org/cameras_v1/api/cameras", None, 0, 0, 800),
 ("lincoln", "https://ticcamvw.lincoln.ne.gov/accliveviewer/?cameraid=1E45N", None, 0, 0, 3500),
 ("lincoln-faq", "https://www.lincoln.ne.gov/City/Departments/LTU/Transportation/Traffic-Engineering/Traffic-Cameras", r"(?i)camera", 200, 6, 0),
 ("kcscout-list", "https://www.kcscout.net/CameraList.aspx", None, 0, 0, 800),
 ("ri-map", "https://www.dot.ri.gov/travel/traffic_camera_map", r"(?i)lat|\.jpg|m3u8|json", 150, 12, 0),
 ("ri-metro", "https://www.dot.ri.gov/travel/cameras_metro.php", r"(?i)camimages|m3u8", 200, 6, 0),
 ("wy-list", "https://www.wyoroad.info/highway/webcameras/webcameras.html", r"(?i)href=", 60, 40, 0),
 ("louisiana-img", "https://511la.org/map/Cctv/b24--1", None, 0, 0, 0),
 ("nm-robots", "http://ss.nmroads.com/robots.txt", None, 0, 0, 300),
 ("austin-robots", "https://cctv.austinmobility.io/robots.txt", None, 0, 0, 500),
 ("utah-robots", "https://udottraffic.utah.gov/robots.txt", None, 0, 0, 900),
 ("la-robots", "https://511la.org/robots.txt", None, 0, 0, 900),
 ("modot-robots", "https://6ae15a015eed4.streamlock.net/robots.txt", None, 0, 0, 300),
 ("algo-terms", "https://algotraffic.com/terms-of-use", None, 0, 0, 600),
 ("iowa-robots", "https://atmsqf.iowadot.gov/robots.txt", None, 0, 0, 300),
]
if __name__ == "__main__":
  with ThreadPoolExecutor(8) as ex:
      for r in ex.map(lambda j: show(*j), JOBS): print(r)
