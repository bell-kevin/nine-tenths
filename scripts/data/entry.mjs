// Who can buy gas at a station: everyone, members of a club, people who can get onto a military base, or customers of a military exchange.
// What the app says about it is in src/engine/entry.ts.
import { existsSync, readFileSync } from 'node:fs';
import { km } from './lib.mjs';

export const MEMBERS = 8;
export const BASE = 16;
/** A military exchange that stands outside the gate. Anyone can drive up to it, and still not buy gas there. */
export const EXCHANGE = 64;

/** The warehouse clubs by their number in Wikidata, which most of their stations on the map carry: Costco, Sam's Club and BJ's. */
const CLUBS = ['Q715583', 'Q1972120', 'Q4835754'];
/** And by name, as people write it. "BJ's Food Mart" is somebody else's. */
const CLUB_NAME = /\bcostco\b|\bsam['’]?s club\b|^bj['’]?s (gas|fuel|wholesale)\b/i;

export const isClub = (tags) => CLUBS.includes(tags['brand:wikidata']) || [tags.brand, tags.name, tags.operator].some((name) => CLUB_NAME.test(name ?? ''));
export const isForMembers = (tags) => tags.membership === 'yes' || tags.membership === 'required' || (tags.membership !== 'no' && isClub(tags));

const inRing = (lng, lat, ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [aLng, aLat] = ring[i];
    const [bLng, bLat] = ring[j];
    if (aLat > lat !== bLat > lat && lng < ((bLng - aLng) * (lat - aLat)) / (bLat - aLat) + aLng) inside = !inside;
  }
  return inside;
};

/** Whether a spot is on one of these pieces of land, holes left out. Takes the lines that osmium writes. */
export function landFinder(lines) {
  const pieces = lines.filter(Boolean).flatMap((line) => {
    const { geometry } = JSON.parse(line);
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
    return polygons.map((rings) => {
      const lngs = rings[0].map((p) => p[0]);
      const lats = rings[0].map((p) => p[1]);
      // Math.min(...list) gives up on the longest coastlines.
      const edge = (list, pick) => list.reduce((a, b) => pick(a, b));
      return { rings, west: edge(lngs, Math.min), east: edge(lngs, Math.max), south: edge(lats, Math.min), north: edge(lats, Math.max) };
    });
  });
  return (lat, lng) => pieces.some((p) => lat >= p.south && lat <= p.north && lng >= p.west && lng <= p.east && inRing(lng, lat, p.rings[0]) && !p.rings.slice(1).some((hole) => inRing(lng, lat, hole)));
}

export const readLand = (file) => landFinder(existsSync(file) ? readFileSync(file, 'utf8').split('\n') : []);

/** What entry.json knows better than the map's outlines and brands, by the spot. */
export function withEntry(stations, { everyone, outside }) {
  const near = (s, list) => list.find((e) => km(s.lat, s.lng, e.lat, e.lng) < 0.15);
  return stations.map((s) => {
    const spot = near(s, outside);
    const flags = (s.flags & ~((near(s, everyone) ? MEMBERS : 0) | (spot ? BASE : 0))) | (spot?.exchange ? EXCHANGE : 0);
    return flags === s.flags ? s : { ...s, flags };
  });
}
