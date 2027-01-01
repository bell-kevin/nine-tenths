"""Reads the Energy Information Administration's weekly price averages.

    python3 scripts/data/averages.py <gasoline.xls> <diesel.xls> <averages.json>

The two spreadsheets are EIA's own, free to use and need no key. Every column
has a "Sourcekey" such as EMM_EPMR_PTE_R40_DPG: regular gasoline, Rocky
Mountain region. The app keeps the last 13 weeks.
"""

import datetime
import json
import re
import sys

import xlrd

WEEKS = 13  # a season: long enough to show which way prices are going
GRADES = {"EPMR": "regular", "EPMM": "midgrade", "EPMP": "premium", "EPD2D": "diesel"}
KEY = re.compile(r"^(?:EMM|EMD)_(EPMR|EPMM|EPMP|EPD2D)_PTE_([A-Z0-9]+)_DPG$")


def read(path, found):
    book = xlrd.open_workbook(path)
    for sheet in book.sheets():
        if not sheet.name.startswith("Data"):
            continue
        for col in range(1, sheet.ncols):
            match = KEY.match(str(sheet.cell_value(1, col)).strip())
            if not match:
                continue
            grade, area = GRADES[match.group(1)], match.group(2)
            series = found.setdefault(area, {}).setdefault(grade, {})
            for row in range(3, sheet.nrows):
                date, price = sheet.cell_value(row, 0), sheet.cell_value(row, col)
                if isinstance(date, float) and isinstance(price, float) and price > 0:
                    day = xlrd.xldate_as_datetime(date, book.datemode).date()
                    # Both surveys are of Monday prices; a holiday can shift the date by a day.
                    monday = day - datetime.timedelta(days=day.weekday())
                    series[monday.isoformat()] = round(price, 3)


def main(gasoline, diesel, out):
    found = {}
    read(gasoline, found)
    read(diesel, found)
    if "regular" not in found.get("NUS", {}) or "regular" not in found.get("R40", {}):
        sys.exit("The spreadsheets don't look the way they used to; keeping the old averages.")
    weeks = sorted(found["NUS"]["regular"])[-WEEKS:]
    areas = {}
    for area, grades in sorted(found.items()):
        kept = {g: [s.get(w) for w in weeks] for g, s in grades.items()}
        kept = {g: v for g, v in kept.items() if v[-1] is not None or v[-2] is not None}
        if kept:
            areas[area] = kept
    with open(out, "w", encoding="utf-8") as f:
        json.dump({"weeks": weeks, "areas": areas}, f, separators=(",", ":"))
        f.write("\n")
    print(f"{len(areas)} areas, newest week {weeks[-1]}, US regular {areas['NUS']['regular'][-1]}")
    print({a: sorted(g) for a, g in areas.items()})


if __name__ == "__main__":
    main(*sys.argv[1:4])
