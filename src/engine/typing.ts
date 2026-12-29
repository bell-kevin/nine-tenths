/** What the number pad does to the three digits of each fuel. A ? is a digit the sign reader left for the person. */
import { FUELS } from './prices.ts';
import type { Fuel } from './prices.ts';

export type Typed = Record<Fuel, string>;
export interface Typing {
  typed: Typed;
  /** The fuel being typed, or null once a photo's last gap is filled. */
  fuel: Fuel | null;
}

/** "fromPhoto" moves on to the next ? instead of the next empty fuel, and stops when none are left. */
export function pressDigit(typed: Typed, fuel: Fuel, key: string, fromPhoto: boolean): Typing {
  const before = typed[fuel];
  const gap = before.indexOf('?');
  const digits = gap >= 0 ? before.slice(0, gap) + key + before.slice(gap + 1) : before.length === 3 ? key : before + key;
  const next = { ...typed, [fuel]: digits };
  if (digits.length < 3 || digits.includes('?')) return { typed: next, fuel };
  if (fromPhoto) return { typed: next, fuel: FUELS.find((f) => next[f].includes('?')) ?? null };
  const empty = FUELS.slice(FUELS.indexOf(fuel) + 1).find((f) => next[f] === '');
  return { typed: next, fuel: empty ?? fuel };
}

export function eraseDigit(typed: Typed, fuel: Fuel): Typing {
  // A price with a gap goes all at once: half a price from a photo is no use to anyone.
  if (typed[fuel].includes('?')) return { typed: { ...typed, [fuel]: '' }, fuel };
  // With nothing typed here yet, step back to the fuel before, so a slip is one tap to fix.
  const back = typed[fuel] === '' ? [...FUELS.slice(0, FUELS.indexOf(fuel))].reverse().find((f) => typed[f] !== '') : fuel;
  if (!back) return { typed, fuel };
  return { typed: { ...typed, [back]: typed[back].slice(0, -1) }, fuel: back };
}
