"""Decides when a reading is good enough to show. No pictures here, only numbers.

A "look" is one picture's reading of one price: when the picture was taken, the
three digits, and how sure the reader was. One look is never enough. But once a price
is sure, it's like one that a person snapped and shared: it stays, with the time
it was read, until a newer one takes its place or it's a week old.
"""
import re
from datetime import date, datetime, timedelta

HOUR = 3600
KEEP = 7 * 24 * HOUR  # as long as a price that a person shares: KEEP_SECONDS in src/engine/post.ts
WINDOW = 3
TOGETHER = 24 * HOUR  # rounds can be hours apart, and a price rarely changes twice a day
SURE = 0.2
CLEAR = 0.85
LEAD = 4.0
CHANGE = 25.0  # a new price must be this much likelier than the old one in its own looks
BIG = 45  # cents: a price rarely moves this far at once, but a 9 that loses its top is a 4
FAINT = 0.05
STEADY = 4
NIGHT = 16 * HOUR
LOW, HIGH = 0.75, 1.4


def good(look):
    return bool(look["digits"]) and look["share"] >= SURE and look["clear"] >= CLEAR


def tenths(digits):
    """The sign's three big digits, with the nine tenths every US price ends in."""
    return int(digits) * 10 + 9


def sensible(digits, average):
    """Whether a price is possible at all, next to the area's average."""
    return bool(digits) and (not average or LOW * average <= tenths(digits) <= HIGH * average)


def possible(look, average):
    """The same look without the prices that gas can't cost. On some signs a lit 7 has
    a hook and passes for a 1, and then 2.75 is the likeliest price, not 2.15."""
    if sensible(look["digits"], average):
        return look
    left = {digits: share for digits, share in look.get("others", {}).items() if sensible(digits, average)}
    if not left:
        return look
    best = max(left, key=left.get)
    return {**look, "digits": best, "share": left.pop(best), "others": left}


def slipped(here, left):
    """Whether a spot sits one digit too far right, going by a second look one digit
    to its left. On a sign that says 3.35 and a small 9, the last two digits and
    the 9 can pass for 3.58, and then the spot to the left ends in the same 35."""
    return len(here["digits"]) == 3 and left["digits"][1:] == here["digits"][:2] and left["share"] >= max(FAINT, here["share"] / 3)


def face(signs, digits, color, averages):
    """Which of several prices that take turns in one place is showing now, or None.
    Red is regular and green is diesel, as on every such sign so far. When the color
    isn't clear, the price itself tells, unless it could be either."""
    if color:
        fits = [s for s in signs if s["fuel"] == {"red": "regular", "green": "diesel"}[color]]
    else:
        fits = signs
    fits = [s for s in fits if sensible(digits, averages[s["fuel"]])]
    return fits[0] if len(fits) == 1 else None


def agreed(looks, average=None):
    """The price that a few looks in a row settle on, or None.

    At least two separate pictures must give the same three digits, and added up
    over all of them it must be well ahead of any other price that gas could cost."""
    looks = [k for k in looks if good(k)]
    if len(looks) < 2 or looks[-1]["at"] - looks[0]["at"] > TOGETHER:
        return None
    belief = {}
    for k in looks:
        for digits, share in {**k.get("others", {}), k["digits"]: k["share"]}.items():
            if sensible(digits, average):
                belief[digits] = belief.get(digits, 0) + share
    ranked = sorted(belief, key=belief.get, reverse=True)
    best = ranked[0] if ranked else None
    if sum(k["digits"] == best for k in looks) < 2:
        return None
    if len(ranked) > 1 and belief[best] < LEAD * belief[ranked[1]]:
        return None
    return best


def steady(looks):
    """The price that several faint looks in a row all give, or None. A blurry sign
    can stay below the mark for hours, and still say the same thing every time."""
    said = {k["digits"] for k in looks}
    if len(looks) < STEADY or len(said) > 1 or looks[-1]["at"] - looks[0]["at"] > TOGETHER:
        return None
    if any(k["share"] < FAINT or k["clear"] < 0.75 for k in looks):
        return None
    rivals = {}
    for k in looks:
        for digits, share in k.get("others", {}).items():
            rivals[digits] = rivals.get(digits, 0) + share
    return said.pop() if sum(k["share"] for k in looks) >= LEAD * max(rivals.values(), default=0) else None


def changed(three, new, old):
    """Whether three pictures all show the new price, and hardly the old one."""
    return (len(three) == WINDOW and all(k["digits"] == new for k in three)
            and sum(k["share"] for k in three) >= CHANGE * sum(k.get("others", {}).get(old, 0) for k in three))


def doubtful(looks, new, old):
    """Whether a new price was there for less than a night, and is either read only half as surely as the
    old one was or a big step away from it. In the dark a sign's lights bleed into each other, and then
    3.19 can pass for 3.09 until the morning. And with a wire across its 9, 2.92 can pass for 2.42."""
    run = []
    for k in reversed([k for k in looks if k["share"] >= FAINT]):
        if k["digits"] != new:
            break
        run.append(k)
    if not run or run[0]["at"] - run[-1]["at"] > NIGHT:
        return False
    before = sorted(k["share"] for k in [k for k in looks if good(k) and k["digits"] == old][-6:])
    now = sum(k["share"] for k in run[:WINDOW]) / len(run[:WINDOW])
    return abs(int(new) - int(old)) >= BIG or bool(before) and now < before[len(before) // 2] / 2


def settle(looks, average, now, kept=None):
    """The newest price the looks agree on: {tenths, at, until, looks}, or None.

    `kept` is what the last round ended with. A camera that turns away, breaks or
    can't see for fog takes nothing back: only a newer price does, or a week. And
    a picture that can't be read says nothing, so it doesn't come between two
    that can."""
    looks = sorted((k for k in looks if k["at"] <= now + 600), key=lambda k: k["at"])
    found = kept
    for end in range(1, len(looks) + 1):
        newest = looks[end - 1]
        if found and newest["at"] <= found["at"]:
            continue
        if found and found["until"] <= newest["at"]:
            found = None
        clear, last = [k for k in looks[:end] if good(k)][-WINDOW:], looks[max(0, end - STEADY):end]
        if found:
            digits = agreed(clear, average) or agreed(clear[-2:], average)
        else:  # a wire in the wind made 4.24 of 4.29 twice, so a first price takes three
            digits = len(clear) == WINDOW and agreed(clear, average)
        digits = good(newest) and digits or steady(last)
        if not digits or digits != newest["digits"] or not sensible(digits, average):
            continue
        price = tenths(digits)
        if found and price != found["tenths"]:
            # On a small sign 2.69 can be read as 2.59 twice in a row. So a new
            # price takes three pictures in a row, and in those the reader must
            # hardly see the old one any more.
            old = str(found["tenths"])[:3]
            if not any(changed(three, digits, old) for three in (clear, last[-WINDOW:])) or doubtful(looks[:end], digits, old):
                continue
        if found and price == found["tenths"]:
            count = found["looks"] + 1
        else:
            count = max(sum(k["digits"] == digits for k in group) for group in (clear, last))
        found = {"tenths": price, "at": newest["at"], "until": newest["at"] + KEEP, "looks": count}
    return found if found and found["until"] > now else None


def in_turns(looks, gap, average, now, kept=None):
    """The same as `settle`, for a sign that shows two prices in turn: a lower one for a
    club card or cash, and `gap` cents above it the one that everybody pays. Only that
    one counts, and only when both were seen with the right gap between them. A digit
    that's read wrong has no partner, so this takes no price that `settle` wouldn't."""
    looks = sorted((k for k in looks if good(k) and k["at"] <= now + 600), key=lambda k: k["at"])
    found = kept
    for end in range(WINDOW, len(looks) + 1):
        newest = looks[end - 1]
        if found and newest["at"] <= found["at"]:
            continue
        said = [k["digits"] for k in looks[max(0, end - 6):end] if k["at"] > newest["at"] - TOGETHER]
        for high in (newest["digits"], str(int(newest["digits"]) + gap)):
            low = str(int(high) - gap)
            both = sum(d in (high, low) for d in said[-4:])
            if high in said and low in said and both >= WINDOW and sensible(high, average):
                same = found and found["tenths"] == tenths(high) and found["until"] > newest["at"]
                found = {"tenths": tenths(high), "at": newest["at"], "until": newest["at"] + KEEP, "looks": found["looks"] + 1 if same else sum(d in (high, low) for d in said)}
                break
    return found if found and found["until"] > now else None


def with_nitro(prices, signs):
    """At a Maverik, the lower of the two prices is the one with Nitro, its own card. It goes along with the one that everybody pays."""
    gaps = {s["fuel"]: s["turns"] * 10 for s in signs if "turns" in s}
    return {fuel: {**price, "nitro": price["tenths"] - gaps[fuel]} if fuel in gaps else price for fuel, price in prices.items()}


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


DATE = re.compile(r"(\d\d?)/(\d\d?)/(\d\d)")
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


def outdated(texts, zone, now):
    """Whether the date printed in the picture ("12/29/26 at 11:34 AM") is from before today, going by
    several readings of it. Some cameras froze months ago, and their owner still sends the old picture.
    A 7 often reads as a slash there, so a date that can't be made out, or is yet to come, says nothing:
    the picture counts then, because one that's the same as last time never does."""
    here = datetime.fromtimestamp(now, zone)
    first, dates = (here - timedelta(hours=1)).date(), set()
    for m in (m for text in texts for m in DATE.finditer(text)):
        try:
            dates.add(date(2000 + int(m[3]), int(m[1]), int(m[2])))
        except ValueError:  # no such day
            pass
    return any(d < first for d in dates) and not any(first <= d <= here.date() for d in dates)