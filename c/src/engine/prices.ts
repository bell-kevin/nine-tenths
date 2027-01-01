/**
 * Gas prices. In the United States nearly every sign ends in nine tenths of a
 * cent, so people type three digits (2 8 9) and mean $2.899. Prices are kept as
 * whole tenths of a cent, 2899, so there's never a rounding surprise.
 */

/** What nearly every station sells. */
export const COMMON = ['regular', 'midgrade', 'premium', 'diesel'] as const;
/** And gas without ethanol, for boats, mowers and old cars. Few stations have it, under many names, and it always costs more than regular. */
export const FREE = 'ethanolfree';
export const FUELS = [...COMMON, FREE] as const;
export type Fuel = (typeof FUELS)[number];
/** In twos, so a row of four breaks evenly when there's no room for it. */
export const FUEL_PAIRS: Fuel[][] = [['regular', 'midgrade'], ['premium', 'diesel']];
export type Prices = Partial<Record<Fuel, number>>;

export const FUEL_NAMES: Record<Fuel, string> = {
  regular: 'Regular',
  midgrade: 'Midgrade',
  premium: 'Premium',
  diesel: 'Diesel',
  ethanolfree: 'Ethanol-free',
};

/** In the middle of a sentence. */
export const fuelWord = (fuel: Fuel) => (fuel === FREE ? 'ethanol-free gas' : FUEL_NAMES[fuel].toLowerCase());

/** Outside these, it's a slip or a prank anywhere in the country. */
export const LOWEST = 500;
export const HIGHEST = 14999;

export const isPrice = (tenths: unknown): tenths is number =>
  typeof tenths === 'number' && Number.isInteger(tenths) && tenths >= LOWEST && tenths <= HIGHEST;

/**
 * A lower price that isn't for everyone: for paying with cash, or with Nitro, Maverik's own card. The normal price is
 * the one that stations are compared by.
 */
export const DEALS = ['cash', 'nitro'] as const;
export type Deal = (typeof DEALS)[number];
/** "$2.79 with cash". */
export const DEAL_TEXT: Record<Deal, string> = { cash: 'with cash', nitro: 'with Nitro card' };

/** What one sign says: the normal prices, and the lower ones where it has those. */
export interface SignPrices {
  prices: Prices;
  cash: Prices;
  /** The sign takes turns, so somebody can have seen only these. */
  nitro: Prices;
}

/** A lower price further under the normal one than this is something else, or a slip. */
const LOWEST_DEAL = 0.7;
export const isUnder = (less: number, more: number) => less < more && less >= more * LOWEST_DEAL;

/** The cash prices that make sense beside the card prices: for a fuel that has one, and lower. */
export function cashBeside(cash: Prices, card: Prices): Prices {
  const out: Prices = {};
  for (const fuel of FUELS) {
    const [less, more] = [cash[fuel], card[fuel]];
    if (isPrice(less) && more !== undefined && isUnder(less, more)) out[fuel] = less;
  }
  return out;
}

/** 2899 becomes ["2.89", "9"], for a big number with a small raised nine. 7700 has none: ["7.70", ""]. */
export function signText(tenths: number): [string, string] {
  const text = (tenths / 1000).toFixed(3);
  return [text.slice(0, -1), text.slice(-1).replace('0', '')];
}

/** For screen readers and sentences: "$2.89". */
export const plainPrice = (tenths: number) => `$${(Math.floor(tenths / 10) / 100).toFixed(2)}`;

/** Three typed digits to a price: "289" is 2899. */
export function fromDigits(digits: string): number | null {
  if (!/^\d{3}$/.test(digits)) return null;
  const tenths = Number(digits) * 10 + 9;
  return isPrice(tenths) ? tenths : null;
}

export const toDigits = (tenths: number) => String(Math.floor(tenths / 10)).padStart(3, '0');

/** How a price sits against an average, in whole cents: -8 is eight cents under. */
export const centsFrom = (tenths: number, average: number) => Math.round((tenths - average) / 10);

/** "8¢ under the average", "right at the average". "day" is for an average that isn't this week's: "8¢ under the Dec 21 average". */
export function againstAverage(tenths: number, average: number, day = ''): string {
  const cents = centsFrom(tenths, average);
  const which = day ? `the ${day} average` : 'the average';
  if (Math.abs(cents) < 2) return `right at ${which}`;
  const size = Math.abs(cents) >= 100 ? `$${(Math.abs(cents) / 100).toFixed(2)}` : `${Math.abs(cents)}¢`;
  return `${size} ${cents < 0 ? 'under' : 'over'} ${which}`;
}

/** "just now", "12 min ago", "3 hours ago", "2 days ago". */
export function ageText(seconds: number): string {
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  if (minutes < 2) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}
