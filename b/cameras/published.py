"""Prices that a road's owner posts itself, for the stations along that road.

The New Jersey Turnpike Authority sets one price per fuel for every Sunoco on
the Turnpike and the Garden State Parkway, and posts it on one page. So one
small page, read a few times a day, gives today's prices for all of them.
"""
import re
from datetime import datetime
from html.parser import HTMLParser

from rules import HIGH, LOW, in_order

DAY = 24 * 3600
EVERY = 3 * 3600  # how long to leave the owner's page alone after reading it
KEEP = DAY  # how long a price stands when the page can't be read again
OLD = 30 * DAY  # a price in force for longer than this means a forgotten page


class Rows(HTMLParser):
    """The text of every table row on a page, cell by cell."""

    def __init__(self):
        super().__init__()
        self.rows, self.cell = [], None

    def handle_starttag(self, tag, _):
        if tag == "tr":
            self.rows.append([])
        elif tag in ("td", "th") and self.rows:
            self.cell = []

    def handle_data(self, text):
        if self.cell is not None:
            self.cell.append(text)

    def handle_endtag(self, tag):
        if tag in ("td", "th") and self.cell is not None:
            self.rows[-1].append(" ".join("".join(self.cell).split()))
            self.cell = None


def read_table(page, fuels):
    """{fuel: {tenths, since}} from rows like "REGULAR GASOLINE | 12/28/2026 | $3.479".

    `fuels` says how each fuel's row starts. A fuel with no row, or with more
    than one, is left out: then the page has changed and needs a person's look."""
    parser = Rows()
    parser.feed(page)
    found = {}
    for fuel, start in fuels.items():
        rows = [r for r in parser.rows if r and r[0].upper().startswith(start)]
        if len(rows) != 1:
            continue
        text = " | ".join(rows[0][1:])
        price, day = re.findall(r"\$(\d)\.(\d{3})\b", text), re.findall(r"\b(\d\d)/(\d\d)/(20\d\d)\b", text)
        if len(price) == 1 and len(day) == 1:
            month, date, year = day[0]
            found[fuel] = {"tenths": int("".join(price[0])), "since": f"{year}-{month}-{date}"}
    return found


def ask(entry, memory, averages, fetch, now):
    """The owner's posted prices, each with when we last saw it and when it runs out.

    The page is read again only when the last look is a few hours old. If that
    fails, or the page shows nothing usable, the last good look stands until it
    runs out."""
    if now - memory.get("at", 0) >= EVERY:
        try:
            posted = read_table(fetch(entry["page"]).decode("utf-8", "replace"), entry["fuels"])
            fits = in_order({f: p for f, p in posted.items() if usable(p, averages.get(f), now)})
            print(f"{entry['source']}: posted {posted}, usable {sorted(fits)}")
            if fits:
                memory.clear()
                memory.update({"at": now, "prices": fits})
        except Exception as problem:
            print(f"{entry['source']}: {type(problem).__name__}: {problem}")
    at = memory.get("at", 0)
    if now >= at + KEEP:
        return {}
    return {fuel: {**p, "at": at, "until": at + KEEP} for fuel, p in memory["prices"].items()}


def usable(price, average, now):
    """Close enough to the area's average, and in force since some recent day."""
    age = now - datetime.fromisoformat(price["since"] + "T00:00:00+00:00").timestamp()
    return -DAY <= age <= OLD and (not average or LOW * average <= price["tenths"] <= HIGH * average)
