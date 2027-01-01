/**
 * The places outside the 50 states where people speak English, pay in US dollars
 * and buy gas by the gallon: four US territories, three countries in free
 * association with the United States, and two British territories.
 */
import type { Prices } from './prices.ts';
import { FUELS } from './prices.ts';

interface Island {
  /** What people call it, for a search. The first one is its name. */
  names: string[];
  /** Behind a town's name, where the post office's two letters aren't what people write. */
  short?: string;
  /** Signs there end in nine tenths of a cent, as they do in the states. */
  nine: boolean;
}

export const ISLANDS: Record<string, Island> = {
  AS: { names: ['American Samoa'], nine: false },
  GU: { names: ['Guam'], nine: true },
  MP: { names: ['Northern Mariana Islands', 'Northern Marianas', 'CNMI'], short: 'CNMI', nine: true },
  VI: { names: ['US Virgin Islands', 'Virgin Islands', 'USVI'], short: 'USVI', nine: true },
  FM: { names: ['Micronesia', 'Federated States of Micronesia', 'FSM'], short: 'Micronesia', nine: false },
  MH: { names: ['Marshall Islands', 'RMI'], short: 'Marshall Islands', nine: false },
  PW: { names: ['Palau'], short: 'Palau', nine: false },
  TC: { names: ['Turks and Caicos', 'Turks and Caicos Islands', 'TCI'], short: 'Turks and Caicos', nine: false },
  VG: { names: ['British Virgin Islands', 'BVI'], short: 'BVI', nine: false },
};

export const isIsland = (state: string) => state in ISLANDS;
/** The islands themselves are in the list of towns too, for someone who types just "Guam". */
export const isIslandName = (name: string, state: string) => ISLANDS[state]?.names.includes(name) ?? false;
export const endsInNine = (state: string) => ISLANDS[state]?.nine ?? true;
/** "Springfield, IL", "Road Town, BVI". */
export const stateText = (state: string) => ISLANDS[state]?.short ?? state;

/** Three digits typed or read off a sign stand for $7.709 where signs have the nine, and for $7.70 where they don't. */
export function asSigned(prices: Prices, state: string): Prices {
  if (endsInNine(state)) return prices;
  const out: Prices = {};
  for (const fuel of FUELS) {
    const tenths = prices[fuel];
    if (tenths !== undefined) out[fuel] = Math.floor(tenths / 10) * 10;
  }
  return out;
}
