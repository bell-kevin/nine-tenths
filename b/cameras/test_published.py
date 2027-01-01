import unittest

from published import EVERY, KEEP, ask, read_table

FUELS = {"regular": "REGULAR GASOLINE", "midgrade": "PLUS GASOLINE", "premium": "PREMIUM GASOLINE", "diesel": "DIESEL"}
ENTRY = {"source": "test", "page": "https://example.org/", "fuels": FUELS}
AVERAGES = {"regular": 3518, "midgrade": 4061, "premium": 4400, "diesel": 5000}
NOW = 1798526000  # Dec 29, 2026, 06:33 UTC


def page(regular="$3.479", day="12/28/2026"):
    return f"""<table><thead><tr><th>Fuel</th><th>Effective</th><th>Price</th></tr></thead><tbody>
    <tr><td>REGULAR GASOLINE &#8211; 87 Octane</td><td>{day}</td><td>{regular}</td></tr>
    <tr><td>PLUS GASOLINE – 89 Octane</td><td>{day}</td><td>$4.119</td></tr>
    <tr><td>PREMIUM GASOLINE – 91 Octane</td><td>{day}</td><td>$4.479</td></tr>
    <tr><td>ULTRA GASOLINE – 94 Octane</td><td>{day}</td><td>$4.559</td></tr>
    <tr><td><strong>DIESEL</strong> (ULSD) – Ultra Low Sulfuric</td><td>{day}</td><td>$5.559</td></tr>
    </tbody></table>"""


def nobody(url):
    raise OSError("no answer")


class Table(unittest.TestCase):
    def test_reads_each_fuel(self):
        found = read_table(page(), FUELS)
        self.assertEqual({f: p["tenths"] for f, p in found.items()}, {"regular": 3479, "midgrade": 4119, "premium": 4479, "diesel": 5559})
        self.assertEqual(found["regular"]["since"], "2026-12-28")

    def test_leaves_out_what_it_does_not_understand(self):
        self.assertNotIn("regular", read_table(page(regular="call us"), FUELS))
        self.assertNotIn("regular", read_table(page() + page(), FUELS))
        self.assertEqual(read_table("<p>Down for maintenance</p>", FUELS), {})


class Ask(unittest.TestCase):
    def test_keeps_the_time_it_looked(self):
        prices = ask(ENTRY, {}, AVERAGES, lambda url: page().encode(), NOW)
        self.assertEqual(prices["regular"], {"tenths": 3479, "since": "2026-12-28", "at": NOW, "until": NOW + KEEP})

    def test_leaves_the_page_alone_for_a_few_hours(self):
        memory = {}
        ask(ENTRY, memory, AVERAGES, lambda url: page().encode(), NOW)
        again = ask(ENTRY, memory, AVERAGES, lambda url: self.fail("asked too soon"), NOW + EVERY - 1)
        self.assertEqual(again["regular"]["at"], NOW)

    def test_a_broken_page_keeps_the_last_look_until_it_runs_out(self):
        memory = {}
        ask(ENTRY, memory, AVERAGES, lambda url: page().encode(), NOW)
        self.assertEqual(ask(ENTRY, memory, AVERAGES, nobody, NOW + KEEP - 1)["diesel"]["at"], NOW)
        self.assertEqual(ask(ENTRY, memory, AVERAGES, nobody, NOW + KEEP), {})
        self.assertEqual(ask(ENTRY, {}, AVERAGES, nobody, NOW), {})

    def test_drops_prices_that_make_no_sense(self):
        self.assertNotIn("regular", ask(ENTRY, {}, AVERAGES, lambda url: page(regular="$9.479").encode(), NOW))
        self.assertEqual(ask(ENTRY, {}, AVERAGES, lambda url: page(day="06/01/2026").encode(), NOW), {})


if __name__ == "__main__":
    unittest.main()
