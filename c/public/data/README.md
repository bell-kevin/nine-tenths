# The open data in this folder

These files are made by the scripts in `scripts/data` and refreshed by `.github/workflows/data.yml`. The app's own code is AGPL-3.0; this data keeps the terms of its sources.

| Files | What | Source and terms |
| --- | --- | --- |
| `stations/*.json`, `stations.json` | Gas stations in the United States and on the islands listed in `src/engine/islands.ts`, in half-degree squares | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/) |
| `places/*.json` | Towns by first letter and ZIP codes by first digit, with their middle point | U.S. Census Bureau Gazetteer, public domain. Towns on the islands: © OpenStreetMap contributors, Open Database License |
| `averages.json` | The last 13 weeks of average prices by region, in dollars per gallon | U.S. Energy Information Administration, public domain |

A station is one list: `[id, lat, lng, name, street, town, state, flags, hours]`. `flags` adds up 1 (sells diesel), 2 (open 24 hours), 4 (sells E85), 8 (members only), 16 (on a military base), 32 (sells gas without ethanol) and 64 (a military exchange outside the gate). `street` is the address, or the nearest corner when the map has no address. A town that starts with `~` is the nearest one, not the address. Empty values at the end are left off.

Is a station missing, closed or in the wrong place? Fix it on [OpenStreetMap](https://www.openstreetmap.org/fixthemap) and it shows up here with the next monthly refresh.

Until then, `scripts/data/corrections.json` can rename a station whose sign has changed, or add one that's missing. The refresh applies that list every time, and an entry lapses by itself once OpenStreetMap catches up. The spot of a station added there comes from the state's or the Census Bureau's open address data, never from another company's map. So far that's the Utah Geospatial Resource Center's address points in the SGID, rounded, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

A station is for members when OpenStreetMap says so, or when it's a Costco, a Sam's Club or a BJ's. It's on a base when it stands inside the outline of a military base on OpenStreetMap, whatever its name is. `scripts/data/entry.json` lists the exceptions, each with its reason: warehouse clubs that have to sell gas to everyone, and stations on a base's land but outside its gate, which either sell to everyone or only to customers of a military exchange.

No gas prices are stored in this repository.
