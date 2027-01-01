/**
 * Gas stations that don't sell to everyone who drives up: the warehouse clubs,
 * those behind the gate of a military base, and the few that belong to a base
 * and stand outside its gate. Which ones they are comes with
 * the station data, and what to say about them is here.
 */
import type { Station } from './stations.ts';

const CLUBS: [name: string, is: RegExp][] = [
  ['Costco', /\bcostco\b/i],
  ['Sam’s Club', /\bsam['’]?s club\b/i],
  ['BJ’s', /^bj['’]?s( (gas|fuel|wholesale)\b.*)?$/i],
];

/** The warehouse club a station belongs to, by its name. */
export const clubIn = (name: string): string | null => CLUBS.find(([, is]) => is.test(name))?.[0] ?? null;

export interface Entry {
  /** For the list, where there's room for a few words. */
  short: string;
  /** For the station's own page. */
  whole: string;
}

/** What someone needs to fill up at a station, or null where anybody can. */
export function entryFor({ name, members, base, exchange }: Pick<Station, 'name' | 'members' | 'base' | 'exchange'>): Entry | null {
  if (base) return { short: 'Only if you can access the base', whole: 'This gas station is on a military base. You cannot use it unless you can access the base.' };
  if (exchange) return { short: 'Military customers only', whole: 'This gas station belongs to a military exchange. You need to be allowed to shop there to buy gas.' };
  if (!members) return null;
  const short = 'Membership needed';
  const club = clubIn(name);
  // Walmart says that its own members get into Sam's Club's gas stations too, and the few that sell to everyone aren't listed anywhere.
  if (club === 'Sam’s Club') return { short, whole: 'You need a Sam’s Club or Walmart+ membership to buy gas here. Only a few Sam’s Clubs sell gas to everyone.' };
  return { short, whole: `You need a ${club ? `${club} ` : ''}membership to buy gas here.` };
}
