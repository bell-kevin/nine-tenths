"""python -m unittest discover -s cameras"""
import unittest
from zoneinfo import ZoneInfo

from rules import agreed, average_for, clock_time, in_order, settle

NOW = 1_798_530_000


def look(minutes_ago, digits, share=0.6, clear=0.99, **others):
    return {"at": NOW - minutes_ago * 60, "digits": digits, "share": share, "clear": clear, "others": {k[1:]: v for k, v in others.items()}}


class Rules(unittest.TestCase):
    def test_one_look_is_never_enough(self):
        self.assertIsNone(settle([look(5, "269")], 2975, NOW))

    def test_two_looks_that_agree_make_a_price(self):
        self.assertEqual(settle([look(35, "269"), look(5, "269")], 2975, NOW), {"tenths": 2699, "at": NOW - 300, "until": NOW - 300 + 86400, "looks": 2})

    def test_one_slip_is_outvoted(self):
        looks = [look(65, "465", 0.3, _469=0.1), look(35, "465", 0.58, _469=0.05), look(5, "469", 0.26, _465=0.2)]
        self.assertEqual(agreed(looks), "465")

    def test_a_close_call_stays_out(self):
        self.assertIsNone(agreed([look(35, "465", 0.3, _469=0.28), look(5, "465", 0.3, _469=0.29)]))

    def test_a_new_price_takes_over_after_two_looks(self):
        old = [look(95, "269"), look(65, "269")]
        self.assertEqual(settle([*old, look(35, "275")], 2975, NOW)["tenths"], 2699)
        self.assertEqual(settle([*old, look(35, "275"), look(5, "275")], 2975, NOW)["tenths"], 2759)

    def test_a_misread_does_not_pass_for_a_new_price(self):
        # West Jordan, Dec 29, 5:56 AM: the sign still said 2.69.
        slips = [look(35, "259", 0.44, _269=0.267), look(5, "259", 0.6, _269=0.16)]
        self.assertEqual(settle([look(425, "269"), look(395, "269"), *slips], 2975, NOW)["tenths"], 2699)

    def test_one_look_every_few_hours_keeps_a_price_alive(self):
        self.assertEqual(settle([look(900, "269"), look(400, "269"), look(5, "269")], 2975, NOW)["at"], NOW - 300)

    def test_a_big_jump_needs_a_third_look(self):
        old = [look(125, "269"), look(95, "269")]
        self.assertEqual(settle([*old, look(65, "369"), look(35, "369")], 2975, NOW)["tenths"], 2699)
        self.assertEqual(settle([*old, look(65, "369"), look(35, "369"), look(5, "369")], 2975, NOW)["tenths"], 3699)

    def test_far_from_the_average_stays_out(self):
        self.assertIsNone(settle([look(35, "169"), look(5, "169")], 2975, NOW))
        self.assertIsNone(settle([look(35, "869"), look(5, "869")], 2975, NOW))

    def test_blurry_looks_do_not_count(self):
        self.assertIsNone(settle([look(35, "269", clear=0.5), look(5, "269", clear=0.5)], 2975, NOW))
        self.assertIsNone(settle([look(35, "269", share=0.1), look(5, "269", share=0.1)], 2975, NOW))

    def test_prices_run_out_after_a_day(self):
        self.assertIsNone(settle([look(1500, "269"), look(1470, "269")], 2975, NOW))

    def test_better_gas_is_never_cheaper(self):
        p = lambda t: {"tenths": t}
        self.assertEqual(set(in_order({"regular": p(2699), "premium": p(3299), "diesel": p(2999)})), {"regular", "premium", "diesel"})
        self.assertEqual(set(in_order({"regular": p(2699), "premium": p(2299), "diesel": p(2999)})), {"diesel"})

    def test_the_newest_average_counts(self):
        averages = {"areas": {"R40": {"regular": [3.1, 2.975, None]}, "NUS": {"diesel": [4.7]}}}
        self.assertEqual(average_for(averages, "R40", "regular"), 2975)
        self.assertEqual(average_for(averages, "R40", "diesel"), 4700)

    def test_the_clock_in_the_picture(self):
        zone = ZoneInfo("America/Denver")
        now = 1_798_526_000  # Dec 28, 2026, 11:33 PM in Denver
        self.assertEqual(now - clock_time("11:10PM12/28", zone, now), 23 * 60 + 20)
        self.assertEqual(clock_time("11=10PM 12/28", zone, now), clock_time("11:10 PM 12/28", zone, now))
        self.assertIsNone(clock_time("udot.utah.gov", zone, now))
        self.assertLess(clock_time("11:10PM12/31", zone, now), now)


if __name__ == "__main__":
    unittest.main()
