// The islands outside the 50 states that the app covers, and where each one is.
// What people there call them, and what their signs look like, is in src/engine/islands.ts.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { plain, round } from './lib.mjs';

/** Boxes that hold one of them each: south, north, west, east. */
const BOXES = [
  ['GU', 13.1, 13.8, 144.5, 145.1],
  ['MP', 13.9, 20.7, 144.7, 146.2],
  ['AS', -14.7, -10.9, -171.2, -168],
  ['TC', 21, 22.05, -72.6, -71],
  ['PW', 2.7, 8.3, 131, 134.9],
  ['VI', 17.6, 17.9, -65, -64.4],
  // Tortola comes within two miles of St. John: east of it, and north of the channel between them.
  ['VG', 18.2, 18.8, -64.66, -64.2],
  ['VG', 18.374, 18.8, -64.8, -64.66],
  ['VI', 18.2, 18.45, -65.2, -64.66],
  // Kosrae and Pingelap are in Micronesia, Ujelang and Enewetak in the Marshall Islands.
  ['FM', 0.9, 10.3, 137, 160],
  ['FM', 4, 7, 160, 163.3],
  ['MH', 8, 15, 160, 172.5],
  ['MH', 4, 8, 165, 172.5],
];

/** Which of them a spot is in, or null for somewhere else. */
export const islandAt = (lat, lng) => BOXES.find(([, south, north, west, east]) => lat >= south && lat <= north && lng >= west && lng <= east)?.[0] ?? null;

/** What people type for a whole island, and its main town, where the stations are. */
const WHOLE = [
  ['Guam', 'GU', 13.485, 144.79],
  ['Northern Mariana Islands', 'MP', 15.187, 145.73],
  ['CNMI', 'MP', 15.187, 145.73],
  ['Saipan', 'MP', 15.187, 145.73],
  ['Tinian', 'MP', 14.968, 145.623],
  ['Rota', 'MP', 14.14, 145.14],
  ['American Samoa', 'AS', -14.31, -170.72],
  ['Tutuila', 'AS', -14.31, -170.72],
  ['US Virgin Islands', 'VI', 18.342, -64.93],
  ['Virgin Islands', 'VI', 18.342, -64.93],
  ['USVI', 'VI', 18.342, -64.93],
  ['St. Thomas', 'VI', 18.342, -64.93],
  ['Saint Thomas', 'VI', 18.342, -64.93],
  ['St. Croix', 'VI', 17.727, -64.77],
  ['Saint Croix', 'VI', 17.727, -64.77],
  ['St. John', 'VI', 18.33, -64.79],
  ['Saint John', 'VI', 18.33, -64.79],
  ['British Virgin Islands', 'VG', 18.424, -64.62],
  ['BVI', 'VG', 18.424, -64.62],
  ['Tortola', 'VG', 18.424, -64.62],
  ['Virgin Gorda', 'VG', 18.45, -64.43],
  ['Anegada', 'VG', 18.725, -64.38],
  ['Turks and Caicos', 'TC', 21.78, -72.26],
  ['Grand Turk', 'TC', 21.466, -71.14],
  ['North Caicos', 'TC', 21.88, -71.95],
  ['South Caicos', 'TC', 21.495, -71.52],
  ['Palau', 'PW', 7.342, 134.48],
  ['Marshall Islands', 'MH', 7.1, 171.37],
  ['Micronesia', 'FM', 6.964, 158.21],
  ['Pohnpei', 'FM', 6.964, 158.21],
  ['Chuuk', 'FM', 7.447, 151.843],
  ['Yap', 'FM', 9.515, 138.13],
  ['Kosrae', 'FM', 5.327, 163.005],
];

/** The Census Bureau's list has the bigger ZIP codes of Guam, Saipan and the Virgin Islands. These are the rest, by their post office's town. */
export const ZIPS = [
  ...['00801', '00803', '00804', '00805'].map((zip) => [zip, 18.342, -64.93]),
  ...['00821', '00822', '00823', '00824'].map((zip) => [zip, 17.746, -64.703]),
  ['00831', 18.33, -64.79],
  ['00841', 17.713, -64.882],
  ['96799', -14.28, -170.7],
  ['96911', 13.488, 144.781],
  ['96912', 13.518, 144.839],
  ['96919', 13.467, 144.745],
  ['96921', 13.469, 144.799],
  ['96923', 13.447, 144.801],
  ['96931', 13.488, 144.781],
  ['96932', 13.475, 144.75],
  ['96939', 7.5, 134.624],
  ['96940', 7.342, 134.48],
  ['96941', 6.964, 158.21],
  ['96942', 7.447, 151.843],
  ['96943', 9.515, 138.13],
  ['96944', 5.327, 163.005],
  ['96960', 7.1, 171.37],
  ['96970', 8.78, 167.737],
];

/** The islands and their towns: first what people call the islands, then the towns that OpenStreetMap knows. */
export function islandTowns(dir) {
  const towns = WHOLE.map(([name, state, lat, lng]) => ({ name, state, lat, lng, area: 0, whole: true }));
  const seen = new Set(towns.map((t) => `${plain(t.name)}|${t.state}`));
  for (const file of existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.places.ndjson')).sort() : []) {
    for (const line of readFileSync(join(dir, file), 'utf8').split('\n')) {
      if (!line) continue;
      const { geometry, properties } = JSON.parse(line);
      const [lng, lat] = geometry.coordinates;
      const state = islandAt(lat, lng);
      const name = (properties['name:en'] || properties.name || '').replace(/\s*\(.*\)$/, '').trim();
      const key = `${plain(name)}|${state}`;
      // The Virgin Islands' "suburbs" are census areas with names like Southwest.
      if (!state || !plain(name) || seen.has(key) || (state === 'VI' && properties.place === 'suburb')) continue;
      seen.add(key);
      towns.push({ name, state, lat: round(lat, 3), lng: round(lng, 3), area: 0 });
    }
  }
  return towns;
}
