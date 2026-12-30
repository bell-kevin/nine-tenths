/** Places on the earth: distances, the squares station files cover, and geohashes. */

export interface Spot {
  lat: number;
  lng: number;
}

const RAD = Math.PI / 180;
const TILE = 0.5;
const MILES_PER_DEGREE = 69.05;

/** Straight-line distance in miles. */
export function miles(a: Spot, b: Spot): number {
  const dLat = (b.lat - a.lat) * RAD;
  const dLng = (b.lng - a.lng) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2;
  return 7917.6 * Math.asin(Math.sqrt(h));
}

export interface Box {
  south: number;
  north: number;
  west: number;
  east: number;
}

export const inBox = (s: Spot, box: Box) => s.lat >= box.south && s.lat <= box.north && s.lng >= box.west && s.lng <= box.east;
export const touch = (a: Box, b: Box) => a.south <= b.north && a.north >= b.south && a.west <= b.east && a.east >= b.west;

/** A box that reaches this many miles from a spot in every direction. */
export function around(spot: Spot, reach: number): Box {
  const dLat = reach / MILES_PER_DEGREE;
  const dLng = dLat / Math.max(0.2, Math.cos(spot.lat * RAD));
  return { south: spot.lat - dLat, north: spot.lat + dLat, west: spot.lng - dLng, east: spot.lng + dLng };
}

/** The names of the half-degree station files that a circle touches. */
export const tilesNear = (spot: Spot, reach: number): string[] => tilesIn(around(spot, reach));

/** The names of the half-degree station files that a box touches. */
export function tilesIn(box: Box): string[] {
  const names: string[] = [];
  for (let y = Math.floor(box.south / TILE); y <= Math.floor(box.north / TILE); y++) {
    for (let x = Math.floor(box.west / TILE); x <= Math.floor(box.east / TILE); x++) names.push(`${y}_${x}`);
  }
  return names;
}

/** The box that a station file covers, from its name. */
export function tileBox(name: string): Box {
  const [y, x] = name.split('_').map(Number);
  return { south: y * TILE, north: (y + 1) * TILE, west: x * TILE, east: (x + 1) * TILE };
}

const LETTERS = '0123456789bcdefghjkmnpqrstuvwxyz';

/** The standard geohash: a short code for a rectangle on the map. */
export function geohash(spot: Spot, length = 4): string {
  const lat = [-90, 90];
  const lng = [-180, 180];
  let code = '';
  let bits = 0;
  let value = 0;
  let even = true;
  while (code.length < length) {
    const range = even ? lng : lat;
    const middle = (range[0] + range[1]) / 2;
    const above = (even ? spot.lng : spot.lat) >= middle;
    range[above ? 0 : 1] = middle;
    value = value * 2 + (above ? 1 : 0);
    even = !even;
    if (++bits === 5) {
      code += LETTERS[value];
      bits = 0;
      value = 0;
    }
  }
  return code;
}

/** The rectangle that a geohash stands for. */
export function cellBox(code: string): Box {
  const box: Box = { south: -90, north: 90, west: -180, east: 180 };
  let even = true;
  for (const letter of code) {
    const value = LETTERS.indexOf(letter);
    for (let bit = 16; bit >= 1; bit /= 2) {
      const above = (value & bit) > 0;
      if (even) box[above ? 'west' : 'east'] = (box.west + box.east) / 2;
      else box[above ? 'south' : 'north'] = (box.south + box.north) / 2;
      even = !even;
    }
  }
  return box;
}

// A four-letter geohash is this many degrees tall and wide.
const CELL_LAT = 180 / 2 ** 10;
const CELL_LNG = 360 / 2 ** 10;

/** Every four-letter geohash that a circle touches, in a steady order. */
export function cellsNear(spot: Spot, reach: number): string[] {
  const box = around(spot, reach);
  const cells = new Set<string>();
  for (let lat = box.south; ; lat = Math.min(box.north, lat + CELL_LAT)) {
    for (let lng = box.west; ; lng = Math.min(box.east, lng + CELL_LNG)) {
      cells.add(geohash({ lat, lng }));
      if (lng >= box.east) break;
    }
    if (lat >= box.north) break;
  }
  return [...cells].sort();
}

/** Everything in reach, closest first. Where that's hardly anything, the closest few from farther out join in. */
export function nearest<T extends Spot>(all: T[], spot: Spot, reach: number, few: number): T[] {
  return all
    .map((s) => ({ s, d: miles(spot, s) }))
    .sort((a, b) => a.d - b.d)
    .filter(({ d }, i) => d <= reach || i < few)
    .map(({ s }) => s);
}

/** "0.4 mi", "12 mi": short, and no more exact than it's worth. */
export function milesText(d: number): string {
  if (d < 0.1) return 'right here';
  return d < 9.95 ? `${d.toFixed(1)} mi` : `${Math.round(d).toLocaleString('en-US')} mi`;
}
