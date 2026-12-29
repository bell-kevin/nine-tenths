"""Checks that every camera and posted price in cameras.json goes to the right station.

The nearest station on the map isn't always the one whose sign the camera sees.
So each camera names the brand that a person read on the sign, and it must be
the station's own. Where the brand can't be read, no other station may be close.
Where the map still has a station's old name, or none, "mapped" gives that name.

Run by hand after a change, and on every push. It isn't part of a round, so a
station that leaves the map later can't stop the other prices.
"""
import json
import math
import pathlib
import sys

HERE = pathlib.Path(__file__).parent
ALONE = 300  # meters


def main():
    setup = json.loads((HERE / "cameras.json").read_text())
    stations = {}
    for file in (HERE.parent / "public/data/stations").glob("*.json"):
        rows = json.loads(file.read_text())
        stations.update({row[0]: row for row in rows})
    wrong = []

    def near(row):
        wide = 111320 * math.cos(math.radians(row[1]))
        return [r for r in stations.values() if r[0] != row[0] and math.hypot((r[1] - row[1]) * 111320, (r[2] - row[2]) * wide) < ALONE]

    for camera in setup["cameras"]:
        row = stations.get(camera["station"])
        if not row:
            wrong.append(f"{camera['id']}: station {camera['station']} isn't on the map")
        elif camera.get("brand"):
            if row[3] != camera.get("mapped", camera["brand"]):
                wrong.append(f"{camera['id']}: the sign says {camera['brand']}, the station is {row[3]}")
        elif near(row):
            wrong.append(f"{camera['id']}: no brand given, and {[r[3] for r in near(row)]} are close to {row[3]}")
    for entry in setup["published"]:
        for station, place in entry["stations"].items():
            row = stations.get(station)
            if not row or row[3] != entry["brand"]:
                wrong.append(f"{entry['source']}: {place} is {row and row[3]}, not {entry['brand']}")
    print("\n".join(wrong) or f"{len(setup['cameras'])} cameras and {sum(len(e['stations']) for e in setup['published'])} posted stations match the map.")
    return bool(wrong)


if __name__ == "__main__":
    sys.exit(main())
