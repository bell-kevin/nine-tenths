"""Prints the shape of each public camera list, and what each host's robots.txt says."""
import json, re, urllib.request, urllib.parse, ssl, time, sys
AGENT = "gas-price-sign-reader/1.0"
def get(url, n=30_000_000, timeout=40):
    r = urllib.request.Request(url, headers={"User-Agent": AGENT, "Accept": "*/*"})
    with urllib.request.urlopen(r, timeout=timeout) as a:
        return a.status, a.headers.get("Content-Type"), a.read(n)
LISTS = {
 "caltrans-d11": "https://cwwp2.dot.ca.gov/data/d11/cctv/cctvStatusD11.json",
 "wsdot": "https://data.wsdot.wa.gov/arcgis/rest/services/TravelInformation/TravelInfoCamerasWeather/FeatureServer/0/query?where=1%3D1&outFields=*&f=geojson&resultRecordCount=3",
 "oregon": "https://tripcheck.com/Scripts/map/data/cctvinventory.js",
 "seattle": "https://web.seattle.gov/Travelers/api/Map/Data?zoomId=13&type=2",
 "redmond": "https://gis.redmond.gov/arcgis/rest/services/Traffic/Cameras/MapServer/0/query?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&f=json",
 "issaquah": "https://apps.issaquahwa.gov/server/rest/services/General_Mapservices/traffic_cameras/MapServer/0/query?where=1%3D1&outFields=*&outSR=4326&f=json",
 "sammamish": "https://maps.sammamishwa.gov/arcgis/rest/services/Transportation/TrafficCams/MapServer/0/query?where=1%3D1&outFields=*&outSR=4326&f=json",
 "kirkland": "https://services2.arcgis.com/loGMwowmR0OPlOQb/arcgis/rest/services/TRN_TrafficCams_10032022/FeatureServer/0/query?where=1%3D1&outFields=*&outSR=4326&f=json",
 "achd": "https://gis.achdidaho.org/server/rest/services/Traffic/Traffic_Cameras/MapServer/26/query?where=1%3D1&outFields=*&outSR=4326&f=json",
 "montana": "https://app.mdt.mt.gov/atms/public/cameras",
 "wyoming": "https://www.wyoroad.info/highway/webcameras/webcameras.html",
 "cotrip": "https://cotg.carsprogram.org/cameras_v1/api/cameras",
 "colorado-springs": "https://gis.coloradosprings.gov/arcgis/rest/services/TrafficCameras/TrafficCameras_PRO/MapServer/0/query?where=1%3D1&outFields=*&outSR=4326&f=json",
 "loveland": "https://services1.arcgis.com/d4MV7N9xmuHYbLrF/arcgis/rest/services/Traffic_Cameras_view/FeatureServer/0/query?where=1%3D1&outFields=*&outSR=4326&f=json",
 "utah": "https://services.arcgis.com/pA2nEVnB6tquxgOW/arcgis/rest/services/CCTV/FeatureServer/0/query?where=1%3D1&outFields=*&outSR=4326&f=json&resultRecordCount=3",
 "new-mexico": "https://servicev4.nmroads.com/RealMapWAR/GetCameraInfo",
 "austin": "https://services.arcgis.com/0L95CJ0VTaxqcmED/ArcGIS/rest/services/TRANSPORTATION_traffic_cameras/FeatureServer/0/query?where=1%3D1&outFields=*&outSR=4326&f=json&resultRecordCount=3",
 "baton-rouge": "https://maps.brla.gov/gis/rest/services/Transportation/Traffic_Camera/MapServer/0/query?where=1%3D1&outFields=*&outSR=4326&f=json",
 "lincoln": "https://gis.lincoln.ne.gov/public/rest/services/LTUTraffic/TrafficCameras/MapServer/0/query?where=1%3D1&outFields=*&outSR=4326&f=json",
 "north-dakota": "https://travelfiles.dot.nd.gov/geojson_nc/cameras.json",
 "minnesota": "https://data.dot.state.mn.us/iris/camera_pub",
 "minnesota-511": "https://mntg.carsprogram.org/cameras_v1/api/cameras",
 "alabama": "https://api.algotraffic.com/v4/Cameras",
 "manatee": "https://www.mymanatee.org/gisits/rest/services/traffic/TMC_Camera_Feeds/FeatureServer/3/query?where=1%3D1&outFields=*&outSR=4326&f=json",
 "indiana": "https://intg.carsprogram.org/cameras_v1/api/cameras",
 "lake-county": "https://services2.arcgis.com/aIrBD8yn1TDTEXoz/ArcGIS/rest/services/TrafficCamerasTM_Public/FeatureServer/0/query?where=SnapShot+LIKE+%27%25lakecountypassage%25%27&outFields=*&outSR=4326&f=json&resultRecordCount=3",
 "delaware": "https://tmc.deldot.gov/json/videocamera.json",
 "maryland": "https://chartimap1.sha.maryland.gov/arcgis/rest/services/CHART/Cameras/MapServer/0/query?where=1%3D1&outFields=*&outSR=4326&f=json&resultRecordCount=3",
 "beaufort": "https://apps.beaufortcountysc.gov/traffic-cameras/",
 "rhode-island": "https://www.dot.ri.gov/travel/cameras_westbay.php",
 "west-virginia": "https://www.wv511.org/CameraListing.aspx",
 "virginia": "https://511.vdot.virginia.gov/",
 "tennessee": "https://smartway.tn.gov/allcams",
 "modot": "https://traveler.modot.org/mapv3/index.html",
 "kcscout": "https://www.kcscout.net/",
 "txdot": "https://its.txdot.gov/its/District/AUS",
 "hawaii": "https://www.goakamai.org/",
 "sd511": "https://www.sd511.org/",
}
only = sys.argv[1:]
hosts = {}
if __name__ == "__main__":
  for name, url in LISTS.items():
      if only and name not in only: continue
      h = urllib.parse.urlparse(url).netloc
      if h not in hosts:
          try:
              s, t, b = get(f"https://{h}/robots.txt", 5000, 20); txt = b.decode("utf8", "replace")
              hosts[h] = " / ".join(x.strip() for x in txt.splitlines() if re.match(r"(?i)\s*(user-agent|disallow|allow|crawl)", x))[:400] or f"(no rules: {t} {len(b)})"
          except Exception as e: hosts[h] = f"({e})"
          print(f"ROBOTS {h}: {hosts[h]}")
      try:
          s, t, b = get(url); txt = b.decode("utf8", "replace")
          n = ""
          try:
              d = json.loads(txt.lstrip("\ufeff"))
              for k in ("features", "data"): 
                  if isinstance(d, dict) and k in d: d = d[k]
              n = f"items={len(d)}"
              txt = json.dumps(d[0] if isinstance(d, list) else d)
          except Exception: txt = re.sub(r"\s+", " ", txt)
          print(f"\n### {name} {s} {t} {len(b)} bytes {n}\n{txt[:1500]}")
      except Exception as e:
          body = ""
          try: body = e.read(300).decode("utf8", "replace")
          except Exception: pass
          print(f"\n### {name} FAILED {type(e).__name__} {e} {re.sub(r'\s+',' ',body)}")
      sys.stdout.flush()
