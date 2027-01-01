/**
 * Maverik's signs take turns between two prices. Under CREDIT is the one everyone
 * pays. Under NITRO is a lower one, for people who pay with Maverik's own Nitro
 * card, which takes the money from their checking account. The first is the
 * station's price here, and the second is only ever shown beside it.
 */
import type { OpenPrice } from './open.ts';
import type { Report } from './post.ts';
import { DEAL_TEXT, ageText, isUnder, plainPrice } from './prices.ts';
import type { Fuel } from './prices.ts';
import type { Station } from './stations.ts';
import { FRESH, OLDER, judge } from './trust.ts';
import type { Shown } from './trust.ts';

/** Where the map's "Maverick" is a Maverik with a slip in its name. Farther east there are others by that name. */
const WEST = new Set(['AZ', 'CA', 'CO', 'ID', 'MT', 'NE', 'NM', 'NV', 'OR', 'SD', 'UT', 'WA', 'WY']);
export const isMaverik = ({ name, state }: Pick<Station, 'name' | 'state'>) => /\bmaverik\b/i.test(name) || (/\bmaverick\b/i.test(name) && WEST.has(state));

export interface NitroPrice {
  tenths: number;
  at: number;
}
/** By station. */
export type NitroPrices = Map<string, Partial<Record<Fuel, NitroPrice>>>;

/** The price with Nitro to show for a fuel: one that people or a camera saw lately, and that can go with the normal price. */
export function nitroFor(reports: Report[], open: OpenPrice | undefined, normal: Shown | null, fuel: Fuel, usual: number | null, now: number): NitroPrice | null {
  const said = judge(reports, fuel, normal?.tenths ?? usual);
  const fits = ({ tenths, at }: NitroPrice) => now - at <= OLDER && (!normal || (isUnder(tenths, normal.tenths) && Math.abs(normal.at - at) <= FRESH));
  const seen = [
    ...(said && !said.odd ? [{ tenths: said.tenths, at: said.at }] : []),
    // A camera works it out from the normal price, so it only goes with that one.
    ...(open?.nitro !== undefined && open.tenths === normal?.tenths ? [{ tenths: open.nitro, at: open.at }] : []),
  ].filter(fits);
  return seen.sort((a, b) => b.at - a.at)[0] ?? null;
}

/** "$2.80 with Nitro card", with when it was seen if the normal price doesn't say that already. */
export const nitroText = (nitro: NitroPrice, normal: Shown | null, now: number): string =>
  `${plainPrice(nitro.tenths)} ${DEAL_TEXT.nitro}${normal && Math.abs(normal.at - nitro.at) < 3600 ? '' : `, ${ageText(now - nitro.at)}`}`;
