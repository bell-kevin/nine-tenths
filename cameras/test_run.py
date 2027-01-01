import pathlib
import sys
import unittest

import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import pictures
import run


class Rounds(unittest.TestCase):
    def setUp(self):
        self.kept = pictures.get, pictures.decode, pictures.picture, run.PAUSE
        run.PAUSE = 0

    def tearDown(self):
        pictures.get, pictures.decode, pictures.picture, run.PAUSE = self.kept

    def test_one_broken_camera_stops_nothing(self):
        def get(url, **_):
            if url == "broken":
                raise OSError("404")
            return url.encode(), {"Last-Modified": "Thu, 31 Dec 2026 03:00:00 GMT"}
        pictures.get, pictures.decode = get, lambda data: data
        cameras = [{"id": i, "source": s, "picture": p} for i, s, p in ((1, "a", "one"), (2, "a", "broken"), (3, "b", "three"))]
        out = {c["id"]: (picture, changed, problem) for c, picture, _, changed, problem in run.collect(cameras, {})}
        self.assertEqual(out, {1: (b"one", 1798686000, None), 2: (None, None, "OSError: 404"), 3: (b"three", 1798686000, None)})

    def test_a_video_that_stands_still_counts_once(self):
        still = np.zeros((2, 2, 3), np.uint8)
        pictures.picture = lambda camera: still if camera == {"video": "v"} else None
        first, again = (run.newest({"id": 1, "place": "x", "video": "v"}) for _ in range(2))
        self.assertEqual(first[1:], again[1:])
        self.assertIsNone(first[2])
        self.assertEqual(run.newest({"id": 2, "packed": "p"}), (None, None, None))


if __name__ == "__main__":
    unittest.main()
