/**
 * Works out which station a photographed sign belongs to, from where the phone
 * was and the words on the sign. A sign is photographed from a little way off,
 * often from across the road, so when two stations fit, the person says which.
 */
import { miles } from './geo.ts';
import type { Spot } from './geo.ts';
import type { Station } from './stations.ts';

/** Farther than this and a sign can't be read from here. */
const IN_SIGHT = 0.35;
const NEXT_TO = 0.12;
const MOST_CHOICES = 5;

export interface Guess {
  /** The station, when only one makes sense. */
  station: Station | null;
  /** What to offer the person, best guess first. */
  choices: Station[];
}

const COMMON = new Set(['GAS', 'FUEL', 'STATION', 'FOOD', 'MART', 'STORE', 'STOP', 'TRUCK', 'TRAVEL', 'CENTER', 'PLAZA', 'MARKET', 'SHOP', 'CONVENIENCE', 'AND', 'THE', 'EXPRESS', 'CORNER', 'OIL', 'SERVICE', 'CARD', 'CASH', 'CREDIT', 'PLUS', 'SUPER', 'SELF', 'SERVE', 'WASH', 'CAR', 'DIESEL', 'REGULAR', 'UNLEADED', 'PREMIUM', 'OPEN', 'HOURS']);

/** Names big enough that seeing another one on the sign means it isn't this station. */
const BRANDS = 'Shell,Chevron,BP,Exxon,Mobil,Sunoco,Marathon,Speedway,Valero,Citgo,Circle K,7-Eleven,76,Caseys,Phillips 66,Arco,Conoco,Sinclair,QuikTrip,Murphy,Texaco,Kroger,Wawa,Loves,Kwik Trip,Sheetz,Cenex,Gulf,Maverik,Pilot,RaceTrac,Sams Club,Walmart,Cumberland,Holiday,Amoco,Costco,Safeway,Royal Farms,Irving,Meijer,Flying J,Pacific Pride,GetGo,Kum & Go,Thorntons,Lukoil,Mapco,Tesoro'
  .split(',')
  .map((name) => ({ name }));

const wordsIn = (text: string) =>
  text
    .toUpperCase()
    .replace(/['’]/g, '')
    .split(/[^A-Z0-9]+/)
    .filter((w) => (w.length >= 3 || w === 'BP') && !COMMON.has(w) && !/^\d+$/.test(w));

const oneSlip = (a: string, b: string) => {
  if (a.length !== b.length || a.length < 5) return false;
  let wrong = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) wrong++;
  return wrong <= 1;
};

/** The same words are looked up for every station around, so they're taken apart only once. */
const apart = new WeakMap<string[], { seen: string[]; together: string[] }>();
function lookAt(signWords: string[]) {
  let words = apart.get(signWords);
  if (!words) {
    words = { seen: signWords.flatMap(wordsIn), together: signWords.map((w) => w.toUpperCase().replace(/[^A-Z0-9]/g, '')) };
    apart.set(signWords, words);
  }
  return words;
}

/** True when a word on the sign is part of the station's name. */
export function namedOnSign(station: Pick<Station, 'name'>, signWords: string[]): boolean {
  // The one brand that is only a number.
  if (station.name === '76') return signWords.some((w) => w.trim() === '76');
  const name = wordsIn(station.name);
  // A two-word name such as "Circle K" or "Kwik Trip" can come out as one word, or the other way round.
  const joined = station.name.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const { seen, together } = lookAt(signWords);
  return name.some((w) => seen.some((s) => s === w || oneSlip(s, w))) || (joined.length >= 4 && together.some((t) => t === joined || oneSlip(t, joined)));
}

/** The big brands named in what was read off a sign. */
export function brandsOn(signWords: string[]): string[] {
  let found = brands.get(signWords);
  if (!found) {
    found = BRANDS.filter((b) => namedOnSign(b, signWords)).map((b) => b.name);
    brands.set(signWords, found);
  }
  return found;
}
const brands = new WeakMap<string[], string[]>();

/** The big brand on a sign that belongs to another chain than this station, if that's plain to see. */
export function otherBrand(station: Pick<Station, 'name'>, signWords: string[]): string | null {
  const own = brandsOn([station.name]);
  const seen = brandsOn(signWords);
  return own.length > 0 && seen.length > 0 && !seen.some((b) => own.includes(b)) && !namedOnSign(station, signWords) ? seen[0] : null;
}

/** "accuracy" is how far off the phone says its location can be, in miles. */
export function whichStation(stations: Station[], spot: Spot, accuracy: number, signWords: string[]): Guess {
  const reach = IN_SIGHT + Math.min(accuracy, 0.5);
  const near = stations
    .map((station) => ({ station, away: miles(spot, station) }))
    .filter((s) => s.away <= Math.max(reach, 1.5))
    .sort((a, b) => a.away - b.away);
  const inSight = near.filter((s) => s.away <= reach);
  const named = inSight.filter((s) => namedOnSign(s.station, signWords));
  const best = [...named, ...inSight.filter((s) => !named.includes(s)), ...near.filter((s) => s.away > reach)];
  const choices = best.slice(0, MOST_CHOICES).map((s) => s.station);

  let station: Station | null = null;
  if (named.length === 1) station = named[0].station;
  else if (named.length === 0 && brandsOn(signWords).length > 0) station = null;
  else if (named.length === 0 && inSight.length === 1) station = inSight[0].station;
  else if (named.length === 0 && inSight.length > 1) {
    // Right next to one, with the others well away.
    const [first, second] = inSight;
    if (first.away + accuracy <= NEXT_TO && second.away - accuracy > first.away + 0.15) station = first.station;
  }
  return { station, choices };
}

/** For a picture that doesn't say where it was taken: the stations around a town, the ones named on the sign first, each kind closest first. */
export function stationsFor(stations: Station[], spot: Spot, signWords: string[], reach: number): Station[] {
  return stations
    .map((station) => ({ station, away: miles(spot, station), named: namedOnSign(station, signWords) ? 0 : 1 }))
    .filter((s) => s.away <= reach)
    .sort((a, b) => a.named - b.named || a.away - b.away)
    .map((s) => s.station);
}
