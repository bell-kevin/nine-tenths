"""Decides when a reading is good enough to show. No pictures here, only numbers.

A "look" is one picture's reading of one price: when the picture was taken, the
three digits, and how sure the reader was. One look is never enough.
"""
import re
from datetime import datetime, timedelta

HOUR = 3600
KEEP = 24 * HOUR
WINDOW = 3
TOGETHER = 24 * HOUR  # rounds can be hours apart, and a price rarely changes twice a day
SURE = 0.2
CLEAR = 0.9
LEAD = 4.0
CHANGE = 6.0  # a new price must be this much likelier than the old one in its own looks
LOW, HIGH = 0.75, 1.4


def good(look):
    return bool(look["digits"]) and look["share"] >= SURE and look["clear"] >= CLEAR


def tenths(digits):
    """The sign's three big digits, with the nine tenths every US price ends in."""
    return int(digits) * 10 + 9


def agreed(looks):
    """The price that a few looks in a row settle on, or None.

    At least two separate pictures must give the same three digits, and added up
    over all of them it must be well ahead of any other price."""
    looks = [k for k in looks if good(k)]
    if len(looks) < 2 or looks[-1]["at"] - looks[0]["at"] > TOGETHER:
        return None
    belief = {}
    for k in looks:
        for digits, share in {**k.get("others", {}), k["digits"]: k["share"]}.items():
            belief[digits] = belief.get(digits, 0) + share
    ranked = sorted(belief, key=belief.get, reverse=True)
    best = ranked[0]
    if sum(k["digits"] == best for k in looks) < 2:
        return None
    if len(ranked) > 1 and belief[best] < LEAD * belief[ranked[1]]:
        return None
    return best


def settle(looks, average, now):
    """The newest price the looks agree on: {tenths, at, until, looks}, or None."""
    looks = sorted((k for k in looks if k["at"] <= now + 600), key=lambda k: k["at"])
    found = None
    for end in range(2, len(looks) + 1):
        digits = agreed(looks[max(0, end - WINDOW):end]) or agreed(looks[end - 2:end])
        if not digits:
            continue
        price = tenths(digits)
        if average and not LOW * average <= price <= HIGH * average:
            continue
        same = [k for k in looks[:end] if k["digits"] == digits]
        if found and found["until"] <= looks[end - 1]["at"]:
            found = None
        if found and price != found["tenths"]:
            # On a small sign 2.69 can be read as 2.59 twice in a row. So a new
            # price takes three pictures in a row, and in those the reader must
            # hardly see the old one any more.
            old = str(found["tenths"])[:3]
            new = [k for k in looks[max(0, end - WINDOW):end] if k["digits"] == digits]
            if len(new) < WINDOW or sum(k["share"] for k in new) < CHANGE * sum(k.get("others", {}).get(old, 0) for k in new):
                continue
        found = {"tenths": price, "at": same[-1]["at"], "until": same[-1]["at"] + KEEP, "looks": len(same)}
    return found if found and found["until"] > now else None


def in_order(prices):
    """Drops everything when better gas is read as cheaper: a digit is wrong somewhere."""
    steps = [prices[f]["tenths"] for f in ("regular", "midgrade", "premium") if f in prices]
    return prices if steps == sorted(steps) else {k: v for k, v in prices.items() if k == "diesel"}


def average_for(averages, area, fuel):
    """The government's newest weekly average, in tenths of a cent."""
    for code in (area, "NUS"):
        known = [v for v in averages["areas"].get(code, {}).get(fuel, []) if v is not None]
        if known:
            return known[-1] * 1000
    return None


CLOCK = re.compile(r"(\d{1,2})\D?(\d\d)\s*([AP])M?\s*(\d{1,2})\D(\d{1,2})")


def clock_time(text, zone, now):
    """The time printed in the picture ("11:10PM 12/28"), as seconds, or None when it can't be read."""
    m = CLOCK.search(text.upper().replace(" ", ""))
    if not m:
        return None
    hour, minute, half, month, day = int(m[1]), int(m[2]), m[3], int(m[4]), int(m[5])
    here = datetime.fromtimestamp(now, zone)
    if not 1 <= hour <= 12:
        return None
    for year in (here.year, here.year - 1):
        try:
            then = datetime(year, month, day, hour % 12 + (12 if half == "P" else 0), minute, tzinfo=zone)
        except ValueError:
            return None
        if then <= here + timedelta(days=1):
            return int(then.timestamp())
    return None
