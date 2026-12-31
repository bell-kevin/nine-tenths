// Small helpers shared by the data scripts.
import { mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const TILE = 0.5;

/** The name of the half-degree square a spot is in, such as 82_-224. */
export function tileOf(lat, lng) {
  return `${Math.floor(lat / TILE)}_${Math.floor(lng / TILE)}`;
}

/** Straight-line distance in kilometres. */
export function km(aLat, aLng, bLat, bLng) {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLng = (bLng - aLng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export const round = (n, places) => Number(n.toFixed(places));

/** Plain letters and digits only, lower case: "St. Mary's" becomes "st marys". */
export function plain(text) {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f'’‘ʻ.]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Writes one file per key, one row per line, and drops files whose key is gone. */
export function writeRows(dir, rowsByKey) {
  mkdirSync(dir, { recursive: true });
  for (const [key, rows] of rowsByKey) {
    writeFileSync(join(dir, `${key}.json`), `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`);
  }
  for (const file of readdirSync(dir)) {
    if (file.endsWith('.json') && !rowsByKey.has(file.slice(0, -5))) unlinkSync(join(dir, file));
  }
}

/** Looks up the nearest item quickly by first sorting items into one-degree squares. */
export function nearestFinder(items) {
  const squares = new Map();
  for (const item of items) {
    const key = `${Math.floor(item.lat)}_${Math.floor(item.lng)}`;
    if (!squares.has(key)) squares.set(key, []);
    squares.get(key).push(item);
  }
  return (lat, lng, maxKm) => {
    let best = null;
    let bestKm = maxKm;
    for (let y = -1; y <= 1; y++) {
      for (let x = -1; x <= 1; x++) {
        for (const item of squares.get(`${Math.floor(lat) + y}_${Math.floor(lng) + x}`) ?? []) {
          const d = km(lat, lng, item.lat, item.lng);
          if (d < bestKm) {
            best = item;
            bestKm = d;
          }
        }
      }
    }
    return best;
  };
}
