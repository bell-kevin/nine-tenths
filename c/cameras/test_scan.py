import json
import pathlib
import unittest

import catalog
import finds
import pictures
import scan
import tally

HERE = pathlib.Path(__file__).parent
DAY = 86400
AVERAGES = {"areas": {"STX": {"regular": [2.887]}, "R30": {"diesel": [4.438]}, "NUS": {"regular": [3.324], "diesel": [4.786]}}}


def seen(digits, at, x=100, share=0.8):
    return {"at": at, "size": [960, 540], "prices": [[digits, share, 0.95, "red", [x, 50, x + 20, 50, x + 20, 62, x, 62], 0.9, {}]]}


class Lists(unittest.TestCase):
    def test_every_owner_has_a_list_and_its_rules_on_record(self):
        owners = json.loads((HERE / "owners.json").read_text())["owners"]
        self.assertEqual({o["id"] for o in owners}, set(catalog.OWNERS))
        self.assertTrue(all(o["name"] and o["link"].startswith("https://") and o["says"] for o in owners))

    def test_video_only_close_to_a_station(self):
        both = {"still": "a", "video": "b"}
        self.assertEqual(catalog.best(both, 120), both)
        self.assertEqual(catalog.best(both, 900), {"still": "a"})
        self.assertEqual(catalog.best(both, None), {"still": "a"})
        self.assertEqual(catalog.best({"video": "b"}, None), {"video": "b"})
        self.assertEqual(catalog.best({}, 5), {})

    def test_nearest_station(self):
        squares = {(3024, -9776): [["n1", 30.2400, -97.7500]]}
        self.assertAlmostEqual(catalog.nearest(squares, 30.2410, -97.7500), 111, delta=1)
        self.assertIsNone(catalog.nearest(squares, 30.2495, -97.7500))
        self.assertIsNone(catalog.nearest(squares, 40, -97))

    def test_robots(self):
        kept = catalog.get
        try:
            catalog.get = lambda url, **_: ((b"User-agent: *\nDisallow: /private/\n" if "good" in url else b"User-Agent: *\nDisallow: /\n"), None)
            self.assertEqual(catalog.welcome({"https://good.example/a.jpg", "https://good.example/private/b.jpg", "https://bad.example/c.jpg"}), {"https://good.example/a.jpg"})

            def missing(url, **_):
                raise OSError("404")
            catalog.get = missing
            self.assertEqual(catalog.welcome({"https://none.example/a.jpg"}), {"https://none.example/a.jpg"})
        finally:
            catalog.get = kept


class Rounds(unittest.TestCase):
    def test_close_cameras_every_day_and_the_others_once_a_week(self):
        cameras = {**{f"near-{i}": {"owner": "a", "station": 300} for i in range(5)}, **{f"far-{i}": {"owner": "a"} for i in range(70)}}
        days = [scan.due(cameras, day) for day in range(7)]
        self.assertTrue(all(f"near-{i}" in d for d in days for i in range(5)))
        self.assertTrue(all(sum(f"far-{i}" in d for d in days) == 1 for i in range(70)))

    def test_one_machine_per_owner(self):
        cameras = {f"{o}-{i}": {"owner": o} for o, n in (("a", 50), ("b", 30), ("c", 25), ("d", 2)) for i in range(n)}
        shares = [scan.mine(cameras, part, 3) for part in (1, 2, 3)]
        self.assertEqual(sum(len(s) for s in shares), len(cameras))
        for owner in "abcd":
            self.assertEqual(sum(any(c["owner"] == owner for c in s.values()) for s in shares), 1)

    def test_a_broken_camera_stops_nothing(self):
        kept = scan.picture, scan.PAUSE, scan.look
        try:
            def fake(camera):
                if camera["still"] == "bad":
                    raise OSError("gone")
                return __import__("numpy").zeros((8, 8, 3), "uint8")
            scan.picture, scan.PAUSE, scan.look = fake, 0, lambda finder, picture, near: ([["289"]], ["BP"])
            out, _ = scan.scan({"x": {"owner": "a", "still": "bad"}, "y": {"owner": "a", "still": "ok"}}, lambda: None)
        finally:
            scan.picture, scan.PAUSE, scan.look = kept
        self.assertIn("gone", out["x"]["problem"])
        self.assertEqual((out["y"]["prices"], out["y"]["words"]), ([["289"]], ["BP"]))


    def test_leaves_an_owner_alone_that_does_not_answer(self):
        kept, asked = (scan.picture, scan.PAUSE), []

        def refused(camera):
            asked.append(camera)
            raise OSError("refused")
        try:
            scan.picture, scan.PAUSE = refused, 0
            out, views = scan.scan({f"x{i}": {"owner": "a"} for i in range(90)}, lambda: None)
        finally:
            scan.picture, scan.PAUSE = kept
        self.assertEqual((len(asked), len(out), views), (scan.REFUSED, scan.REFUSED, {}))


class Videos(unittest.TestCase):
    def test_takes_the_newest_piece_of_the_sharpest_version(self):
        asked, kept = [], pictures.get
        files = {
            "https://v.example/live/playlist.m3u8": b"#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=300000,RESOLUTION=320x240\nlow.m3u8\n#EXT-X-STREAM-INF:PROGRAM-ID=1,BANDWIDTH=900000\nhigh.m3u8\n",
            "https://v.example/live/high.m3u8": b"#EXTM3U\n#EXTINF:4,\n1.ts\n#EXTINF:4,\n2.ts\n",
            "https://v.example/live/2.ts": b"not a film",
        }
        try:
            pictures.get = lambda url, **_: (asked.append(url), (files[url], None))[1]
            self.assertIsNone(pictures.frame("https://v.example/live/playlist.m3u8"))
        finally:
            pictures.get = kept
        self.assertEqual(asked[-1], "https://v.example/live/2.ts")
        self.assertEqual(len(asked), 3)


    def test_a_still_when_the_video_fails(self):
        kept = pictures.frame, pictures.decode, pictures.get

        def broken(url):
            raise OSError("403")
        try:
            pictures.frame, pictures.decode, pictures.get = broken, lambda data: data, lambda url, **_: (url, None)
            self.assertEqual(pictures.picture({"video": "v", "still": "s"}), "s")
            self.assertRaises(OSError, pictures.picture, {"video": "v"})
        finally:
            pictures.frame, pictures.decode, pictures.get = kept


class Tally(unittest.TestCase):
    camera = {"austin-1": {"owner": "austin", "place": "A St at B St", "lat": 30.2, "lng": -97.7, "still": "https://x.example/1.jpg", "station": 80}}

    def run_days(self, *days):
        out = {}
        for row in days:
            out = tally.tally(self.camera, {"austin-1": row}, out, AVERAGES, {"austin": "TX"}, row["at"] + 60)
        return out

    def test_the_same_spot_on_two_days_comes_before_one_clear_look(self):
        out = self.run_days(seen("269", 10 * DAY), seen("271", 11 * DAY, x=104))
        spots = out["cameras"]["austin-1"]["spots"]
        self.assertEqual([[k[1] for k in s["seen"]] for s in spots], [["269", "271"]])
        self.assertGreater(tally.score(spots[0]), 2)

    def test_numbers_no_gas_could_cost_are_dropped(self):
        self.assertEqual(self.run_days(seen("199", 10 * DAY))["cameras"], {})
        self.assertEqual(tally.as_a_price(["215", 0.5, 0.9, None, [], 0.9, {"275": 0.3}], AVERAGES, "TX"), ["275", 0.3, 0.9, None, [], 0.9])
        self.assertEqual(tally.as_a_price(["459", 0.5, 0.9, None, [], 0.9, {}], AVERAGES, "TX")[0], "459")
        self.assertIsNone(tally.as_a_price(["199", 0.5, 0.9, None, [], 0.9, {}], AVERAGES, "TX"))

    def test_leaves_out_what_the_camera_prints_into_its_picture(self):
        cameras = {f"austin-{i}": self.camera["austin-1"] for i in range(9)}
        finds = {name: seen(f"26{i}", 10 * DAY) for i, name in enumerate(cameras)}  # a clock, in the same place everywhere
        finds["austin-0"]["prices"].append(["271", 0.8, 0.95, "red", [500, 200, 520, 200, 520, 212, 500, 212], 0.9, {}])
        out = tally.tally(cameras, finds, {}, AVERAGES, {"austin": "TX"}, 10 * DAY + 60)
        self.assertEqual({n: [s["seen"][0][1] for s in c["spots"]] for n, c in out["cameras"].items()}, {"austin-0": ["271"]})
        road = {"austin-1": {**self.camera["austin-1"], "place": "US 290 at A St"}}
        self.assertEqual(tally.tally(road, {"austin-1": seen("290", 10 * DAY)}, {}, AVERAGES, {"austin": "TX"}, 10 * DAY + 60)["cameras"], {})

    def test_counts_and_marks_the_cameras_that_moved(self):
        out = self.run_days({**seen("269", 10 * DAY), "view": "new", "looks": 1}, {**seen("269", 11 * DAY), "view": "turned away", "looks": 3, "ways": 2})
        self.assertEqual(out["looked"], {"austin": {"cameras": 1, "pictures": 3, "moved": 1, "turning": 1}})
        self.assertEqual(out["cameras"]["austin-1"]["moved"], 11 * DAY)

    def test_forgets_after_three_weeks(self):
        out = self.run_days(seen("269", 10 * DAY), {"at": 40 * DAY, "problem": "gone"})
        self.assertEqual(out["cameras"], {})
        self.assertEqual(out["looked"], {"austin": {"cameras": 1, "pictures": 0, "moved": 0, "turning": 0}})

    def test_a_streets_name_is_no_price(self):
        for place, kept in (("700 E at 3300 S", []), ("7300 S", ["330"])):
            camera = {"austin-1": {**self.camera["austin-1"], "place": place}}
            out = tally.tally(camera, {"austin-1": seen("330", 10 * DAY)}, {}, AVERAGES, {"austin": "TX"}, 10 * DAY + 60)
            self.assertEqual([s["seen"][0][1] for c in out["cameras"].values() for s in c["spots"]], kept)


class Finds(unittest.TestCase):
    def test_lists_only_what_nobody_looked_at(self):
        spot = {"size": [960, 540], "corners": [100, 50, 120, 50, 120, 62, 100, 62], "seen": []}
        cameras = {n: {"spots": [spot]} for n in ("a", "b", "c")}
        looked = [{"id": "a", "at": [111, 57], "why": "A clock"}, {"id": "b", "at": [500, 57], "why": "A clock"}]
        self.assertEqual([n for n, _ in finds.fresh(cameras, {"c"}, looked)], ["b"])
        cameras["b"]["still"] = "https://example.com/b.jpg"
        self.assertEqual([n for n, _ in finds.fresh(cameras, {"c", "https://example.com/b.jpg"}, looked)], [])

    def test_a_camera_keeps_its_name_when_its_number_changes(self):
        self.assertEqual(catalog.named("https://public.carsprogram.org/cameras/IN/INDOT_676_jk5us5tPa7jS6DVS.flv.png"), "INDOT_676")
        self.assertEqual(catalog.named("https://public.carsprogram.org/cameras/MN/C30306-v2"), "C30306-v2")
        self.assertEqual(catalog.named("https://cocam.carsprogram.org/Snapshots/025N25090CAM1RHS.flv.png"), "025N25090CAM1RHS")
        self.assertEqual(catalog.named(None), "")

    def test_every_look_has_a_reason_and_a_camera(self):
        rows = json.loads((HERE / "looked.json").read_text())
        self.assertTrue(all(set(r) == {"id", "at", "why"} and r["id"].rsplit("-", 1)[0] and len(r["at"]) == 2 for r in rows))
        self.assertFalse({r["id"] for r in rows} & {c["id"] for c in json.loads((HERE / "cameras.json").read_text())["cameras"]})

    def test_stations_close_by_come_nearest_first(self):
        rows = [["w1", 30.0, -97.0, "Shell"], ["w2", 30.001, -97.0, ""], ["w3", 30.01, -97.0, "Exxon"]]
        self.assertEqual(finds.around({"lat": 30.0009, "lng": -97.0}, rows), [(11, "no brand", "w2"), (100, "Shell", "w1")])


if __name__ == "__main__":
    unittest.main()
