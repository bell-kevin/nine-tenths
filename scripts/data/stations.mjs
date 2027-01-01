// Turns the raw OpenStreetMap lines into small files the app can load.
//
//   node scripts/data/stations.mjs <results of fetch-stations.sh> <towns.json> <public/data>
//
// Each file covers a half-degree square. A station is one short list:
//   [id, lat, lng, name, street, town, state, flags, hours]
// street is the address, or the corner it's on when the map has no address.
// flags adds up 1 (sells diesel), 2 (open 24 hours), 4 (sells E85), 8 (members
// only), 16 (on a military base), 32 (sells gas without ethanol) and 64 (a
// military exchange outside the gate). A town that starts with ~ is the nearest
// one, not the address.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BASE, MEMBERS, isForMembers, readLand, withEntry } from './entry.mjs';
import { islandAt } from './islands.mjs';
import { shorten } from './streets.mjs';
import { km, nearestFinder, plain, round, tileOf, writeRows } from './lib.mjs';

const DUPLICATE_KM = 0.045;
const CLOSED_TO_DRIVERS = ['private', 'no', 'permit', 'employees', 'military'];
const ROAD_FUEL = /^(octane|diesel|hgv|e\d|gasoline|petrol|gtl|biodiesel|b\d|regular|unleaded|midgrade|premium|super|ethanol[_-]?free|non?[_-]?ethanol)/i;

/** The middle of the station's outline, or the spot itself. */
export function middle(geometry) {
  if (geometry.type === 'Point') return [geometry.coordinates[1], geometry.coordinates[0]];
  const ring = geometry.type === 'Polygon' ? geometry.coordinates[0] : geometry.coordinates[0][0];
  const lngs = ring.map((p) => p[0]);
  const lats = ring.map((p) => p[1]);
  return [(Math.min(...lats) + Math.max(...lats)) / 2, (Math.min(...lngs) + Math.max(...lngs)) / 2];
}

/** osmium numbers areas its own way: even ones are ways, odd ones are relations. */
export function osmId(id) {
  if (!id.startsWith('a')) return id;
  const n = Number(id.slice(1));
  return n % 2 ? `r${(n - 1) / 2}` : `w${n / 2}`;
}

const clean = (text) => (text ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);

export function toStation(feature, state) {
  const t = feature.properties;
  if (t.amenity !== 'fuel' || CLOSED_TO_DRIVERS.includes(t.access)) return null;
  if (t.aeroway || t['seamark:type'] || t.boat === 'yes' || t.disused === 'yes' || t.abandoned === 'yes') return null;
  const sells = Object.entries(t)
    .filter(([k, v]) => k.startsWith('fuel:') && v === 'yes')
    .map(([k]) => k.slice(5));
  // Propane or hydrogen only: not a place to compare gas prices.
  if (sells.length > 0 && !sells.some((f) => ROAD_FUEL.test(f))) return null;
  const [lat, lng] = middle(feature.geometry);
  const hours = clean(t.opening_hours);
  const allDay = hours === '24/7';
  const flags =
    (sells.some((f) => /diesel/i.test(f)) ? 1 : 0) +
    (allDay ? 2 : 0) +
    (sells.includes('e85') ? 4 : 0) +
    (isForMembers(t) ? MEMBERS : 0) +
    (sellsEthanolFree(t) ? 32 : 0);
  return {
    id: osmId(String(feature.id)),
    lat: round(lat, 5),
    lng: round(lng, 5),
    name: clean(t.brand || t.name || t.operator),
    street: clean([t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ')),
    town: clean(t['addr:city']),
    state,
    flags,
    hours: allDay || hours.length > 40 ? '' : hours,
  };
}

/** People write it in several ways: fuel:ethanol_free=yes, fuel:ethanol_free_90=yes, fuel:ethanol_free=octane_90, fuel:e0=yes, fuel:no-ethanol=yes. */
export const sellsEthanolFree = (tags) => Object.entries(tags).some(([k, v]) => /^fuel:(ethanol[_-]?free([_-]?\d+)?|e0|non?[_-]?ethanol)$/i.test(k) && !/^(no|unknown|none)$/i.test(v));

/** Some stations are drawn twice, as a spot and as an outline. Keeps the one that says more. */
export function withoutDuplicates(stations) {
  const says = (s) => (s.name ? 4 : 0) + (s.street ? 2 : 0) + (s.town ? 1 : 0) + (s.id.startsWith('n') ? 0 : 0.5);
  const kept = [];
  const squares = new Map();
  const key = (lat, lng) => `${Math.floor(lat * 100)}_${Math.floor(lng * 100)}`;
  const near = function* (s) {
    for (let y = -1; y <= 1; y++) {
      for (let x = -1; x <= 1; x++) yield* squares.get(key(s.lat + y / 100, s.lng + x / 100)) ?? [];
    }
  };
  for (const s of [...stations].sort((a, b) => says(b) - says(a) || (a.id < b.id ? -1 : 1))) {
    let twin = false;
    for (const o of near(s)) {
      const sameName = !s.name || !o.name || plain(s.name) === plain(o.name);
      if (sameName && km(s.lat, s.lng, o.lat, o.lng) < DUPLICATE_KM) twin = true;
    }
    if (twin) continue;
    kept.push(s);
    const k = key(s.lat, s.lng);
    if (!squares.has(k)) squares.set(k, []);
    squares.get(k).push(s);
  }
  return kept;
}

/** A station the map doesn't have is taken to be there once one of the same name turns up this close. */
const SAME_PLACE_KM = 0.15;

/**
 * What people who drive by know better than the map does, from corrections.json.
 * One with "was" gives a station its new name for as long as the map still has the old one.
 * The others are stations the map doesn't have yet, numbered from n90000000000001 so
 * that they never clash with a real OpenStreetMap number.
 */
export function corrected(stations, corrections) {
  const known = new Map(stations.map((s) => [s.id, s]));
  const added = [];
  for (const { was, diesel, ...fix } of corrections) {
    const old = known.get(fix.id);
    if (was !== undefined) {
      if (old?.name === was) known.set(fix.id, { ...old, ...fix, flags: old.flags | (diesel ? 1 : 0) });
    } else if (!stations.some((s) => plain(s.name) === plain(fix.name) && km(s.lat, s.lng, fix.lat, fix.lng) < SAME_PLACE_KM)) {
      added.push({ flags: diesel ? 1 : 0, hours: '', ...fix });
    }
  }
  return [...known.values(), ...added];
}

function main(inDir, townsFile, outDir) {
  const nearestTown = nearestFinder(JSON.parse(readFileSync(townsFile, 'utf8')));
  let stations = [];
  for (const file of readdirSync(inDir).filter((f) => f.endsWith('.jsonl')).sort()) {
    const corners = join(inDir, file.replace('.jsonl', '.streets.json'));
    const streets = existsSync(corners) ? JSON.parse(readFileSync(corners, 'utf8')) : {};
    const onBase = readLand(join(inDir, file.replace('.jsonl', '.bases.ndjson')));
    for (const line of readFileSync(join(inDir, file), 'utf8').split('\n')) {
      const s = line && toStation(JSON.parse(line), file.slice(0, 2));
      // An island's file can hold several of them, and stretches of a neighbor.
      if (s && file.startsWith('islands-')) s.state = islandAt(s.lat, s.lng);
      if (s?.state) stations.push({ ...s, street: s.street ? shorten(s.street) : (streets[s.id] ?? ''), flags: s.flags | (onBase(s.lat, s.lng) ? BASE : 0) });
    }
  }
  // A state's file reaches a little past its border, so a border station can come twice.
  stations = [...new Map(stations.map((s) => [s.id, s])).values()];
  const before = stations.length;
  stations = withoutDuplicates(stations);
  const drawnTwice = before - stations.length;
  if (stations.length < 60000) throw new Error(`Only ${stations.length} stations came in; keeping the old files.`);
  const listed = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
  stations = withEntry(corrected(stations, listed('corrections.json')), listed('entry.json'));

  const tiles = new Map();
  for (const s of stations) {
    const near = s.town ? null : nearestTown(s.lat, s.lng, 25);
    const row = [s.id, s.lat, s.lng, s.name, s.street, s.town || (near ? `~${near.name}` : ''), s.state, s.flags, s.hours];
    while (row.at(-1) === '' || row.at(-1) === 0) row.pop();
    const tile = tileOf(s.lat, s.lng);
    if (!tiles.has(tile)) tiles.set(tile, []);
    tiles.get(tile).push(row);
  }
  for (const rows of tiles.values()) rows.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  writeRows(join(outDir, 'stations'), tiles);
  const summary = { made: new Date().toISOString().slice(0, 10), count: stations.length, tiles: [...tiles.keys()].sort() };
  writeFileSync(join(outDir, 'stations.json'), `${JSON.stringify(summary)}\n`);
  const named = stations.filter((s) => s.name).length;
  const addressed = stations.filter((s) => s.street).length;
  const flagged = (flag) => stations.filter((s) => s.flags & flag).length;
  console.log(`${stations.length} stations (${drawnTwice} drawn twice), ${named} named, ${addressed} with a street, ${flagged(MEMBERS)} for members, ${flagged(BASE)} on a base, ${tiles.size} files`);
}

if (process.argv[1]?.endsWith('stations.mjs')) main(...process.argv.slice(2, 5));
