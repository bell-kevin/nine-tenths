# Prices from road cameras

Some public road cameras happen to have a gas station's price sign in view. Twice an hour, a [workflow](../.github/workflows/cameras.yml) looks at the ones listed in [`cameras.json`](cameras.json), reads the signs and publishes the prices. It runs on GitHub's free machines, with no keys or accounts.

## The file

<https://raw.githubusercontent.com/bell-kevin/nine-tenths/camera-data/prices.json>

```json
{
  "v": 1,
  "made": 1800000000,
  "sources": { "utah-dot": { "kind": "camera", "name": "Utah Department of Transportation", "link": "https://udottraffic.utah.gov/cctv" } },
  "stations": {
    "w281365799": {
      "source": "utah-dot",
      "place": "9000 S at 4000 W, West Jordan",
      "prices": { "regular": { "tenths": 2699, "at": 1799999700, "until": 1800086100, "looks": 5 } }
    }
  }
}
```

Stations go by their OpenStreetMap ids, as in [`public/data/stations`](../public/data). `tenths` is tenths of a cent, so 2699 is $2.699. `at` is when the last picture showing that price was taken, `until` is when to stop showing it, and `looks` is how many separate pictures agreed. Times are seconds since 1970.

## When a price counts

- At least two separate pictures give the same three digits, and no other price comes close.
- The picture's own clock says it's recent, where the camera prints one.
- It's between 0.75 and 1.4 times the government's weekly average for the area.
- A jump of more than 50 cents needs a third picture.
- Midgrade and premium can't be cheaper than regular.

A price runs out a day after the last picture that showed it. If a camera turns away, breaks or can't see for fog, its prices run out by themselves.

It can still be wrong. A sign can be read wrong the same way twice, and nobody checks the prices before they appear.

## What it leaves alone

Pictures are read in memory and thrown away. Nothing about cars or people is looked for, kept or published. Each camera's picture is fetched once a round, a few seconds apart, and owners whose published rules forbid it are left out.

## Adding a camera

A camera needs its picture's address, its owner under `sources`, the station's id, and four corners for each price: top left, top right, bottom right, bottom left, in the picture's own pixels, close around the three big digits. Add `"hold": "why"` to a sign to read it without publishing.

```bash
pip install -r cameras/requirements.txt
pip install --no-deps rapidocr-onnxruntime==1.2.3
python -m unittest discover -s cameras
python cameras/run.py /tmp/camera-data
```

The text model is PP-OCRv3 (Apache-2.0), as the `rapidocr-onnxruntime` package ships it.
