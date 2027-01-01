# How a sign is read

Everything here happens in the browser on the phone. The pictures never leave it.

## The steps

1. **Where.** The phone's location, taken as close as possible to the moment of the picture, gives the stations in sight. The brand on the sign settles it when there's more than one. If it still isn't clear, or the phone knows only roughly where it is, the app asks.
2. **Find the text.** A small model marks where there is text, first in the whole picture and then closer in, around whatever looks like a price sign. If nothing turns up, it looks at each quarter of the picture, and then in a big picture at the middle, piece by piece at almost full sharpness.
3. **Read it.** A second model reads each piece. Prices are read three times, cut slightly differently each time. A digit counts only when the readings agree.
4. **Make sense of it.** Rules in [`signs.ts`](../src/reader/signs.ts) turn the picture level, find the numbers shaped like prices, and give each one the fuel name that fits best: beside it, above it or below it. They know the raised nine in its many forms, cash and card prices, names in two lines, and brands that call their fuels something else. If a fuel is named and its price wasn't found, they look where the price should be.
   A sign with a cash and a card price for the same fuel gives both, when it says which is which. Two prices and no word about cash could also be a car wash or a members' price, so the app takes the higher one and asks for a check. One price alone is just the price.

   A Maverik's sign shows two prices in turn, under the words CREDIT and NITRO. The word says which one is in the picture, and prices under NITRO go in their own place. Pictures of both are read as one sign. Glowing words are often too blurry to read, so without one the other pictures settle it: what's a little lower for every fuel is the price with Nitro. If that doesn't settle it, the app asks.

   Gas without ethanol has a place of its own. Signs call it "ethanol free", "non-ethanol", "no ethanol", "E0", "rec 90" or "clear", sometimes with a grade in front of it. None of those ever counts as regular or premium. "Ethanol" alone is half a name, and it can mean the opposite, so that price is left out. A board that says "ethanol-free available" has no price on it.

   Some stations have a tall sign by the road and a small one at the curb. Glowing digits are redrawn many times a second, so a picture can catch a 9 that looks like a 1. When a picture shows both signs, a price that is whole on one of them beats a broken one on the other, and where both are whole and differ, the app asks. A broken price is filled in only when two of their prices go together, nothing else on them disagrees, and the picture doesn't show two brands. That keeps the sign across the street out of it, unless two of its prices happen to be the same.
5. **Check it.** Regular can't cost more than premium, and a price far from the area's average isn't trusted. Those digits are left for the person.
6. **Put the pictures together.** One tap takes three quick pictures of the sign. Each is read by itself, and [`together.ts`](../src/reader/together.ts) keeps what they agree on. The next section says how.

When no fuel names can be read, the prices are filled in from regular up, and the app says that's a guess and asks for a check.

## Several pictures of one sign

The pictures aren't stitched into one image. In a passing car each one shows the sign from another angle and distance, so they don't line up. Reading each one and comparing the prices gets around that, and shows when two pictures don't belong together.

- A digit that one picture can't make out comes from another that can.
- A fuel behind a pole in one picture comes from another, as long as the two agree on at least two other prices, or on one price and the brand.
- Where two pictures are both sure and say different things, the digit is left for the person.
- Pictures with different brands, or whose prices differ as often as they match, are never put together. The best one is shown alone, and the app asks for a check.

## Several signs on one drive

Every tap is a sign of its own, with its own pictures, location and time. [`trip.ts`](../src/reader/trip.ts) keeps them until they're shared, for three days at most. Older than that, a price isn't worth sharing.

## Pictures from earlier

A picture from the phone's gallery goes through the same steps. Its time and place come from what the camera wrote into the file ([`exif.ts`](../src/reader/exif.ts)), and its price goes out with that time, not the time it was added.

- **iPhones** hand over the place with the picture, unless the person turns that off when choosing it.
- **Android** takes the place out of every picture before a browser gets it, and leaves the time. So there the person picks the station, by town or on the map, with the stations named on the sign first. Pictures taken with the camera on this page know where they were on any phone.
- **No time in it**, as in a screenshot or a picture sent through some apps: the person says when it was. The page doesn't guess.
- **Older than three days**: it isn't read, and the page says why.


Two taps become one sign only when they're within 30 seconds and a fifth of a mile, nothing about their prices or brands disagrees, and the brand or the station is the same. Two signs never get the same station by themselves: for the second one, the app asks which station it is. A price is shared with the time of its picture, not the time of the last tap.

## How well it does

[`photos.json`](../scripts/reader/photos.json) lists 96 openly licensed photos of American gas signs with what each sign says, who took it and its license. The photos themselves stay where their makers put them.

```bash
npm install --no-save onnxruntime-node sharp
node scripts/reader/score.mjs
```

| | Signs | All prices right | Some left for the person | Nothing read | A wrong price |
| --- | --- | --- | --- | --- | --- |
| Used while building, day | 63 | 54 | 8 | 1 | 0 |
| Used while building, night | 9 | 7 | 1 | 1 | 0 |
| New at the end, day | 24 | 17 | 5 | 2 | 0 |

The last row was the honest test: photos it had never seen, mostly of whole stations from across the road. On the first try 15 were right, 4 were partly read, 3 not at all, and 2 had a wrong price. The table shows them after the fixes that followed, so a new sign will do a little worse than the table says.

### One picture against three

To see what more pictures are worth, each of the 96 photos was turned into three shaky ones of 1920 pixels: moved, tilted, darkened and blurred a little, some with a pole across the prices or a band of digits half lit. All are made from real photos, but the shaking is made up.

| | Every price right | Something left or asked | Nothing read | A wrong price without asking |
| --- | --- | --- | --- | --- |
| One picture | 139 of 288 (48%) | 68 | 78 | 3 |
| Two together | 59 of 96 (61%) | 21 | 15 | 1 |
| Three together | 68 of 96 (71%) | 21 | 6 | 1 |

With much rougher shaking, it went from 16% with one picture to 35% with three. The one that stays wrong is a sign whose digits were being changed when the photo was taken.

To check that two stations never mix, pictures of different signs were also read together as if they were one, in about 24,700 pairs whose regular prices were at least a cent apart. None gave a price from the wrong sign. When two signs have exactly the same regular price and no readable brand, it can still happen, in fewer than 1 in 200 of the pairs.

Two clips from cars driving past a station, filmed at 720 and 1080 lines, show the limit: the digits were 23 to 39 pixels tall, and only the last frames before the sign left the picture could be read, partly. A phone held up to the sign, with more pixels and less width, should do better, but that hasn't been measured.

Two other free readers got the same 72 photos and the same rules. PP-OCRv3 read 54 fully right and 5 with a wrong price. Tesseract read 2 fully right and 6 with a wrong price; it isn't made for signs.

## What it finds hard

- **Glowing digits in bright sun.** They flicker faster than the eye sees, and a quick picture catches them half lit. That's one reason a tap takes three.
- **Digits half hidden** behind a pole, a branch or glare.
- **Signs far away.** Below about 24 pixels tall, a digit is close to a guess, and the app asks more often.
- **Small or sideways fuel names**, such as UNL down the side of the price.

## The models

They are PP-OCRv6 small, from [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR), in the ONNX form that [RapidOCR](https://github.com/RapidAI/RapidOCR) ships, under the Apache License 2.0. [`shrink.py`](../scripts/reader/shrink.py) takes the reading model from 18,710 characters down to the 73 a sign can have and stores the weights of both in 8 bits. That takes them from 31 MB to under 5 MB with no loss on the photos above.

```bash
pip install onnx numpy rapidocr
python scripts/reader/shrink.py <rapidocr>/models/PP-OCRv6_det_small.onnx <rapidocr>/models/PP-OCRv6_rec_small.onnx out
gzip -9 -n -c out/find.onnx > public/reader/find.onnx.gz
gzip -9 -n -c out/read.onnx > public/reader/read.onnx.gz
cp out/letters.json src/reader/letters.json
```

[ONNX Runtime Web](https://onnxruntime.ai) runs them, another 4 MB. A browser from 2023 or later can do it.
