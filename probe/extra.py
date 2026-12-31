import sys; sys.argv = sys.argv[:1] + ["none"]
from pages2 import show
print(show("txdot-page", "https://its.txdot.gov/its/District/AUS", r"GetCctvSnapshot|CctvSnapshotBy|icd_Id|icdId", 160, 8, 0))
print(show("txdot-list", "https://its.txdot.gov/its/DistrictIts/GetCctvStatusListByDistrict?districtCode=AUS", r'"FM-734":\[', 900, 1, 0))
print(show("va-config", "https://511.vdot.virginia.gov/assets/config/config.json", None, 0, 0, 1800))
print(show("va-cams", "https://511.vdot.virginia.gov/services/map/layers/map/cams", None, 0, 0, 900))
print(show("hawaii-cams", "https://a.cameraservice.goakamai.org/cameras?format=mapPage", None, 0, 0, 900))
for p in ("terms", "disclaimer", "about", "contact", "help"): print(show("hawaii-" + p, "https://www.goakamai.org/" + p, None, 0, 0, 200))
print(show("hawaii-menu", "https://www.goakamai.org/data/config.json", r"menuConfigURL|[Tt]erms|[Dd]isclaim", 200, 8, 0))
print(show("ri-cams", "https://www.dot.ri.gov/travel/cameras.php", None, 0, 0, 900))
print(show("ri-map", "https://www.dot.ri.gov/travel/traffic_camera_map", r"signingEndpoint|ImageURL|camimages", 250, 6, 0))
print(show("beaufort", "https://apps.beaufortcountysc.gov/traffic-cameras/js/getCamerasJSON.php", None, 0, 0, 900))
print(show("wy-cams", "https://www.wyoroad.info/Highway/webcameras/all?route=NonInterstateCameras", r"\.jpg", 200, 4, 0))
