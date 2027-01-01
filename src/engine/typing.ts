/** What the number pad does to the three digits of each price. A ? is a digit the sign reader left for the person. */
import { COMMON, DEALS, FUELS, fromDigits, isUnder } from './prices.ts';
import type { Deal, Fuel, SignPrices } from './prices.ts';

/** A place for a price: a fuel's normal price, which is the only one on most signs, and what it costs with cash or with Nitro. */
export type Slot = Fuel | `${Fuel}Cash` | `${Fuel}Nitro`;
const ENDS = { cash: 'Cash', nitro: 'Nitro' } as const;
export const slotFor = (fuel: Fuel, deal: Deal | null): Slot => (deal ? `${fuel}${ENDS[deal]}` : fuel);
export const dealOf = (slot: Slot): Deal | null => DEALS.find((d) => slot.endsWith(ENDS[d])) ?? null;
export const fuelOf = (slot: Slot) => slot.replace(/Cash|Nitro/, '') as Fuel;
/** The places for these fuels' normal prices and these lower ones, in the order a sign with two prices shows them. */
export const slotsWith = (deals: readonly Deal[], fuels: readonly Fuel[] = FUELS): readonly Slot[] => fuels.flatMap((f) => [f, ...deals.map((d) => slotFor(f, d))]);
/** Every place there is. */
export const SLOTS = slotsWith(DEALS);

export type Typed = Record<Slot, string>;
export const BLANK = Object.fromEntries(SLOTS.map((s) => [s, ''])) as Typed;
export interface Typing {
  typed: Typed;
  /** The price being typed, or null once a photo's last gap is filled. */
  slot: Slot | null;
}

/** "fromPhoto" moves on to the next ? instead of the next empty price, and stops when none are left. */
export function pressDigit(typed: Typed, slot: Slot, key: string, fromPhoto: boolean, slots: readonly Slot[] = COMMON): Typing {
  const before = typed[slot];
  const gap = before.indexOf('?');
  const digits = gap >= 0 ? before.slice(0, gap) + key + before.slice(gap + 1) : before.length === 3 ? key : before + key;
  const next = { ...typed, [slot]: digits };
  if (digits.length < 3 || digits.includes('?')) return { typed: next, slot };
  if (fromPhoto) return { typed: next, slot: slots.find((s) => next[s].includes('?')) ?? null };
  // Somebody typing only the lower prices stays with those.
  const only = dealOf(slot) !== null && next[fuelOf(slot)] === '';
  const empty = slots.slice(slots.indexOf(slot) + 1).find((s) => next[s] === '' && (!only || dealOf(s) === dealOf(slot)));
  return { typed: next, slot: empty ?? slot };
}

export function eraseDigit(typed: Typed, slot: Slot, slots: readonly Slot[] = COMMON): Typing {
  // A price with a gap goes all at once: half a price from a photo is no use to anyone.
  if (typed[slot].includes('?')) return { typed: { ...typed, [slot]: '' }, slot };
  // With nothing typed here yet, step back to the price before, so a slip is one tap to fix.
  const back = typed[slot] === '' ? [...slots.slice(0, slots.indexOf(slot))].reverse().find((s) => typed[s] !== '') : slot;
  if (!back) return { typed, slot };
  return { typed: { ...typed, [back]: typed[back].slice(0, -1) }, slot: back };
}

export interface Filled extends SignPrices {
  /** What keeps it from being shared: a price that isn't all there, or a lower one that can't go with the normal one. */
  wrong: { slot: Slot; why: 'gap' | 'alone' | 'over' } | null;
}

/** The prices were put in the wrong places: what stands for the normal ones are the lower ones, or the other way round. */
export function swapped(typed: Typed, deal: Deal): Typed {
  const next = { ...typed };
  for (const fuel of FUELS) [next[fuel], next[slotFor(fuel, deal)]] = [typed[slotFor(fuel, deal)], typed[fuel]];
  return next;
}

/** The prices in what was typed or read. */
export function filled(typed: Partial<Typed>): Filled {
  const out: Filled = { prices: {}, cash: {}, nitro: {}, wrong: null };
  const gap = SLOTS.find((s) => (typed[s] ?? '') !== '' && fromDigits(typed[s] ?? '') === null);
  if (gap) out.wrong = { slot: gap, why: 'gap' };
  for (const fuel of FUELS) {
    const price = fromDigits(typed[fuel] ?? '');
    if (price !== null) out.prices[fuel] = price;
    for (const deal of DEALS) {
      const slot = slotFor(fuel, deal);
      const less = fromDigits(typed[slot] ?? '');
      if (less === null) continue;
      if (price === null ? deal === 'nitro' : isUnder(less, price)) out[deal][fuel] = less;
      else out.wrong ??= { slot, why: price === null ? 'alone' : 'over' };
    }
  }
  return out;
}
