/** Gas stations, as the small files in public/data list them. */
import type { Spot } from './geo.ts';

export interface Station extends Spot {
  /** OpenStreetMap's own id: n for a spot, w or r for an outline. */
  id: string;
  name: string;
  street: string;
  town: string;
  state: string;
  diesel: boolean;
  allDay: boolean;
  e85: boolean;
  /** Sells gas without ethanol. Few stations on the map say so, and most that don't just haven't been asked. */
  ethanolfree: boolean;
  /** Sells gas only to members, as warehouse clubs do. */
  members: boolean;
  /** Stands on a military base. */
  base: boolean;
  /** A military exchange outside the gate of its base. */
  exchange: boolean;
  hours: string;
  /** Who says so, when people here added this station or gave it its name. */
  by?: 'me' | 'people';
  /** What the map calls it, when people here say its sign says something else. */
  was?: string;
}

export type StationRow = [id: string, lat: number, lng: number, name?: string, street?: string, town?: string, state?: string, flags?: number, hours?: string];

export function toStation(row: StationRow): Station {
  const [id, lat, lng, name = '', street = '', town = '', state = '', flags = 0, hours = ''] = row;
  return {
    id,
    lat,
    lng,
    name: name || 'Gas station',
    street,
    town,
    state,
    diesel: (flags & 1) > 0,
    allDay: (flags & 2) > 0,
    e85: (flags & 4) > 0,
    ethanolfree: (flags & 32) > 0,
    members: (flags & 8) > 0,
    base: (flags & 16) > 0,
    exchange: (flags & 64) > 0,
    hours,
  };
}

/** "325 S State St, Springfield", or "near Springfield" when the map has no address. */
export function addressText(s: Station): string {
  const near = s.town.startsWith('~');
  const town = near ? s.town.slice(1) : s.town;
  if (s.street && town && !near) return `${s.street}, ${town}`;
  if (s.street) return s.street;
  if (town) return near ? `Near ${town}` : town;
  return '';
}

/** The same without the town, for a list where they're all around the same place. */
export const streetText = (s: Station): string => s.street || addressText(s);

/** Town and state, for a list that reaches over the whole country. */
export function townText(s: Station): string {
  const near = s.town.startsWith('~');
  const town = near ? s.town.slice(1) : s.town;
  if (!town) return [s.street, s.state].filter(Boolean).join(', ');
  return `${near ? 'Near ' : ''}${town}${s.state ? `, ${s.state}` : ''}`;
}

const DAY_NAMES: Record<string, string> = { Mo: 'Mon', Tu: 'Tue', We: 'Wed', Th: 'Thu', Fr: 'Fri', Sa: 'Sat', Su: 'Sun' };

const clock = (text: string) => {
  const [h, m] = text.split(':').map(Number);
  const hour = h % 12 || 12;
  return `${hour}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h % 24 < 12 ? 'AM' : 'PM'}`;
};

/** Turns the simple cases of OpenStreetMap's opening hours into words, and gives up on the rest. */
export function hoursText(s: Station): string {
  if (s.allDay) return 'Open 24 hours';
  const one = /^(?:(Mo|Tu|We|Th|Fr|Sa|Su)-(Mo|Tu|We|Th|Fr|Sa|Su) )?(\d\d:\d\d)-(\d\d:\d\d)$/.exec(s.hours);
  if (!one) return '';
  const [, from, to, open, close] = one;
  const days = !from || (from === 'Mo' && to === 'Su') ? 'every day' : `${DAY_NAMES[from]} to ${DAY_NAMES[to]}`;
  // Midnight to midnight.
  if (open === '00:00' && ['00:00', '23:59', '24:00'].includes(close)) return days === 'every day' ? 'Open 24 hours' : `Open 24 hours, ${days}`;
  return `${clock(open)} to ${clock(close)}, ${days}`;
}
