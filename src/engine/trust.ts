/**
 * Decides which price to show when anyone can post one. Every phone runs these
 * same rules on its own; there's no referee in the middle.
 *
 *  1. The newest report counts, because gas prices change.
 *  2. A lone report far from what's normal nearby is shown as unconfirmed and
 *     can't be the cheapest until a second report agrees.
 *  3. A lone report can't push aside a price that two or more reports agreed on
 *     in the last six hours, unless it's close to it.
 *
 * Keys are free to make, so this stops slips and casual pranks, not a
 * determined person. docs/sharing.md says so too.
 */
import { FUELS } from './prices.ts';
import type { Fuel, SignPrices } from './prices.ts';
import type { Report } from './post.ts';
import type { OpenSource } from './open.ts';

const HOUR = 3600;
export const FRESH = 24 * HOUR;
export const OLDER = 72 * HOUR;
const BACKING_WINDOW = 24 * HOUR;
const SETTLED_WINDOW = 6 * HOUR;
/** Two prices agree when they're within two cents. */
const SAME = 20;
/** How far from normal a lone report can be. Discount stations run well under the average, highway ones over. */
const ODD_LOW = 0.8;
const ODD_HIGH = 1.4;
const SMALL_CHANGE = 0.06;
const ENOUGH_NEIGHBORS = 4;

export interface Shown {
  /** The card price, or the only one. Stations are compared by this one. */
  tenths: number;
  /** What it is with cash, where the sign says that's less. */
  cash?: number;
  at: number;
  /** How many separate reports agree. */
  reports: number;
  /** A lone report far from normal: shown, but never ranked. */
  odd: boolean;
  /** A newer lone report that disagrees with a settled price. */
  rival: { tenths: number; at: number; open?: OpenSource } | null;
  /** Set when no person posted it: a road camera's reading, or the station's own page. */
  open?: OpenSource;
}

interface Say {
  tenths: number;
  cash?: number;
  at: number;
}

const agreeing = (say: Say, all: Say[]) => all.filter((o) => Math.abs(o.tenths - say.tenths) <= SAME && Math.abs(o.at - say.at) <= BACKING_WINDOW);
const backersOf = (say: Say, all: Say[]) => agreeing(say, all).length;
/** Not everyone types the cash price, so the newest report that agrees and has one will do. */
const withCash = (say: Say, all: Say[]) => {
  const cash = say.cash ?? agreeing(say, all).find((o) => o.cash !== undefined)?.cash;
  return { tenths: say.tenths, at: say.at, ...(cash !== undefined && cash < say.tenths ? { cash } : {}) };
};

export const isOdd = (tenths: number, usual: number | null) =>
  usual !== null && (tenths < usual * ODD_LOW || tenths > usual * ODD_HIGH);

/** What to show for one fuel at one station, from everything posted about it. */
export function judge(reports: Report[], fuel: Fuel, usual: number | null): Shown | null {
  const says: Say[] = [];
  for (const r of reports) {
    const tenths = r.prices[fuel];
    if (tenths != null) says.push({ tenths, cash: r.cash?.[fuel], at: r.at });
  }
  if (says.length === 0) return null;
  says.sort((a, b) => b.at - a.at);
  const newest = says[0];
  const backers = backersOf(newest, says);
  const odd = backers < 2 && isOdd(newest.tenths, usual);

  if (backers < 2) {
    const settled = says.find((s) => Math.abs(s.tenths - newest.tenths) > SAME && newest.at - s.at <= SETTLED_WINDOW && backersOf(s, says) >= 2);
    if (settled && Math.abs(newest.tenths - settled.tenths) > settled.tenths * SMALL_CHANGE) {
      return { ...withCash(settled, says), reports: backersOf(settled, says), odd: false, rival: { tenths: newest.tenths, at: newest.at } };
    }
  }
  return { ...withCash(newest, says), reports: backers, odd, rival: null };
}

/** One voice per key at each station: the newest report replaces the others, and an empty one removes them. */
export function latestByKey(reports: Report[]): Report[] {
  const latest = new Map<string, Report>();
  for (const r of reports) {
    const before = latest.get(r.key);
    if (!before || r.at > before.at || (r.at === before.at && r.id < before.id)) latest.set(r.key, r);
  }
  return [...latest.values()].filter((r) => FUELS.some((f) => r.prices[f] != null));
}

const middleOf = (list: number[]) => {
  const sorted = [...list].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
};

/**
 * What's normal here: the middle of the newest prices at other stations once
 * enough have one, or else the government's average for the area.
 */
export function usualPrice(others: number[], average: number | null): number | null {
  if (others.length < ENOUGH_NEIGHBORS) return average;
  const middle = middleOf(others);
  // Neighbors can be wrong together too, so they can't drag "normal" far from the average.
  return average === null ? middle : Math.min(Math.max(middle, average * 0.75), average * 1.35);
}

export type Standing = 'today' | 'older' | 'unsure' | 'none';

export function standing(shown: Shown | null, now: number): Standing {
  if (!shown) return 'none';
  if (shown.odd || now - shown.at > OLDER) return 'unsure';
  return now - shown.at <= FRESH ? 'today' : 'older';
}

const ORDER: Record<Standing, number> = { today: 0, older: 1, unsure: 2, none: 3 };

export interface Ranked {
  standing: Standing;
  tenths: number;
  distance: number;
}

/** Today's prices from cheapest up, then older ones, then the unsure ones, then stations without one by distance. */
export function byPrice(a: Ranked, b: Ranked): number {
  if (a.standing !== b.standing) return ORDER[a.standing] - ORDER[b.standing];
  if (a.standing === 'none') return a.distance - b.distance;
  return a.tenths - b.tenths || a.distance - b.distance;
}

/** The prices on show, for posting them again with one tap when the sign still says the same. */
export const pricesShown = (shown: Partial<Record<Fuel, Shown | null>>, nitro: Partial<Record<Fuel, { tenths: number }>> = {}): SignPrices => {
  const out: SignPrices = { prices: {}, cash: {}, nitro: {} };
  for (const fuel of FUELS) {
    const less = nitro[fuel];
    if (less) out.nitro[fuel] = less.tenths;
    const s = shown[fuel];
    if (!s || s.odd) continue;
    out.prices[fuel] = s.tenths;
    if (s.cash !== undefined) out.cash[fuel] = s.cash;
  }
  return out;
};
