"""Which public road cameras stand within half a kilometer of a place where a road crosses train tracks?

The crossings are the Federal Railroad Administration's open list (Form 71, current, public domain).
Only open public crossings for cars at street level count, because a train can't block a bridge.
The cameras are the list that this project made the same day (cameras/catalog.py on main).

  python crossings/near.py <camera list> <file to write>
"""
import collections
import concurrent.futures
import json
import math
import pathlib
import sys
import urllib.parse
import urllib.request

LIST = "https://data.transportation.gov/resource/m2f8-22s6.json"
FAR = 500  # meters
COLUMNS = """crossingid latitude longitude latlongsource street highwayname cityname countyname statename railroadcode
reasondescription revisiondate crossingposition typeoftrainservice1 typeoftrainservice2 typeoftrainservice3
totaldaylightthrutrains totalnighttimethrutrains totalswitchingtrains totaltransittrains trainsperweek movementsperday
maximumtimetablespeed numberofmaintracks numberofsidingtracks numberofyardtracks annualaveragedailytrafficcount
numberpassengertrainperday countroadwaygatearms""".split()


def ask(**query):
    request = urllib.request.Request(LIST + "?" + urllib.parse.urlencode({f"${k}": v for k, v in query.items()}), headers={"User-Agent": "train-crossing-count/1.0"})
    with urllib.request.urlopen(request, timeout=180) as answer:
        return json.load(answer)


def main(cameras, target):
    cameras = json.loads(pathlib.Path(cameras).read_text())
    where = "crossingclosed='No' AND crossingtype='Public' AND crossingpurpose='Highway'"
    total = int(ask(select="count(*) as n", where=where)[0]["n"])
    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        pages = pool.map(lambda start: ask(select=",".join(COLUMNS), where=where, order="crossingid", limit=20000, offset=start), range(0, total, 20000))
        rows = [row for page in pages for row in page]
    print(total, "open public crossings;", collections.Counter(r["crossingposition"] for r in rows))
    squares, lost = collections.defaultdict(list), 0
    for row in rows:
        try:
            lat, lng = float(row["latitude"]), float(row["longitude"])
        except (KeyError, ValueError):
            lost += row["crossingposition"] == "At Grade"
            continue
        squares[math.floor(lat * 100), math.floor(lng * 100)].append((lat, lng, row))
    print(lost, "at street level have no place")
    used, pairs = {}, []
    for name, c in cameras.items():
        y, x = math.floor(c["lat"] * 100), math.floor(c["lng"] * 100)
        for a in (-1, 0, 1):
            for b in (-1, 0, 1):
                for lat, lng, row in squares.get((y + a, x + b), []):
                    north, east = (lat - c["lat"]) * 111320, (lng - c["lng"]) * 111320 * math.cos(math.radians(lat))
                    meters = math.hypot(north, east)
                    if meters <= FAR:
                        used[row["crossingid"]] = row
                        pairs.append([name, row["crossingid"], round(meters), round(math.degrees(math.atan2(east, north)) % 360)])
    pathlib.Path(target).write_text(json.dumps({"crossings": used, "pairs": pairs, "total": collections.Counter(r["crossingposition"] for r in rows)}, separators=(",", ":")))
    level = [p for p in pairs if used[p[1]]["crossingposition"] == "At Grade"]
    for far in (50, 75, 100, 150, 200, 300, 500):
        print(far, "m:", len({p[0] for p in level if p[2] <= far}), "cameras,", len({p[1] for p in level if p[2] <= far}), "crossings")


if __name__ == "__main__":
    main(*sys.argv[1:])
