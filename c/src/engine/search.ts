/** Finds a town or ZIP code. The matching happens on the phone. */
import type { Spot } from './geo.ts';
import { miles } from './geo.ts';
import { ISLANDS, isIsland, isIslandName, stateText } from './islands.ts';

export interface Place extends Spot {
  label: string;
  /** Two letters, or empty for a ZIP code. */
  state: string;
}

export type PlaceRow = [name: string, state: string, lat: number, lng: number] | [zip: string, lat: number, lng: number];

const STATE_NAMES: Record<string, string> = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO', connecticut: 'CT', delaware: 'DE',
  'district of columbia': 'DC', florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA',
  kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN',
  mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ',
  'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR',
  pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT',
  vermont: 'VT', virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY',
  ...Object.fromEntries(Object.entries(ISLANDS).flatMap(([code, { names }]) => names.map((n) => [n.toLowerCase(), code]))),
};
const CODES = new Set(Object.values(STATE_NAMES));

/** The same clean-up as scripts/data/lib.mjs, so "St. George" finds "St George". */
export const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f'’‘ʻ.]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export interface Query {
  text: string;
  state: string;
  /** Which small file to load: a letter for towns, a digit for ZIP codes. */
  file: string;
}

/** Reads "Springfield, IL", "springfield illinois" or "84101". Null while there's too little to go on. */
export function readQuery(input: string): Query | null {
  let text = plain(input);
  if (/^\d+$/.test(text)) return text.length >= 3 ? { text: text.slice(0, 5), state: '', file: text[0] } : null;
  let state = '';
  // "British Virgin Islands" by itself isn't a town called British.
  const whole = isIsland(STATE_NAMES[text] ?? '');
  for (let words = 4; words >= 1 && !state && !whole; words--) {
    const parts = text.split(' ');
    if (parts.length <= words) continue;
    const tail = parts.slice(-words).join(' ');
    const code = STATE_NAMES[tail] ?? (CODES.has(tail.toUpperCase()) ? tail.toUpperCase() : '');
    // "Oklahoma" on its way to "Oklahoma City" shouldn't lose its first word, so a town must be left over.
    if (code) {
      state = code;
      text = parts.slice(0, -words).join(' ');
    }
  }
  return text.length >= 2 && /^[a-z]/.test(text) ? { text, state, file: text[0] } : null;
}

export function findPlaces(query: Query, rows: PlaceRow[], near: Spot | null, most = 6): Place[] {
  const found: { place: Place; score: number }[] = [];
  rows.forEach((row, order) => {
    if (row.length === 3) {
      if (row[0].startsWith(query.text)) found.push({ place: { label: row[0], state: '', lat: row[1], lng: row[2] }, score: order });
      return;
    }
    const [name, state, lat, lng] = row;
    if (query.state && state !== query.state) return;
    const simple = plain(name);
    if (!simple.startsWith(query.text)) return;
    const exact = simple === query.text;
    // The files list big towns first. An exact name beats a longer one, and nearby beats far.
    const close = near ? Math.max(0, 1 - miles(near, { lat, lng }) / 300) : 0;
    found.push({ place: { label: isIslandName(name, state) ? name : `${name}, ${stateText(state)}`, state, lat, lng }, score: order - (exact ? 20000 : 0) - close * 15000 });
  });
  return found.sort((a, b) => a.score - b.score).slice(0, most).map((f) => f.place);
}
