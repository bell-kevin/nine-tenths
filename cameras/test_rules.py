"""python -m unittest discover -s cameras"""
import unittest
from zoneinfo import ZoneInfo

from rules import agreed, average_for, clock_time, dated_today, face, in_order, settle

NOW = 1_798_530_000


def look(minutes_ago, digits, share=0.6, clear=0.99, **others):
    return {"at": NOW - minutes_ago * 60, "digits": digits, "share": share, "clear": clear, "others": {k[1:]: v for k, v in others.items()}}


class Rules(unittest.TestCase):
    def test_one_look_is_never_enough(self):
        self.assertIsNone(settle([look(5, "269")], 2975, NOW))

    def test_two_looks_that_agree_make_a_price(self):
        self.assertEqual(settle([look(35, "269"), look(5, "269")], 2975, NOW), {"tenths": 2699, "at": NOW - 300, "until": NOW - 300 + 86400, "looks": 2})

    def test_one_slip_is_outvoted(self):
        looks = [look(65, "465", 0.6, _469=0.05), look(35, "465", 0.58, _469=0.05), look(5, "469", 0.2, _465=0.2)]
        self.assertEqual(agreed(looks), "465")

    def test_a_close_call_stays_out(self):
        self.assertIsNone(agreed([look(35, "465", 0.3, _469=0.28), look(5, "465", 0.3, _469=0.29)]))

    def test_a_new_price_takes_over_after_three_looks(self):
        old = [look(125, "269"), look(95, "269")]
        self.assertEqual(settle([*old, look(65, "275"), look(35, "275")], 2975, NOW)["tenths"], 2699)
        self.assertEqual(settle([*old, look(65, "275"), look(35, "275"), look(5, "275")], 2975, NOW)["tenths"], 2759)

    def test_a_misread_does_not_pass_for_a_new_price(self):
        # West Jordan on the morning of Dec 29: the sign still said 2.69.
        slips = [look(65, "259", 0.436, _269=0.267), look(35, "259", 0.42, _269=0.092), look(5, "259", 0.42, _269=0.092)]
        self.assertEqual(settle([look(425, "269"), look(395, "269"), *slips], 2975, NOW)["tenths"], 2699)

    def test_one_look_every_few_hours_keeps_a_price_alive(self):
        self.assertEqual(settle([look(900, "269"), look(400, "269"), look(5, "269")], 2975, NOW)["at"], NOW - 300)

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

    def test_a_price_that_left_the_sign_goes_away(self):
        # Riverdale on Dec 29: 2.83 became 3.09, but too blurry to show it.
        old = [look(245, "283"), look(215, "283")]
        faint = [look(95, "309", 0.154), look(65, "309", 0.109), look(5, "309", 0.098)]
        self.assertEqual(settle([*old, *faint[:2]], 2975, NOW)["tenths"], 2839)
        self.assertIsNone(settle([*old, *faint], 2975, NOW))
        # One picture that can't be read must not bring the old price back.
        self.assertIsNone(settle([*old, look(125, "309", 0.17), *faint[:2], look(5, "310", 0.045)], 2975, NOW))

    def test_four_faint_looks_that_all_agree_make_a_price(self):
        old = [look(545, "283"), look(515, "283")]
        faint = [look(95 - 30 * i, "309", share, _909=0.03) for i, share in enumerate((0.154, 0.109, 0.098, 0.171))]
        self.assertIsNone(settle([*old, *faint[:3]], 2975, NOW))
        self.assertEqual(settle([*old, *faint], 2975, NOW)["tenths"], 3099)
        self.assertIsNone(settle([look(95 - 30 * i, "309", 0.15, _809=0.06) for i in range(4)], 2975, NOW))

    def test_blurry_pictures_alone_do_not_take_a_price_away(self):
        old = [look(245, "269"), look(215, "269")]
        self.assertEqual(settle([*old, look(95, "128", 0.001), look(65, "138", 0.001), look(5, "138", 0.001)], 2975, NOW)["tenths"], 2699)
        self.assertEqual(settle([*old, *(look(m, "259", 0.1, _269=0.06) for m in (95, 65, 5))], 2975, NOW)["tenths"], 2699)

    def test_faint_looks_at_the_same_price_keep_it(self):
        # Beach Park on Dec 29: 3.45 all along, with 8.45 close behind.
        looks = [look(245, "345", 0.9), look(215, "345", 0.32), *(look(m, "345", 0.21, _845=0.154) for m in (125, 95, 65, 5))]
        self.assertEqual(settle(looks, 3686, NOW)["tenths"], 3459)

    def test_prices_that_take_turns_on_one_sign(self):
        signs, averages = [{"fuel": "regular"}, {"fuel": "diesel"}], {"regular": 2975, "diesel": 4695}
        self.assertEqual(face(signs, "335", "red", averages)["fuel"], "regular")
        self.assertEqual(face(signs, "445", None, averages)["fuel"], "diesel")
        self.assertIsNone(face(signs, "399", None, averages))  # could be either
        self.assertIsNone(face(signs, "445", "red", averages))
        self.assertIsNone(face(signs, "", None, averages))  # dark between two prices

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

    def test_a_frozen_camera_is_left_out(self):
        zone = ZoneInfo("America/Chicago")
        now = 1_798_566_000  # Dec 29, 2026, 11:40 AM in Chicago
        self.assertTrue(dated_today("IL 176 @ Darrell I Looking east [ 12/29/26 ar 11:34 AMl", zone, now))
        self.assertFalse(dated_today("Lewis @Glen Flora /Looking south/06/14/23at11:51AM", zone, now))
        self.assertFalse(dated_today("Snapshots Unavailable", zone, now))


if __name__ == "__main__":
    unittest.main()
