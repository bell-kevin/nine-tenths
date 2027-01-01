# Prices from road cameras

Some public road cameras happen to have a gas station's price sign in view. Twice an hour, a [workflow](../.github/workflows/cameras.yml) looks at the ones listed in [`cameras.json`](cameras.json), reads the signs and publishes the prices. It runs on GitHub's free machines, with no keys or accounts.

The same workflow also reads prices that a road's owner posts itself. So far that's the [New Jersey Turnpike Authority](https://www.njta.gov/travel-resources/fuel-prices/), which sets one price per fuel for every Sunoco on the Turnpike and the Garden State Parkway.

## The file

<https://raw.githubusercontent.com/bell-kevin/nine-tenths/camera-data/prices.json>

```json
{
  "v": 1,
  "made": 1800000000,
  "sources": { "utah-dot": { "kind": "camera", "name": "Utah Department of Transportation", "link": "https://udottraffic.utah.gov/cctv" } },
  "stations": {
    "w754787131": {
      "source": "utah-dot",
      "place": "9000 S at 4000 W, West Jordan",
      "prices": { "regular": { "tenths": 2699, "at": 1799999700, "until": 1800604500, "looks": 5 } }
    }
  }
}
```

Stations go by their OpenStreetMap ids, as in [`public/data/stations`](../public/data). `tenths` is tenths of a cent, so 2699 is $2.699. `at` is when the last picture showing that price was taken, `until` is when to stop showing it, and `looks` is how many separate pictures agreed. Times are seconds since 1970.

A source's `kind` is `camera`, or `published` for prices its owner posts. A published price has no `looks`. Its `at` is when the owner's page was last read, and `since` is the day the owner says the price took effect.

## When a camera's price counts

- A camera's first price takes three readable pictures within a day. At least two of them give the same three digits, and no other possible price comes close. After that, two such pictures are enough to say it's still the same. Pictures in between that can't be read don't matter. When they're all blurry, it takes four in a row that say the same.
- The picture's own clock or date says it's recent, where the camera prints one.
- It's between 0.75 and 1.4 times the government's weekly average for the area.
- A new price needs three pictures in a row, with hardly a trace of the old one. On a small sign, 2.69 can pass for 2.59 more than once. When it's read only half as surely as the old one was, it has to stay that way for 16 hours, because in the dark a sign's lights bleed into each other. The same goes for a step of 45 cents or more: when a wire hides the top of a 9, it's a 4.
- Midgrade and premium can't be cheaper than regular.
- Some signs show two prices in turn, a lower one for a club card or cash. Such a sign has `"turns": 15`, the cents between them. The higher price counts, once both were seen that far apart. At a Maverik, the lower one goes along as the price with Nitro, its own card.
- The camera still points where it did when the sign was measured. [`views.py`](views.py) knows that from up to 80 small spots in the picture, such as the corner of a roof or a painted line, which are remembered as numbers from pictures where the price was read. When all of them have shifted together, the camera turned a little, and the reader follows the sign. When none of them are there, a reading only counts if it says the same price as before.
- Some cameras swing through several directions all day. Such a camera has `"swings": true`. A round looks at it every few seconds for up to two and a half minutes, until it faces the sign.

Wind and heat turn a camera by a few pixels, which is half a digit on a small sign. So the reader first looks for the signs within 8 pixels of where they were measured. One digit too far right, 3.35 and its small nine tenths can pass for 3.58, so it checks the spot to the left too. Some signs show regular in red and diesel in green in turn, in the same place; those are told apart by color, or by the price when the color isn't clear.

Once it counts, a price works like one that a person snapped and shared. It stays on the map with the time of the last picture that showed it, and the app marks it as older after a day and as unsure after three. A newer price takes its place, from the camera or from a person. If a camera turns away, breaks or can't see for fog, the price it already read stays. After a week it runs out, as a shared price does.

A published price is read again every three hours. It counts when the page still has exactly one row for that fuel, the price is within the same distance of the average, and it took effect in the last 30 days.

It can still be wrong. A sign can be read wrong the same way twice, and nobody checks the prices before they appear. On most signs the words are too small to read, so which fuel a price is for goes by the sign's colors and layout, and by whether the price fits that fuel. That's decided once, when a camera is added.

## How often it runs

The workflow asks GitHub for a round at 23 and 53 past every hour, but GitHub often starts scheduled runs hours late. To keep a steady pace, add an environment named `camera-pause` in the repository's settings, with a wait timer of 25 minutes. Each round then starts the next one when the timer ends. Waiting uses no machine.

## Looking for new signs

Once a day, in daylight, a [second workflow](../.github/workflows/camera-scan.yml) looks at thousands of public road cameras across the country for price signs that aren't in `cameras.json` yet.

1. [`catalog.py`](catalog.py) asks each owner in [`owners.json`](owners.json) for its open list of cameras, and measures how far each one is from the closest gas station on the map.
2. [`scan.py`](scan.py) takes one picture from every camera within a kilometer of a station, and from a seventh of the others, so each of those gets its turn once a week. It takes one at a time from each owner, at least a second apart, and leaves an owner alone for the day after 40 failures in a row. Where an owner only has live video, it takes the newest few seconds and keeps one frame.
   It also compares each picture with where that camera pointed before ([`views.py`](views.py)). When a camera has moved, it takes a few more pictures, a little later, and looks for signs in each direction the camera shows now. Some turn through several directions all day long, and those get a look in each, every day.
3. [`finder.py`](finder.py) looks for three digits that stand like a price. A small network of our own, [`spotter.onnx`](spotter.onnx), marks the spots. It learned that from made-up signs, drawn by [`training/signs.py`](training/signs.py) on top of road scenes that were never saved. Then the same reader as above reads each spot, and a text detector looks for a brand or a fuel close by.
4. [`tally.py`](tally.py) leaves out clocks, road numbers and prices that gas can't cost, and adds the rest to what it saw in the last three weeks, on the [`camera-finds`](https://github.com/bell-kevin/nine-tenths/blob/camera-finds/signs.json) branch. A number in the same spot on several days is probably a sign.

None of that goes on the map by itself. `python cameras/finds.py` lists the finds near a station, with each picture's address and the corners. Each is looked at first, to read the brand and the fuel off the sign. Then the camera is added as described below. What turns out to be a street's name or a road sign goes in [`looked.json`](looked.json), so it isn't listed twice.

An owner is on the list when its cameras are open to anyone without a key or an account, and neither its published terms nor its `robots.txt` rules this out. `owners.json` names the page that was read for each. Are you an owner who would rather not be on it? Open an issue, and your cameras come off.

## What it leaves alone

Pictures are read in memory and thrown away. What's remembered of where a camera points is 16 bytes for each of a few dozen spots, too little to make a picture from. Nothing about cars or people is looked for, kept or published. Each camera's picture is fetched once a round (or up to 30 times, where a camera swings around), with a pause in between, and owners whose published rules forbid it are left out.

Published prices come only from an owner whose own pages set no limit on reading or sharing them. Many chains and some toll roads post prices but forbid copying them, so they aren't here.

## Adding a camera

A camera needs its picture's address (`"picture"`, or `"video"` or `"packed"` as in `catalog.py`), its owner under `sources`, the station's id, the brand on the sign, and four corners for each price: top left, top right, bottom right, bottom left, in the picture's own pixels, close around the three big digits. The nearest station on the map isn't always the one on the sign, so read the brand off the picture. `check_list.py` compares it with the map; where the map has an old name or none, `"mapped"` gives that name. A camera that swings around gets `"swings": true`, and one entry for each station, with signs that it shows in one direction. Look at several pictures, hours apart, before you trust a sign. Digits need to be about 5 pixels wide each: on a smaller sign, 2.89 and 2.69 look the same. Add `"hold": "why"` to a sign to read it without publishing, or to take back a price that was read wrong.

```bash
pip install -r cameras/requirements.txt
pip install --no-deps rapidocr-onnxruntime==1.2.3
python -m unittest discover -s cameras
python cameras/check_list.py
python cameras/run.py /tmp/camera-data
```

The text models are PP-OCRv3 (Apache-2.0), as the `rapidocr-onnxruntime` package ships them. The spotter is this project's own, under the project's license. To teach it again: `python cameras/training/train.py <catalog.json or a folder of road pictures> cameras/spotter.onnx <minutes>`.
