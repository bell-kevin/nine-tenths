import pathlib
import sys
import tempfile
import unittest

import cv2
import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import run
import scan
import views


def scene(seed, high=540, wide=960):
    """A made-up street: soft light and hard edges."""
    r = np.random.default_rng(seed)
    picture = (cv2.resize(r.random((30, 50, 3), np.float32), (wide, high)) * 90 + 60).astype(np.uint8)
    for _ in range(150):
        a = r.integers(0, [wide - 60, high - 40])
        b = a + r.integers(6, 100, 2)
        cv2.rectangle(picture, tuple(map(int, a)), tuple(map(int, b)), tuple(int(v) for v in r.integers(0, 255, 3)), -1)
    return picture


def turned(picture, right, down, zoom=1.0):
    turn = cv2.getRotationMatrix2D((picture.shape[1] / 2, picture.shape[0] / 2), 0, zoom)
    turn[:, 2] += right, down
    return cv2.warpAffine(picture, turn, picture.shape[1::-1]), turn


def compare(old, new):
    small = views.gray(new)
    return views.compare(views.view(views.gray(old)), small, views.view(small))


class Views(unittest.TestCase):
    def test_light_noise_and_traffic_are_no_turn(self):
        street = scene(1)
        dusk = np.clip(street * 0.4 + np.random.default_rng(3).random(street.shape) * 20, 0, 255).astype(np.uint8)
        for i in range(8):  # trucks
            cv2.rectangle(dusk, (90 * i + 40, 300), (90 * i + 110, 380), (30 * i, 90, 200), -1)
        self.assertEqual(compare(street, dusk)[0], "same")

    def test_a_little_turn_says_where_things_went(self):
        picture, turn = turned(scene(1), 60, -30, 1.05)
        how, over = compare(scene(1), picture)
        self.assertEqual(how, "turned a little")
        scale = 960 / views.WIDE
        self.assertTrue(np.allclose(over[:, :2], turn[:, :2], atol=0.01) and np.allclose(over[:, 2] * scale, turn[:, 2], atol=2))

    def test_another_direction(self):
        self.assertEqual(compare(scene(1), scene(2)), ("turned away", None))

    def test_fog_says_nothing(self):
        fog = np.clip(cv2.GaussianBlur(scene(2), (0, 0), 25) // 8 + 180, 0, 255).astype(np.uint8)
        self.assertEqual(compare(scene(1), fog)[0], "can't tell")

    def test_what_an_owner_prints_into_its_pictures_is_no_view(self):
        logo = scene(99, 120, 420)
        pictures = [scene(i) for i in range(10, 18)]
        for picture in pictures:
            picture[400:520, 500:920] = logo
        kept = [views.view(views.gray(p)) for p in pictures]
        printed = views.stamps(kept)
        self.assertGreater(len(printed[0]), 5)
        for view in kept:
            left = views.without(view, printed)
            self.assertLess(len(left[0]), len(view[0]))
            self.assertLess(((left[0][:, 0] > 345) & (left[0][:, 0] < 600) & (left[0][:, 1] > 275) & (left[0][:, 1] < 338)).sum(), 4)

    def test_in_and_out_of_a_file(self):
        view = views.view(views.gray(scene(1)))
        with tempfile.TemporaryDirectory() as folder:
            views.save(folder + "/v.npz", {"a": [(5, view), (6, view)], "b": [(7, view)]})
            back = views.load(folder + "/v.npz")
        self.assertEqual([(n, [at for at, _ in some]) for n, some in back.items()], [("a", [5, 6]), ("b", [7])])
        for one in (back["b"][0][1], views.unpacked(views.packed(view))):
            self.assertTrue(np.array_equal(one[0], view[0]) and np.array_equal(one[1], view[1]))
        self.assertEqual(views.load("/nowhere/v.npz"), {})


class Scan(unittest.TestCase):
    def test_looks_again_where_a_camera_has_moved(self):
        streets, tour, day = {i: scene(i) for i in range(9)}, iter(range(10**6)), 0

        def show(camera):
            return {"still": lambda: streets[1], "tour": lambda: streets[2 + next(tour) % 4], "moves": lambda: streets[6 + min(day, 1)],
                    "little": lambda: turned(streets[8], 60 * min(day, 1), 0)[0]}[camera["still"]]()
        kept = scan.picture, scan.several, scan.PAUSE, scan.LATER, scan.look
        scan.picture, scan.several, scan.PAUSE, scan.LATER, scan.look = show, lambda c: [show(c)], 0, 0, lambda finder, picture, near: ([], [])
        try:
            before, went = {}, []
            for day in range(3):
                out, before = scan.scan({k: {"owner": "a", "still": k} for k in ("still", "tour", "moves", "little")}, lambda: None, before)
                went.append({k: (row["view"], row["looks"]) for k, row in out.items()})
        finally:
            scan.picture, scan.several, scan.PAUSE, scan.LATER, scan.look = kept
        self.assertEqual(set(went[0].values()), {("new", 1)})
        self.assertEqual({k: v[0] for k, v in went[1].items()}, {"still": "same", "tour": "turned away", "moves": "turned away", "little": "turned a little"})
        self.assertEqual([went[1][k][1] for k in ("still", "moves", "little")], [1, 3, 3])
        self.assertGreater(went[1]["tour"][1], 4)
        self.assertEqual({k: v[0] for k, v in went[2].items()}, dict.fromkeys(went[2], "same"))
        self.assertEqual([went[2][k][1] for k in ("still", "moves", "little")], [1, 1, 1])
        self.assertGreater(went[2]["tour"][1], 4)  # it turns all day, so every direction gets its look
        self.assertEqual({k: len(some) for k, some in before.items()}, {"still": 1, "tour": 4, "moves": 2, "little": 1})


class Signs(unittest.TestCase):
    """A camera on the list that turns: the reading follows the sign, or doesn't count."""

    class Reader:
        def __init__(self, says):
            self.says, self.asked = says, []

        def find(self, picture, signs, likely, last, known):
            return (0, 0)

        def read(self, picture, corners):
            self.asked.append(np.float64(corners).mean(axis=0).round().tolist())
            return {"digits": self.says, "share": 0.8, "others": {}, "clear": 0.99}

    camera = {"signs": [{"fuel": "regular", "corners": [[400, 200], [440, 200], [440, 220], [400, 220]]}]}
    source = {"size": [960, 540]}

    def look(self, memory, picture, says, at):
        reader = self.Reader(says)
        said = run.look_at(self.camera, self.source, reader, memory, at, {"regular": 2975}, picture, at, None)
        return said, reader.asked

    def test_follows_a_little_turn_and_leaves_out_the_rest(self):
        memory, now = {}, 1_798_530_000
        self.look(memory, scene(1), "289", now)
        memory["prices"] = {"regular": {"tenths": 2899, "at": now}}
        _, *rest = memory.pop("seen")
        run.confirmed(memory, *rest, now)
        self.assertEqual(len(memory["views"]), 1)
        _, asked = self.look(memory, turned(scene(1), 90, 45)[0], "299", now + 1500)
        self.assertLess(np.abs(np.subtract(asked[0], (510, 255))).max(), 3)
        self.assertEqual([k["digits"] for k in memory["looks"]["regular"]], ["289", "299"])
        said, _ = self.look(memory, scene(2), "319", now + 3000)
        self.assertIn("left out regular 319", said)
        self.assertEqual(memory["seen"][0], {})
        self.look(memory, scene(2), "289", now + 4500)  # the price it had before: that's the sign after all
        self.assertEqual([k["digits"] for k in memory["looks"]["regular"]], ["289", "299", "289"])
        said, asked = self.look(memory, turned(scene(1), 600, 0)[0], "299", now + 6000)
        self.assertNotIn("same", said)

    def test_waits_until_a_camera_that_swings_around_faces_its_sign(self):
        ways, turn, kept = [scene(i) for i in (1, 2, 3)], iter(range(99)), (run.pictures.frame, run.SWING, run.TRIES, run.time.sleep)
        cameras = [{"id": i, "video": "v", **self.camera} for i in ("knows", "new", "lost")]
        seen = views.view(views.gray(scene(2)))
        view = lambda of: [{"at": 1_798_530_000_000, "turn": np.eye(2, 3).tolist(), "view": views.packed(of)}]
        memory = {"knows": {"views": view(seen)}, "new": {}, "lost": {"views": view(views.view(views.gray(scene(8))))}}
        try:
            run.pictures.frame, run.SWING, run.TRIES, run.time.sleep = lambda url, timeout: ways[next(turn) % 3], 0, 5, lambda seconds: None
            out = {camera["id"]: some for camera, some in run.swinging(cameras, memory)}
        finally:
            run.pictures.frame, run.SWING, run.TRIES, run.time.sleep = kept
        self.assertTrue(len(out["knows"]) == 1 and out["knows"][0] is ways[1])
        self.assertEqual((len(out["new"]), len(out["lost"])), (5, 5))

        class Reader(self.Reader):
            def read(self, picture, corners):
                return {"digits": "299", "share": 0.7 if picture is ways[2] else 0.1, "others": {}, "clear": 0.99}

            def clearest(self, picture, signs, likely):
                return {(0, 0): 0.9 if picture is ways[2] else 0, (2, 0): 0.1}
        self.assertIs(run.facing(self.camera, out["new"], Reader(""), {"regular": 2975}), ways[2])
        self.assertIsNone(run.facing(self.camera, out["new"][:2], Reader(""), {"regular": 2975}))
        self.assertIs(run.facing(self.camera, out["knows"], Reader(""), {"regular": 2975}), ways[1])

    def test_a_slow_or_broken_owner_does_not_hold_up_the_others(self):
        cameras = [{"id": "fine", "source": "a"}, {"id": "slow", "source": "b"}, {"id": "odd", "source": "c", "swings": True}]
        kept = (run.newest, run.ROUND, run.PAUSE, run.swinging)

        def swinging(cameras, memory):
            if cameras:
                raise KeyError("video")
            return []
        try:
            run.newest = lambda camera: run.time.sleep(5 if camera["id"] == "slow" else 0) or ("picture", "mark", None)
            run.ROUND, run.PAUSE, run.swinging = 0.5, 0, swinging
            out = {camera["id"]: (picture, problem) for camera, picture, _, _, problem in run.collect(cameras, {})}
        finally:
            run.newest, run.ROUND, run.PAUSE, run.swinging = kept
        self.assertEqual(out, {"fine": ("picture", None), "slow": (None, "no picture in time"), "odd": (None, "KeyError: 'video'")})


if __name__ == "__main__":
    unittest.main()
