/**
 * Puts several pictures of one sign together. Each picture is read by itself;
 * then the prices they agree on count, and a digit that one picture couldn't
 * make out is filled in from another. The pictures themselves are never joined.
 *
 * Two signs must never end up in one price. So pictures only go together when
 * nothing they're sure of says otherwise, and when in doubt they stay apart.
 */
import { brandsOn } from '../engine/where.ts';
import { FUELS } from '../engine/prices.ts';
import type { Fuel } from '../engine/prices.ts';
import { SURE } from './signs.ts';
import type { SignPrice, SignReading } from './signs.ts';

/** A reading this unsure of a digit doesn't count against another picture. */
const HARDLY = 0.5;

const priceOf = (reading: SignReading, fuel: Fuel) => reading.prices.find((p) => p.fuel === fuel);
const cashOf = (reading: SignReading, fuel: Fuel) => reading.cash.find((p) => p.fuel === fuel);
const whole = (p: SignPrice | undefined): p is SignPrice => p !== undefined && !p.digits.includes('?');

/** How two pictures compare: fuels where both are sure of the whole price and it's the same, and where a digit both are sure of differs. */
function compare(a: SignReading, b: SignReading): { same: Fuel[]; differ: Fuel[] } {
  const same: Fuel[] = [];
  const differ: Fuel[] = [];
  // Fuels worked out from the order alone can be off by one when a price is missing, so then only the numbers count.
  if (a.guessedFuels !== b.guessedFuels) {
    const [named, guessed] = a.guessedFuels ? [b, a] : [a, b];
    for (const p of guessed.prices.filter(whole)) {
      const match = named.prices.find((q) => whole(q) && q.digits === p.digits);
      if (match) same.push(match.fuel);
    }
    return { same, differ };
  }
  for (const fuel of FUELS) {
    const [p, q] = [priceOf(a, fuel), priceOf(b, fuel)];
    if (!p || !q) continue;
    if ([0, 1, 2].some((i) => p.digits[i] !== '?' && q.digits[i] !== '?' && p.digits[i] !== q.digits[i])) differ.push(fuel);
    else if (whole(p) && whole(q)) same.push(fuel);
  }
  return { same, differ };
}

const wordsOf = (r: SignReading) => new Set(r.words.map((w) => w.toUpperCase().replace(/[^A-Z]/g, '')).filter((w) => w.length >= 4));

/** True when something in the two pictures says they show different signs. */
export function clash(a: SignReading, b: SignReading): boolean {
  const [brandsA, brandsB] = [brandsOn(a.words), brandsOn(b.words)];
  if (brandsA.length > 0 && brandsB.length > 0 && !brandsA.some((x) => brandsB.includes(x))) return true;
  const { same, differ } = compare(a, b);
  // One slip among several prices that agree is a misread. Otherwise it could be the sign across the street.
  return differ.length > 0 && differ.length >= same.length;
}

/** What links two pictures, for pictures that nobody said are of the same sign. */
export function alike(a: SignReading, b: SignReading): { prices: number; brand: boolean } {
  const brandsB = brandsOn(b.words);
  return { prices: compare(a, b).same.length, brand: brandsOn(a.words).some((x) => brandsB.includes(x)) };
}

/** Pictures from one press, or that the person says are of one sign, still have to have something in common before they share prices. */
function goTogether(a: SignReading, b: SignReading): boolean {
  if (a.prices.length === 0 || b.prices.length === 0) return true;
  if (clash(a, b)) return false;
  if (FUELS.some((f) => priceOf(a, f) && priceOf(b, f)) || compare(a, b).same.length > 0) return true;
  const words = wordsOf(b);
  return [...wordsOf(a)].filter((w) => words.has(w)).length >= 2;
}

/** Enough in common to take a price from one that the other shows no sign of. */
function linked(a: SignReading, b: SignReading): boolean {
  const { prices, brand } = alike(a, b);
  return prices > 1 || (prices > 0 && brand);
}

const strength = (r: SignReading) => r.prices.reduce((sum, p) => sum + [...p.digits].filter((d) => d !== '?').length, 0) + (r.guessedFuels ? 0 : 0.5);

/** One digit from several pictures: what to show, or ? when they don't settle it. */
export function vote(says: { digit: string; sure: number }[]): string {
  const backing = (digit: string) => {
    const [first = 0, ...others] = says.filter((s) => s.digit === digit).map((s) => s.sure).sort((a, b) => b - a);
    return { sure: first + 0.1 * others.filter((s) => s >= HARDLY).length, count: others.length + 1 };
  };
  const [best, ...rest] = [...new Set(says.map((s) => s.digit))].map((digit) => ({ digit, ...backing(digit) })).sort((a, b) => b.sure - a.sure);
  if (!best) return '?';
  // Another picture that reads something else counts against it, unless it's outnumbered.
  const against = Math.max(0, ...rest.filter((r) => r.sure >= HARDLY).map((r) => r.sure - 0.35 * Math.max(0, best.count - r.count)));
  return best.sure - against >= SURE ? best.digit : '?';
}

/** One price from what several pictures say it is. */
function voted(says: SignPrice[], from: SignPrice): SignPrice {
  // A price that made no sense beside the others on its sign has no say, unless that's all there is.
  const sound = says.filter((p) => p.digits !== '???' || p.sure.every((s) => s < SURE));
  const count = sound.length > 0 ? sound : says;
  const digits = [0, 1, 2].map((i) => vote(count.map((p) => ({ digit: p.read[i], sure: p.digits === '???' ? Math.min(p.sure[i], SURE - 0.01) : p.sure[i] })))).join('');
  return { ...from, digits: sound.length > 0 ? digits : '???', read: digits, sure: [0, 1, 2].map((i) => (digits[i] === '?' ? 0 : 1)) };
}

/** A picture that missed the card price can take the cash price for the only one. Another picture that has both knows better. */
function asCash(r: SignReading, all: SignReading[]): SignReading {
  const cash = r.prices.filter((p) => whole(p) && !cashOf(r, p.fuel) && all.some((o) => o !== r && cashOf(o, p.fuel)?.digits === p.digits && priceOf(o, p.fuel)?.digits !== p.digits));
  return cash.length === 0 ? r : { ...r, prices: r.prices.filter((p) => !cash.includes(p)), cash: FUELS.flatMap((f) => cashOf(r, f) ?? cash.find((p) => p.fuel === f) ?? []) };
}

export interface Together {
  reading: SignReading;
  /** Which picture to show beside the prices. */
  best: number;
  /** The pictures the prices come from. Any others show something else. */
  used: number[];
  /** False when there were several pictures and the prices rest on one of them, or another one says something else. */
  agreed: boolean;
}

/**
 * Settles which fuel each price is for when the pictures don't say the same: a
 * name that one picture missed can hand its neighbor's name to the wrong price.
 */
function sortFuels(group: SignReading[]): { base: SignReading[]; moved: boolean } {
  const weigh = (r: SignReading) => (r.guessedFuels ? (r.prices.length > 2 ? 0.8 : 0.5) : 1);
  const votes = new Map<string, Map<Fuel, number>>();
  for (const r of group) {
    for (const p of r.prices.filter(whole)) {
      // Two fuels at the same price on one sign are no conflict.
      if (r.prices.some((q) => q !== p && q.digits === p.digits)) continue;
      const fuels = votes.get(p.digits) ?? new Map<Fuel, number>();
      fuels.set(p.fuel, (fuels.get(p.fuel) ?? 0) + weigh(r));
      votes.set(p.digits, fuels);
    }
  }
  let moved = false;
  const winner = (p: SignPrice) => {
    const fuels = [...(votes.get(p.digits) ?? [])].sort((a, b) => b[1] - a[1]);
    if (fuels.length < 2) return p.fuel;
    moved = true;
    return fuels[0][0];
  };
  const kept = group.map((r) => ({ ...r, prices: r.prices.filter((p) => !whole(p) || winner(p) === p.fuel) })).filter((r) => r.prices.length > 0);
  // Fuel names that were read outrank ones worked out from the order, which only join in where they say the same.
  const named = kept.filter((r) => !r.guessedFuels);
  if (named.length > 0) return { base: kept.filter((r) => !r.guessedFuels || named.some((n) => r.prices.some((p) => whole(p) && priceOf(n, p.fuel)?.digits === p.digits))), moved };
  const most = Math.max(...kept.map((r) => r.prices.length));
  return { base: moved ? kept : kept.filter((r) => r.prices.length === most), moved };
}

/** Reads pictures of one sign as one. Any that turn out to show another sign are left out. */
export function readTogether(all: SignReading[]): Together {
  const readings = all.map((r) => asCash(r, all));
  const order = readings.map((_, i) => i).sort((a, b) => strength(readings[b]) - strength(readings[a]) || a - b);
  // The biggest set of pictures that go together, starting from each in turn.
  let used: number[] = [];
  for (const start of order) {
    const set = [start];
    for (const i of order) if (i !== start && set.every((j) => goTogether(readings[i], readings[j]))) set.push(i);
    if (set.length > used.length) used = set;
  }
  const best = used[0] ?? 0;
  const top = readings[best];
  const group = used.map((i) => readings[i]).filter((r) => r.prices.length + r.cash.length > 0);
  const agreed = readings.length < 2 || (group.length > 1 && readings.every((r, i) => r.prices.length === 0 || used.includes(i)));
  if (group.length < 2) return { reading: top, best, used, agreed };

  const { base, moved } = sortFuels(group);
  // Where they disagree about a price, they could still be neighbors. Then only what the shown picture has counts.
  const doubtful = group.some((a, i) => group.some((b, j) => j > i && compare(a, b).differ.length > 0));
  const prices = FUELS.flatMap((fuel) => {
    const seen = base.filter((r) => priceOf(r, fuel));
    const says = seen.flatMap((r) => priceOf(r, fuel) ?? []);
    // One picture's guess isn't enough to add a fuel that no picture shows the name of.
    if (!priceOf(top, fuel) && (doubtful || !seen.some((r) => linked(r, top)))) return [];
    if (says.length === 0 || (says.length === 1 && seen[0].guessedFuels && base.some((r) => !r.guessedFuels))) return [];
    return [voted(says, priceOf(top, fuel) ?? says[0])];
  });
  const cash = FUELS.flatMap((fuel) => {
    const says = base.flatMap((r) => cashOf(r, fuel) ?? []);
    return says.length > 0 && prices.some((p) => p.fuel === fuel) ? [voted(says, cashOf(top, fuel) ?? says[0])] : [];
  });
  return {
    reading: {
      prices: inOrder(prices),
      cash,
      boxes: top.boxes,
      guessedFuels: moved || base.every((r) => r.guessedFuels),
      twoPrices: cash.length === 0 && group.some((r) => r.twoPrices),
      words: [...new Set(group.flatMap((r) => r.words))],
      named: FUELS.filter((f) => group.some((r) => r.named.includes(f))),
    },
    best,
    used,
    agreed,
  };
}

/** Regular can't cost more than premium, whichever pictures the prices came from. */
function inOrder(prices: SignPrice[]): SignPrice[] {
  const grades = prices.filter((p) => p.fuel !== 'diesel' && whole(p));
  const wrong = grades.some((p, i) => i > 0 && p.digits < grades[i - 1].digits);
  return wrong ? prices.map((p) => (p.fuel === 'diesel' ? p : { ...p, digits: '???' })) : prices;
}
