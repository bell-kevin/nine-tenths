# Nine Tenths

Open it here: <https://bell-kevin.github.io/nine-tenths/>

Find and share gas prices near you, anywhere in the United States. It runs in the browser on any phone, tablet or computer. There's nothing to install, no sign-in, no ads and no tracking, and it's free and open source. It's named for the little nine at the end of every price on a gas sign.

<p>
  <img src="docs/pictures/list.png" width="240" alt="A map with price signs on it and a list of stations from cheapest up">
  <img src="docs/pictures/typing.png" width="240" alt="Typing prices on a big number pad">
  <img src="docs/pictures/station-dark.png" width="240" alt="One station's prices in dark mode">
</p>

The prices in these pictures are made up for testing.

## How to use it

1. **Say where you are.** Use your location, or type a town or ZIP code.
2. **Pick your fuel.** The list runs from the cheapest up, and every price shows how old it is.
3. **Share what you see.** Tap a station and type the three big digits on its sign. The point and the nine tenths fill themselves in, and the next fuel comes up. If a price is already right, tap **Still right**.

The app starts with no prices and never fills the gap with guesses. Until people near you share some, it still shows the stations around you, directions to them, and the government's weekly average for your area, so you can tell a good price when you drive past one. The quickest way to get it going is to invite a few neighbors: there's a button for that behind the **i**.

## How it works without a server

A shared price is a small signed note. The phone hands it to several public [Nostr](https://github.com/nostr-protocol/nips) relays, which are free message boards run by volunteers, and other phones read it from there. The phone makes up a key for each station, so there's no account, and people reading the prices can't tie yours together. Prices disappear after a week.

What goes out is the station, the prices and the time. Your exact location stays on your phone. The relays and the map do see your internet address and the area you're looking at, the way every website does.

**About fake prices:** anyone can post, so anyone can lie. Every price shows its age and how many reports agree, and a lone price that's far from normal can't be the cheapest until a second report backs it up. That stops slips and pranks, not someone determined.

[How prices are shared](docs/sharing.md) has the details, for the curious and for anyone who wants another app to read and post the same prices.

## Where the data comes from

| What | Source | Refreshed |
| --- | --- | --- |
| Prices | People, through public relays | As they're shared |
| Weekly averages by region | U.S. Energy Information Administration, public domain | Every week |
| Stations | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, Open Database License | Every month |
| Towns and ZIP codes | U.S. Census Bureau, public domain | Every month |
| The map | [OpenFreeMap](https://openfreemap.org), from OpenStreetMap | |

No keys, accounts or paid services are involved. A workflow in this repository fetches the data and commits it to [`public/data`](public/data). The list holds about 106,000 stations, roughly three in four of those in the country. If one is missing or closed, anyone can [fix it on OpenStreetMap](https://www.openstreetmap.org/fixthemap), and it shows up here within a month or so.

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

`npm run dev` talks to the real relays. To try things without posting in public, start it with `VITE_RELAYS="ws://127.0.0.1:7801"` and a relay of your own. `npm run test:browser` does that for you: it runs two phones in real browsers against stand-in relays. It needs `npx playwright install chromium webkit` once.

Every push to `main` runs the tests and the build, then publishes the site to GitHub Pages.

### How the code is laid out

- `src/engine`: the rules, with no browser code. `post.ts` makes and checks a report, `trust.ts` decides which price to show, `averages.ts` picks the average for a spot, and `search.ts` finds towns.
- `src/net`: `relays.ts` talks to the relays, `worker.ts` does the slow arithmetic off the page, `board.ts` keeps what's been heard, and `data.ts` loads the open data.
- `src/components`: one file per part of the screen.
- `src/sw.js`: the offline copy. The build fills in its file list.
- `scripts/data`: fetches stations, their corners, towns and averages.
- `tests`: the rules' tests, run with Node's built-in test runner, and the two-phone browser test.

Built with React, TypeScript, Vite and MapLibre. The typeface is [Overpass](https://overpassfont.org), drawn after American highway signs.

## Contributing

Bug reports, ideas and pull requests are welcome. Please don't copy prices from other apps or websites into it. Run `npm run lint`, `npm test` and `npm run build` before you open a pull request.

## License

Nine Tenths is free software: you can redistribute it and change it under the terms of the [GNU Affero General Public License](LICENSE), version 3 or, if you prefer, any later version. It comes with no warranty. If you run a changed version as a website, the license asks you to offer its source code to the people who use it. The files in `public/data` keep the terms of [their sources](public/data/README.md).
