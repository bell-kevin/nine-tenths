# Nine Tenths

Open it here: <https://bell-kevin.github.io/nine-tenths/>

Find and share gas prices near you, anywhere in the United States. It also covers nine groups of islands where people speak English and pay in US dollars: Guam, the Northern Marianas, American Samoa, the US and British Virgin Islands, Turks and Caicos, Palau, Micronesia and the Marshall Islands. It runs in the browser on any phone, tablet or computer. There's nothing to install, no sign-in, no ads and no tracking, and it's free and open source. It's named for the little nine at the end of every price on a gas sign.

<p>
  <img src="docs/pictures/list.png" width="240" alt="A map with price signs on it and a list of stations from cheapest up">
  <img src="docs/pictures/photo.png" width="240" alt="A picture of a gas sign with the four prices read from it, ready to share">
  <img src="docs/pictures/drive.png" width="240" alt="Three signs from one drive, each with its picture, station and prices, and one button to share them all">
  <img src="docs/pictures/station-dark.png" width="240" alt="One station's prices in dark mode">
</p>

The prices in these pictures are made up for testing.

## How to use it

1. **Say where you are.** Use your location, or type a town or ZIP code. A soft blue circle in place of the dot means the phone only shares a rough location; the page says how to change that.
2. **Pick your fuel.** The list runs from the cheapest up, and every price shows how old it is. **Full map** gives the map the whole screen, and pulling the list down does the same. Held sideways, the phone shows the map across the screen and the buttons in a column beside it. Stations that don't sell to everyone say so in the list: warehouse clubs need a membership, and the ones on a military base are only for people who can access the base. Zoom out as far as the whole country to see every price there is. A price with **+5** on it has five more under it, and a tap goes closer.
3. **Share what you see.** Tap the camera button at the top and tap once for each sign you pass. The site works out each station from where you were, reads the prices, and shows them next to the picture. Check them, and one tap shares them all, right away or once you're home: signs wait on the phone for three days. **Upload pictures** does the same with pictures you already took, and a station's own page has **Upload the sign**. A price always goes out with the time of its own picture. It's for a passenger, or once you're parked. You can also tap a station and type the three big digits yourself. If cash costs less there, the **Cash** key adds that price too; stations are sorted by what you pay with a card. At a Maverik the key says **Nitro**, for the lower price on its sign that only Maverik's own card gets. Gas without ethanol has a place of its own, apart from the grades: **Add an ethanol-free price** on the station's page. If a price is already right, tap **Still right**.
4. **Fix the map.** A station missing? Tap **Add it** under the list, put the pin on it and say what its sign says. Another name on the sign? **Wrong name?** is on every station's page. You see your fix right away, and everyone else does once a second person agrees.

The camera is for a passenger, or for once you're parked. Please don't use it while driving.

A few prices come from elsewhere and say so: read by a computer from [public road cameras](cameras/README.md) that have a gas sign in view, or posted online by whoever runs the stations. Everywhere else the app starts with no prices, and it never fills the gap with guesses. Until people near you share some, it still shows the stations around you, directions to them, and the government's weekly average for your area, so you can tell a good price when you drive past one. (There's no such average for the islands.) When a new average is late, the old one says what day it's from, and it goes away after three weeks. The quickest way to get it going is to invite a few neighbors: there's a button for that behind the **i**.

## How it works without a server

A shared price is a small signed note. The phone hands it to several public [Nostr](https://github.com/nostr-protocol/nips) relays, which are free message boards run by volunteers, and other phones read it from there. The phone makes up a key for each station, so there's no account, and people reading the prices can't tie yours together. Prices disappear after a week.

What goes out is the station, the prices and the time. Your exact location stays on your phone. The relays and the map do see your internet address and the area you're looking at, the way every website does.

**About fake prices:** anyone can post, so anyone can lie. Every price shows its age and how many reports agree, and a lone price that's far from normal can't be the cheapest until a second report backs it up. That stops slips and pranks, not someone determined.

[How prices are shared](docs/sharing.md) has the details, for the curious and for anyone who wants another app to read and post the same prices.

## Reading a sign from a picture

The pictures are read on the phone, in the browser, and never leave it. Two small open text models find and read the letters, and plain rules match each price to its fuel. They load the first time you use the camera, about 8 MB, and stay on the phone after that, so it works without a signal too.

It was tried on 96 openly licensed photos of real American gas signs, from close up to across the road:

| | Signs | All prices right | Some left for you | Nothing read | A wrong price |
| --- | --- | --- | --- | --- | --- |
| Day | 87 | 71 | 13 | 3 | 0 |
| Night | 9 | 7 | 1 | 1 | 0 |

One tap takes three quick pictures. Each is read by itself, and what they agree on counts, so a blurry or half-hidden one is filled in by the others. On shaky versions of those same photos, one picture got 48% of the signs fully right and three got 71%. Pictures that seem to show two different signs are never put together.

Most of those photos also helped to build it, so expect a little less from a sign it has never seen: the last 24 were new to it, and on the first try it got 15 right and 2 wrong, before those mistakes were fixed. That's why you always see the prices beside the picture before you share them. A digit it isn't sure of shows as a question mark for you to fill in.

[How the reading works](docs/reading-signs.md) has the details and what it finds hard.

## Where the data comes from

| What | Source | Refreshed |
| --- | --- | --- |
| Prices | People, through public relays | As they're shared |
| A few more prices | [Road cameras and station operators](cameras/README.md) | Twice an hour |
| Weekly averages by region | U.S. Energy Information Administration, public domain | Every week |
| Stations | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, Open Database License | Every month |
| Towns and ZIP codes | U.S. Census Bureau, public domain. Towns on the islands: OpenStreetMap | Every month |
| Text models | [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) PP-OCRv6 small, Apache License 2.0 | |
| The map | [OpenFreeMap](https://openfreemap.org), from OpenStreetMap | |

No keys, accounts or paid services are involved. A workflow in this repository fetches the data and commits it to [`public/data`](public/data). The list holds about 106,000 stations, roughly three in four of those in the country. Anyone can add a missing one or fix a name right in the app. One that's closed or in the wrong place can be [fixed on OpenStreetMap](https://www.openstreetmap.org/fixthemap), and that shows up here within a month or so.

## Offline

After the first visit the phone keeps a copy of the app and the stations you've looked at, so it opens with a weak signal or none. A price you share without a signal goes out by itself once there is one.

## Running it yourself

You need Node.js 22.18 or newer.

```bash
npm ci          # install exactly what package-lock.json lists
npm run dev     # start a local server with live reload
npm test        # run the rules tests
npm run build   # type check, then build the site into dist/
```

`npm run dev` talks to the real relays. To try things without posting in public, start it with `VITE_RELAYS="ws://127.0.0.1:7801"` and a relay of your own. `npm run test:browser` does that for you: it runs two phones in real browsers against stand-in relays. `npm run test:layout` looks at every screen on small and large phones with small and large text, the way Android enlarges it. They need `npx playwright install chromium webkit` once.

Every push to `main` runs the tests and the build, then publishes the site to GitHub Pages.

### How the code is laid out

- `src/engine`: the rules, with no browser code. `post.ts` makes and checks a report, `trust.ts` decides which price to show, `changes.ts` when a station someone added or renamed counts, `where.ts` works out which station a picture is of, `averages.ts` picks the average for a spot, `piles.ts` which prices show on a crowded map, `islands.ts` what's different outside the 50 states, and `search.ts` finds towns.
- `src/net`: `relays.ts` talks to the relays, `worker.ts` does the slow arithmetic off the page, `board.ts` keeps what's been heard, `data.ts` loads the open data, `files.ts` shows the phone's saved copy first and the newest one right after, and `open.ts` the road cameras' prices.
- `src/reader`: reads a sign from a picture. `ocr.ts` finds and reads text, `signs.ts` works out what it means, `together.ts` compares several pictures of one sign, `trip.ts` keeps the signs of one drive, and `worker.ts` runs it all off the page.
- `src/components`: one file per part of the screen.
- `src/sw.js`: the offline copy. The build fills in its file list.
- `scripts/data`: fetches stations, their corners, towns and averages.
- `scripts/reader`: shrinks the text models, and scores the reader on real photos.
- `tests`: the rules' tests, run with Node's built-in test runner, and the two browser tests.

Built with React, TypeScript, Vite, MapLibre and ONNX Runtime Web. The typeface is [Overpass](https://overpassfont.org), drawn after American highway signs.

## Contributing

Bug reports, ideas and pull requests are welcome. Please don't copy prices from other apps or websites into it. Run `npm run lint`, `npm test` and `npm run build` before you open a pull request.

## License

Nine Tenths is free software: you can redistribute it and change it under the terms of the [GNU Affero General Public License](LICENSE), version 3 or, if you prefer, any later version. It comes with no warranty. If you run a changed version as a website, the license asks you to offer its source code to the people who use it. The files in `public/data` keep the terms of [their sources](public/data/README.md).
