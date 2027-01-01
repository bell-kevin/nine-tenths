/**
 * What people say about the stations themselves: one is missing from the map,
 * or its sign says something else now. Whoever says so sees it right away.
 * Everybody else does once a second person says the same.
 */
import { clubIn } from './entry.ts';
import { miles } from './geo.ts';
import type { Spot } from './geo.ts';
import type { Station } from './stations.ts';

/** What one person says about one station. */
export interface Said {
  /** What its sign says. Empty: it's right as it was, or a station someone added isn't there. */
  name: string;
  /** Where it is, for a station that's missing from the map. */
  spot: Spot | null;
}

export interface Change extends Said {
  station: string;
  at: number;
  key: string;
  id: string;
  cell: string;
}

/** What everyone says about one station, this phone's own word apart. */
export interface Word {
  station: string;
  others: Change[];
  mine: Said | null;
}

/** Gas stations change hands now and then, so what people say about one is good for a year. */
export const KEEP_CHANGE_SECONDS = 365 * 24 * 3600;
const ENOUGH = 2;
/** Two people putting the same station on the map never hit the same spot. */
export const SAME_SPOT_MILES = 0.08;
/** Closer than this there's no room for another station. */
export const NO_ROOM_MILES = 0.025;

const LONGEST = 40;

/** A name fit to show, or null. Letters, digits and what station names have between them, and nothing that looks like an address on the web. */
export function cleanName(text: string): string | null {
  const name = text.normalize('NFC').replaceAll('’', "'").replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > LONGEST || !/^[\p{L}\p{N}][\p{L}\p{N} &'.,#/()+-]*$/u.test(name) || !/[\p{L}\p{N}]{2}|\p{L}/u.test(name)) return null;
  return /\/\/|www\.|\.(com|net|org|io|co|us)\b/i.test(name) ? null : name;
}

/** The same name, however it's written. */
export const nameKey = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Ids of stations that people added: like OpenStreetMap's, but from a range it won't get to. */
const ADDED = /^n8\d{13}$/;
export const isAdded = (id: string) => ADDED.test(id);
export function newStationId(random = Math.random): string {
  return `n8${Array.from({ length: 13 }, () => Math.floor(random() * 10)).join('')}`;
}

const agree = (a: Said, b: Said) => nameKey(a.name) === nameKey(b.name) && (a.spot === null) === (b.spot === null) && (!a.spot || !b.spot || miles(a.spot, b.spot) <= SAME_SPOT_MILES);

export interface Verdict {
  /** What this phone goes by. Null: the map as it is. */
  said: Said | null;
  by: 'me' | 'people' | null;
  /** What one other person says and nobody has backed up yet, for this phone's owner to say yes or no to. */
  ask: Said | null;
}

export function settle({ others, mine }: Pick<Word, 'others' | 'mine'>): Verdict {
  const groups: { said: Change; voices: number }[] = [];
  let asIs = 0;
  // From the oldest, so that a tie keeps things the way they are.
  for (const change of [...others].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))) {
    if (change.name === '') asIs++;
    else {
      const group = groups.find((g) => agree(g.said, change));
      if (group) group.voices++;
      else groups.push({ said: change, voices: 1 });
    }
  }
  const best = groups.sort((a, b) => b.voices - a.voices)[0];
  if (mine) return { said: mine.name === '' ? null : mine, by: 'me', ask: null };
  if (best && best.voices >= ENOUGH && best.voices > asIs) return { said: best.said, by: 'people', ask: null };
  return { said: null, by: null, ask: best && best.voices >= asIs ? best.said : null };
}

/** Whether everybody else goes by what this phone's owner says, too. */
export function isAgreed({ others, mine }: Pick<Word, 'others' | 'mine'>): boolean {
  if (!mine) return false;
  const { said } = settle({ others: [...others, { ...mine, station: '', at: Infinity, key: 'mine', id: 'mine', cell: '' }], mine: null });
  return mine.name === '' ? said === null : said !== null && agree(said, mine);
}

/** A station that isn't on the map, in the town of the nearest one that is. */
export function addedStation(id: string, { name, spot }: { name: string; spot: Spot }, map: Station[]): Station {
  let next: Station | null = null;
  for (const s of map) if (!isAdded(s.id) && (!next || miles(s, spot) < miles(next, spot))) next = s;
  const town = next && next.town && miles(next, spot) < 5 ? `~${next.town.replace(/^~/, '')}` : '';
  return { id, name, lat: spot.lat, lng: spot.lng, street: '', town, state: next?.state ?? '', diesel: false, allDay: false, e85: false, ethanolfree: false, members: clubIn(name) !== null, base: false, exchange: false, hours: '' };
}

/** Around the stations of a list, with some room. Stations people added anywhere else aren't this list's business. */
const ROOM = 0.2;

/** The map's stations with what people say about them. */
export function withChanges(list: Station[], words: Word[]): Station[] {
  if (words.length === 0) return list;
  const verdicts = new Map(words.map((w) => [w.station, settle(w)]));
  const renamed = list.map((s) => {
    const { said, by } = verdicts.get(s.id) ?? { said: null, by: null };
    return said && !said.spot && nameKey(said.name) !== nameKey(s.name) ? { ...s, name: said.name, was: s.name, by: by ?? undefined, members: clubIn(said.name) === clubIn(s.name) ? s.members : clubIn(said.name) !== null } : s;
  });
  const [south, north, west, east] = list.reduce((b, s) => [Math.min(b[0], s.lat), Math.max(b[1], s.lat), Math.min(b[2], s.lng), Math.max(b[3], s.lng)], [90, -90, 180, -180]);
  const added = [...verdicts].flatMap(([id, { said, by }]) => {
    if (!isAdded(id) || !said?.spot) return [];
    const { name, spot } = said;
    if (list.length > 0 && (spot.lat < south - ROOM || spot.lat > north + ROOM || spot.lng < west - ROOM || spot.lng > east + ROOM)) return [];
    // The map has caught up.
    if (list.some((s) => nameKey(s.name) === nameKey(name) && miles(s, spot) <= SAME_SPOT_MILES)) return [];
    return [{ ...addedStation(id, { name, spot }, list), by: by ?? undefined }];
  });
  // Two people can add one station without knowing of each other. Everyone keeps the same one of the two.
  const once = added.filter((a) => !added.some((b) => b.id < a.id && nameKey(b.name) === nameKey(a.name) && miles(a, b) <= SAME_SPOT_MILES));
  return [...renamed, ...once];
}

/** Stations one other person added, near here, that need a second person. */
export function askedNear(words: Word[], spot: Spot, reach: number): { station: string; name: string; spot: Spot; distance: number }[] {
  return words
    .flatMap((w) => {
      const { ask } = settle(w);
      return isAdded(w.station) && ask?.spot ? [{ station: w.station, name: ask.name, spot: ask.spot, distance: miles(spot, ask.spot) }] : [];
    })
    .filter((a) => a.distance <= reach)
    .sort((a, b) => a.distance - b.distance);
}

/** The station someone else already added at this spot under this name, so that a second person agrees instead of adding it twice. */
export function alreadyAdded(words: Word[], name: string, spot: Spot): { station: string; spot: Spot } | null {
  for (const w of words) {
    const twin = isAdded(w.station) && w.others.find((o) => o.spot && nameKey(o.name) === nameKey(name) && miles(o.spot, spot) <= SAME_SPOT_MILES);
    if (twin && twin.spot) return { station: w.station, spot: twin.spot };
  }
  return null;
}

/** Names to offer: the ones that fit what's typed so far, from the most common down. */
export function namesLike(text: string, known: string[], most = 6): string[] {
  const key = nameKey(text);
  if (key === '') return known.slice(0, most);
  const starts = known.filter((n) => nameKey(n).startsWith(key));
  return [...starts, ...known.filter((n) => !starts.includes(n) && n.toLowerCase().split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(text.trim().toLowerCase())))].slice(0, most);
}

/** The way most stations of that name write it. */
export const spelled = (name: string, known: string[]) => known.find((n) => nameKey(n) === nameKey(name)) ?? name;
