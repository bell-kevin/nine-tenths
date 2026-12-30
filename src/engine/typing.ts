/** What the number pad does to the three digits of each price. A ? is a digit the sign reader left for the person. */
import { FUELS, cashBeside, fromDigits } from './prices.ts';
import type { Fuel, Prices } from './prices.ts';

/** A place for a price: a fuel's card price, or the only one on the sign, and its cash price when it has one too. */
export type Slot = Fuel | `${Fuel}Cash`;
export const cashSlot = (fuel: Fuel) => `${fuel}Cash` as const;
export const CASH_SLOTS: readonly Slot[] = FUELS.map(cashSlot);
/** Every place, in the order a sign with two prices shows them. */
export const SLOTS: readonly Slot[] = FUELS.flatMap((f) => [f, cashSlot(f)]);
export const fuelOf = (slot: Slot) => slot.replace('Cash', '') as Fuel;

export type Typed = Record<Slot, string>;
export const BLANK = Object.fromEntries(SLOTS.map((s) => [s, ''])) as Typed;
export interface Typing {
  typed: Typed;
  /** The price being typed, or null once a photo's last gap is filled. */
  slot: Slot | null;
}

/** "fromPhoto" moves on to the next ? instead of the next empty price, and stops when none are left. */
export function pressDigit(typed: Typed, slot: Slot, key: string, fromPhoto: boolean, slots: readonly Slot[] = FUELS): Typing {
  const before = typed[slot];
  const gap = before.indexOf('?');
  const digits = gap >= 0 ? before.slice(0, gap) + key + before.slice(gap + 1) : before.length === 3 ? key : before + key;
  const next = { ...typed, [slot]: digits };
  if (digits.length < 3 || digits.includes('?')) return { typed: next, slot };
  if (fromPhoto) return { typed: next, slot: slots.find((s) => next[s].includes('?')) ?? null };
  const empty = slots.slice(slots.indexOf(slot) + 1).find((s) => next[s] === '');
  return { typed: next, slot: empty ?? slot };
}

export function eraseDigit(typed: Typed, slot: Slot, slots: readonly Slot[] = FUELS): Typing {
  // A price with a gap goes all at once: half a price from a photo is no use to anyone.
  if (typed[slot].includes('?')) return { typed: { ...typed, [slot]: '' }, slot };
  // With nothing typed here yet, step back to the price before, so a slip is one tap to fix.
  const back = typed[slot] === '' ? [...slots.slice(0, slots.indexOf(slot))].reverse().find((s) => typed[s] !== '') : slot;
  if (!back) return { typed, slot };
  return { typed: { ...typed, [back]: typed[back].slice(0, -1) }, slot: back };
}

export interface Filled {
  /** The card price of each fuel, or the only one. */
  prices: Prices;
  /** The cash prices, for fuels that have both. */
  cash: Prices;
  /** What keeps it from being shared: a price that isn't all there, or a cash price that can't go with its card price. */
  wrong: { slot: Slot; why: 'gap' | 'cash' } | null;
}

/** The prices in what was typed or read. */
export function filled(typed: Partial<Typed>): Filled {
  const read = (slot: Slot) => fromDigits(typed[slot] ?? '') ?? undefined;
  const prices: Prices = {};
  const all: Prices = {};
  for (const fuel of FUELS) {
    const [card, cash] = [read(fuel), read(cashSlot(fuel))];
    if (card !== undefined) prices[fuel] = card;
    if (cash !== undefined) all[fuel] = cash;
  }
  const cash = cashBeside(all, prices);
  const gap = SLOTS.find((s) => (typed[s] ?? '') !== '' && read(s) === undefined);
  const alone = FUELS.find((f) => all[f] !== undefined && cash[f] === undefined);
  return { prices, cash, wrong: gap ? { slot: gap, why: 'gap' } : alone ? { slot: cashSlot(alone), why: 'cash' } : null };
}
