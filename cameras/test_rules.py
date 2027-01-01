"""python -m unittest discover -s cameras"""
import unittest
from zoneinfo import ZoneInfo

from rules import KEEP, agreed, average_for, clock_time, face, in_order, in_turns, outdated, possible, settle, slipped, with_nitro

NOW = 1_798_530_000


def look(minutes_ago, digits, share=0.6, clear=0.99, **others):
    return {"at": NOW - minutes_ago * 60, "digits": digits, "share": share, "clear": clear, "others": {k[1:]: v for k, v in others.items()}}


class Rules(unittest.TestCase):
    def test_one_look_is_never_enough(self):
        self.assertIsNone(settle([look(5, "269")], 2975, NOW))

    def test_a_first_price_takes_three_looks(self):
        self.assertIsNone(settle([look(35, "269"), look(5, "269")], 2975, NOW))
        self.assertEqual(settle([look(65, "269"), look(35, "269"), look(5, "269")], 2975, NOW), {"tenths": 2699, "at": NOW - 300, "until": NOW - 300 + KEEP, "looks": 3})
        # Austin on Dec 31: the sign said 4.29, with a wire across its last digit.
        wire = [look(35, "424", 0.55, _429=0.12), look(30, "424", 0.66, _429=0.1), look(25, "429", 0.69, _424=0.11)]
        self.assertIsNone(settle(wire, 4457, NOW))

    def test_one_slip_is_outvoted(self):
        looks = [look(65, "465", 0.6, _469=0.05), look(35, "465", 0.58, _469=0.05), look(5, "469", 0.2, _465=0.2)]
        self.assertEqual(agreed(looks), "465")

    def test_a_close_call_stays_out(self):
        self.assertIsNone(agreed([look(35, "465", 0.3, _469=0.28), look(5, "465", 0.3, _469=0.29)]))

    def test_a_new_price_takes_over_after_three_looks(self):
        old = [look(155, "269"), look(125, "269"), look(95, "269")]
        self.assertEqual(settle([*old, look(65, "275"), look(35, "275")], 2975, NOW)["tenths"], 2699)
        self.assertEqual(settle([*old, look(65, "275"), look(35, "275"), look(5, "275")], 2975, NOW)["tenths"], 2759)

    def test_of_two_prices_in_turn_the_higher_counts(self):
        looks = [look(65, "335"), look(35, "320"), look(5, "335")]
        self.assertEqual(in_turns(looks, 15, 2975, NOW), {"tenths": 3359, "at": NOW - 300, "until": NOW - 300 + KEEP, "looks": 3})
        self.assertEqual(in_turns([look(65, "320"), look(35, "335"), look(5, "320")], 15, 2975, NOW)["tenths"], 3359)

    def test_the_lower_one_goes_along_as_the_price_with_nitro(self):
        signs = [{"fuel": "regular", "turns": 15}, {"fuel": "diesel"}]
        prices = {"regular": {"tenths": 3359, "at": NOW}, "diesel": {"tenths": 4459, "at": NOW}}
        self.assertEqual(with_nitro(prices, signs), {"regular": {"tenths": 3359, "at": NOW, "nitro": 3209}, "diesel": {"tenths": 4459, "at": NOW}})
        self.assertNotIn("nitro", prices["regular"])  # what the next round starts from stays as it was

    def test_a_price_without_its_partner_stays_out(self):
        self.assertIsNone(in_turns([look(65, "320"), look(35, "320"), look(5, "320")], 15, 2975, NOW))
        self.assertIsNone(in_turns([look(65, "335"), look(35, "325"), look(5, "335")], 15, 2975, NOW))

    def test_prices_in_turn_can_change(self):
        looks = [look(150, "335"), look(125, "320"), look(100, "335"), look(75, "325"), look(50, "310"), look(25, "325")]
        self.assertEqual(in_turns(looks[:4], 15, 2975, NOW)["tenths"], 3359)
        self.assertEqual(in_turns(looks, 15, 2975, NOW)["tenths"], 3259)

    def test_a_misread_does_not_pass_for_a_new_price(self):
        # West Jordan on the morning of Dec 29: the sign still said 2.69.
        slips = [look(65, "259", 0.436, _269=0.267), look(35, "259", 0.42, _269=0.092), look(5, "259", 0.42, _269=0.092)]
        self.assertEqual(settle([look(455, "269"), look(425, "269"), look(395, "269"), *slips], 2975, NOW)["tenths"], 2699)

    def test_one_look_every_few_hours_keeps_a_price_alive(self):
        self.assertEqual(settle([look(900, "269"), look(400, "269"), look(5, "269")], 2975, NOW)["at"], NOW - 300)

    def test_far_from_the_average_stays_out(self):
        self.assertIsNone(settle([look(m, "169") for m in (65, 35, 5)], 2975, NOW))
        self.assertIsNone(settle([look(m, "869") for m in (65, 35, 5)], 2975, NOW))

    def test_blurry_looks_do_not_count(self):
        self.assertIsNone(settle([look(m, "269", clear=0.5) for m in (65, 35, 5)], 2975, NOW))
        self.assertIsNone(settle([look(65, "269", share=0.1), look(35, "269", share=0.1), look(5, "269", share=0.1)], 2975, NOW))

    def test_a_price_stays_for_a_week_like_one_that_a_person_shares(self):
        week = 7 * 24 * 60
        self.assertEqual(settle([look(week - m, "269") for m in (3, 5, 35)], 2975, NOW)["at"], NOW - (week - 35) * 60)
        self.assertIsNone(settle([look(week + m, "269") for m in (60, 30, 5)], 2975, NOW))
        kept = {"tenths": 2699, "at": NOW - 6 * 86400, "until": NOW + 86400, "looks": 9}
        self.assertEqual(settle([], 2975, NOW, kept), kept)  # the single readings are long gone
        self.assertIsNone(settle([], 2975, NOW + 86400, kept))

    def test_better_gas_is_never_cheaper(self):
        p = lambda t: {"tenths": t}
        self.assertEqual(set(in_order({"regular": p(2699), "premium": p(3299), "diesel": p(2999)})), {"regular", "premium", "diesel"})
        self.assertEqual(set(in_order({"regular": p(2699), "premium": p(2299), "diesel": p(2999)})), {"diesel"})

    def test_a_camera_that_turns_away_takes_nothing_back(self):
        # Cedar City on Dec 30: the view had dropped by a sign's height, so the reader saw the edge of it.
        read = [look(m, "339", 0.3) for m in (1830, 1800, 1770)]
        off = [look(m, d, share) for m, d, share in ((200, "390", 0.088), (170, "390", 0.115), (140, "199", 0.19), (110, "333", 0.08), (50, "226", 0.17), (5, "390", 0.04))]
        self.assertEqual(settle([*read, *off], 2975, NOW), {"tenths": 3399, "at": NOW - 1770 * 60, "until": NOW - 1770 * 60 + KEEP, "looks": 3})
        # Riverdale on Dec 29: 2.83 became 3.09, too blurry to be sure of at first.
        old = [look(275, "283"), look(245, "283"), look(215, "283")]
        faint = [look(95, "309", 0.154), look(65, "309", 0.109), look(5, "309", 0.098)]
        self.assertEqual(settle([*old, *faint], 2975, NOW)["at"], NOW - 215 * 60)

    def test_a_kept_price_gives_way_to_a_newer_one(self):
        kept = {"tenths": 2699, "at": NOW - 4 * 86400, "until": NOW + 3 * 86400, "looks": 9}
        new = [look(65, "299"), look(35, "299"), look(5, "299")]
        self.assertEqual(settle(new[:2], 2975, NOW, kept), kept)
        self.assertEqual(settle(new, 2975, NOW, kept), {"tenths": 2999, "at": NOW - 300, "until": NOW - 300 + KEEP, "looks": 3})
        self.assertEqual(settle([look(35, "269"), look(5, "269")], 2975, NOW, kept)["looks"], 10)

    def test_a_round_starts_where_the_last_one_ended(self):
        looks = [look(300 - 30 * i, d) for i, d in enumerate(("269", "269", "259", "269", "299", "299", "299", "299", "289"))]
        kept = None
        for end in range(1, len(looks) + 1):
            kept = settle(looks[max(0, end - 4):end], 2975, NOW, kept)
        self.assertEqual(kept, settle(looks, 2975, NOW))
        self.assertEqual(kept["tenths"], 2999)

    def test_a_picture_that_cannot_be_read_says_nothing(self):
        # Waukegan on Dec 30: the sign is only clear now and then.
        blurry = [look(m, d, 0.07, 0.88) for m, d in ((290, "407"), (260, "097"), (100, "437"))]
        self.assertEqual(settle([look(350, "497"), look(320, "497"), *blurry, look(5, "497")], 4786, NOW)["tenths"], 4979)

    def test_a_price_gas_cannot_have_is_no_rival(self):
        looks = [look(65, "339", 0.36, _939=0.07), look(35, "139", 0.366, _339=0.01), look(5, "339", 0.22, _139=0.18)]
        self.assertEqual(settle(looks, 2975, NOW)["tenths"], 3399)

    def test_a_hooked_seven_is_no_one_when_gas_cannot_cost_that(self):
        look = {"digits": "215", "share": 0.53, "others": {"275": 0.3, "271": 0.02}, "clear": 0.98}
        self.assertEqual(possible(look, 2975), {"digits": "275", "share": 0.3, "others": {"271": 0.02}, "clear": 0.98})
        self.assertEqual(possible(look, 2400), look)
        self.assertEqual(possible({**look, "others": {}}, 2975)["digits"], "215")

    def test_four_faint_looks_that_all_agree_make_a_price(self):
        old = [look(m, "283", 0.21) for m in (575, 545, 515)]
        faint = [look(95 - 30 * i, "309", share, _909=0.03) for i, share in enumerate((0.154, 0.109, 0.098, 0.171))]
        self.assertEqual(settle([*old, *faint[:3]], 2975, NOW)["tenths"], 2839)
        self.assertEqual(settle([*old, *faint], 2975, NOW)["tenths"], 3099)
        self.assertIsNone(settle([look(95 - 30 * i, "309", 0.15, _809=0.06) for i in range(4)], 2975, NOW))

    def test_a_sign_that_glows_in_the_dark_keeps_its_price(self):
        # Baskerville on Dec 31: the sign said 3.19 all afternoon, and from dusk on it looked like 3.09.
        old = [look(m, "319", 0.55) for m in (300, 270, 240)]
        night = [look(m, "309", 0.22, 0.92, _319=0.02) for m in (95, 65, 35, 5)]
        self.assertEqual(settle([*old, *night], 2975, NOW)["tenths"], 3199)
        self.assertEqual(settle([*old, *(look(m, "309", 0.5) for m in (65, 35, 5))], 2975, NOW)["tenths"], 3099)
        days = [look(m, "319", 0.55) for m in (1500, 1470, 1440)] + [look(m, "309", 0.22, 0.92) for m in range(1100, 0, -60)]
        self.assertEqual(settle(days, 2975, NOW)["tenths"], 3099)  # but not when it stays so by day

    def test_a_wire_across_a_digit_does_not_make_a_new_price(self):
        # Austin on Dec 31: the sign said 2.92, and from dusk on a wire hid the top of its 9.
        old = [look(m, "292", 0.95) for m in (300, 270, 240)]
        wire = [look(35, "242", 0.79, _292=0.127), look(20, "242", 0.79, _292=0.135), look(5, "242", 0.85, _292=0.092)]
        self.assertEqual(settle([*old, *wire], 2975, NOW)["tenths"], 2929)
        self.assertEqual(settle([*old, *(look(m, "242", 0.9) for m in (65, 35, 5))], 2975, NOW)["tenths"], 2929)
        days = [look(m, "292", 0.95) for m in (1500, 1470, 1440)] + [look(m, "242", 0.9) for m in range(1100, 0, -60)]
        self.assertEqual(settle(days, 2975, NOW)["tenths"], 2429)  # but it can be true when it stays so by day

    def test_blurry_pictures_alone_do_not_take_a_price_away(self):
        old = [look(275, "269"), look(245, "269"), look(215, "269")]
        self.assertEqual(settle([*old, look(95, "128", 0.001), look(65, "138", 0.001), look(5, "138", 0.001)], 2975, NOW)["tenths"], 2699)
        self.assertEqual(settle([*old, *(look(m, "259", 0.1, _269=0.06) for m in (95, 65, 5))], 2975, NOW)["tenths"], 2699)

    def test_faint_looks_at_the_same_price_keep_it(self):
        # Beach Park on Dec 29: 3.45 all along, with 8.45 close behind.
        looks = [look(275, "345", 0.9), look(245, "345", 0.9), look(215, "345", 0.32), *(look(m, "345", 0.21, _845=0.154) for m in (125, 95, 65, 5))]
        self.assertEqual(settle(looks, 3686, NOW)["tenths"], 3459)

    def test_prices_that_take_turns_on_one_sign(self):
        signs, averages = [{"fuel": "regular"}, {"fuel": "diesel"}], {"regular": 2975, "diesel": 4695}
        self.assertEqual(face(signs, "335", "red", averages)["fuel"], "regular")
        self.assertEqual(face(signs, "445", None, averages)["fuel"], "diesel")
        self.assertIsNone(face(signs, "399", None, averages))  # could be either
        self.assertIsNone(face(signs, "445", "red", averages))
        self.assertIsNone(face(signs, "", None, averages))  # dark between two prices

    def test_a_spot_one_digit_too_far_right(self):
        # St. George on Dec 30: 3.35 and its small 9 looked like 3.58.
        self.assertTrue(slipped(look(5, "358", 0.61), look(5, "335", 0.34)))
        self.assertFalse(slipped(look(5, "335", 0.4), look(5, "335", 0.13)))
        self.assertFalse(slipped(look(5, "299", 0.75), look(5, "129", 0.05)))
        self.assertFalse(slipped(look(5, "", 0), look(5, "", 0)))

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
        self.assertFalse(outdated(["IL 176 @ Darrell I Looking east [ 12/29/26 ar 11:34 AMl"], zone, now))
        self.assertTrue(outdated(["Lewis @Glen Flora /Looking south/06/14/23at11:51AM", "south/"], zone, now))
        self.assertFalse(outdated(["south/12/28/26at11:51AM", "12/29/26 at11:51AM"], zone, now))
        self.assertFalse(outdated(["Snapshots Unavailable"], zone, now))

    def test_a_date_that_reads_badly_says_nothing(self):
        zone = ZoneInfo("America/Chicago")
        now = 1_798_831_620  # January 1, 2027, 1:27 PM in Illinois, as Lake County's pictures read that day
        for text in ("Looking west | 1/1/27 at 1:27 PM", "king east / 1/1/2/ at 1:47", "12/9/27 a5 1:44 PM ", "north11/9/27et1:50PM", "0/0/27"):
            self.assertFalse(outdated([text], zone, now), text)
        self.assertTrue(outdated(["Looking west | 12/30/26 at 1:27 PM"], zone, now))
        self.assertTrue(outdated(["Looking west | 11/1/26 at 1:27 PM"], zone, now))


if __name__ == "__main__":
    unittest.main()
