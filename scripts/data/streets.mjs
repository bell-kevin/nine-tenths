// Names the corner a station is on when the map has no address for it.
//
//   osmium export ... roads | node scripts/data/streets.mjs <UT.jsonl> <UT.streets.json>
//
// Two thirds of the stations have no address, and "7-Eleven, near Denver" eight
// times over helps nobody. Reads every named road from standard input, one line
// each, and keeps the nearest ones: "Colfax Ave & Quebec St".
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { km } from './lib.mjs';
import { toStation } from './stations.mjs';

const CELL = 0.002;
const REACH_M = 110;
/** A small road has to be this much closer than a big one to be named first. */
const HANDICAP_M = { trunk: 0, primary: 0, secondary: 0, tertiary: 8, unclassified: 20, residential: 25, living_street: 30 };

const ENDINGS = { Street: 'St', Avenue: 'Ave', Boulevard: 'Blvd', Road: 'Rd', Drive: 'Dr', Lane: 'Ln', Highway: 'Hwy', Parkway: 'Pkwy', Court: 'Ct', Place: 'Pl', Circle: 'Cir', Turnpike: 'Tpke', Expressway: 'Expy', Freeway: 'Fwy' };
const DIRECTIONS = { North: 'N', South: 'S', East: 'E', West: 'W', Northeast: 'NE', Northwest: 'NW', Southeast: 'SE', Southwest: 'SW' };

/** "South State Street" becomes "S State St", the way signs and mail write it. */
export function shorten(street) {
  const words = street.split(' ');
  // A leading number is the house's, unless it's the street itself: "700 South", "9th Street".
  const first = /^\d[\d-]*[A-Z]?$/.test(words[0]) && words.length > 1 && !(words.length === 2 && DIRECTIONS[words[1]]) ? 1 : 0;
  const last = words.length - 1;
  if (last - first >= 2 && DIRECTIONS[words[first]]) words[first] = DIRECTIONS[words[first]];
  if (last > first) {
    if (ENDINGS[words[last]]) words[last] = ENDINGS[words[last]];
    // "700 South", and "Main Street Northwest"
    else if (DIRECTIONS[words[last]] && (/^\d/.test(words[last - 1]) || last - first >= 2)) {
      words[last] = DIRECTIONS[words[last]];
      if (last - 1 > first && ENDINGS[words[last - 1]]) words[last - 1] = ENDINGS[words[last - 1]];
    }
  }
  return words.join(' ');
}

/** The same road under its two halves' names: "East Colfax Ave" and "West Colfax Ave". */
const bare = (name) => shorten(name).replace(/^(N|S|E|W|NE|NW|SE|SW) /, '').replace(/ (N|S|E|W|NE|NW|SE|SW)$/, '').toLowerCase();

/** Picks the road out front and the one it meets, from every road nearby. */
export function corner(roads) {
  const score = (r) => r.away + (HANDICAP_M[r.kind] ?? 30);
  const sorted = [...roads].sort((a, b) => score(a) - score(b) || (a.name < b.name ? -1 : 1));
  if (sorted.length === 0) return '';
  const second = sorted.find((r) => bare(r.name) !== bare(sorted[0].name));
  return [sorted[0], second].filter(Boolean).map((r) => shorten(r.name)).join(' & ');
}

/** Metres from a spot to a stretch of road, on a map flat enough at this size. */
export function metresTo(lat, lng, [aLng, aLat], [bLng, bLat]) {
  const shrink = Math.cos((lat * Math.PI) / 180);
  const [px, py] = [(lng - aLng) * shrink, lat - aLat];
  const [dx, dy] = [(bLng - aLng) * shrink, bLat - aLat];
  const along = dx || dy ? Math.min(1, Math.max(0, (px * dx + py * dy) / (dx * dx + dy * dy))) : 0;
  return km(lat, lng, aLat + dy * along, aLng + (dx * along) / shrink) * 1000;
}

async function main(stationsFile, outFile) {
  const cells = new Map();
  const found = new Map();
  for (const line of readFileSync(stationsFile, 'utf8').split('\n')) {
    const s = line && toStation(JSON.parse(line), '');
    if (!s || s.street) continue;
    found.set(s.id, new Map());
    for (let y = -1; y <= 1; y++) {
      for (let x = -1; x <= 1; x++) {
        const key = `${Math.floor(s.lat / CELL) + y}_${Math.floor(s.lng / CELL) + x}`;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(s);
      }
    }
  }
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    if (!line) continue;
    const { geometry, properties } = JSON.parse(line);
    const name = (properties.name ?? properties.ref ?? '').split(';')[0].trim();
    if (!name || geometry.type !== 'LineString') continue;
    const points = geometry.coordinates;
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]];
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) / (CELL / 2)));
      const near = new Set();
      for (let n = 0; n <= steps; n++) {
        const lat = a[1] + ((b[1] - a[1]) * n) / steps;
        const lng = a[0] + ((b[0] - a[0]) * n) / steps;
        for (const s of cells.get(`${Math.floor(lat / CELL)}_${Math.floor(lng / CELL)}`) ?? []) near.add(s);
      }
      for (const s of near) {
        const away = metresTo(s.lat, s.lng, a, b);
        if (away > REACH_M) continue;
        const roads = found.get(s.id);
        const before = roads.get(name);
        if (!before || away < before.away) roads.set(name, { name, away, kind: properties.highway });
      }
    }
  }
  const streets = {};
  for (const [id, roads] of found) {
    const text = corner([...roads.values()]);
    if (text) streets[id] = text;
  }
  writeFileSync(outFile, JSON.stringify(streets));
  console.log(`   corners for ${Object.keys(streets).length} of ${found.size} without an address`);
}

if (process.argv[1]?.endsWith('streets.mjs')) await main(process.argv[2], process.argv[3]);
