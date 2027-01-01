/**
 * Prices that come from somewhere other than people: read off the sign by a
 * public road camera, or posted openly by whoever runs the station. They arrive in
 * one small file that a workflow keeps up to date (see cameras/README.md).
 */
import { FUELS, isPrice } from './prices.ts';
import type { Fuel } from './prices.ts';
import { isOdd } from './trust.ts';
import type { Shown } from './trust.ts';

export interface OpenSource {
  kind: 'camera' | 'published';
  name: string;
  link: string;
}

export interface OpenPrice {
  tenths: number;
  /** When the picture was taken, or the price was posted. Seconds. */
  at: number;
  /** Don't show it after this. */
  until: number;
  source: OpenSource;
  /** What it is with Nitro, at a Maverik. */
  nitro?: number;
}

export type OpenPrices = Map<string, Partial<Record<Fuel, OpenPrice>>>;

/** Someone standing at the sign beats a camera for this long. After it, whichever saw the sign last. */
const PERSON_FIRST = 6 * 3600;
/** A phone's clock can be a little behind the camera's. */
const CLOCK_SLACK = 600;

const record = (x: unknown): Record<string, unknown> => (typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : {});

/** Reads the file, leaving out anything that isn't as it should be. An odd or newer file reads as empty. */
export function readOpenPrices(file: unknown): OpenPrices {
  const out: OpenPrices = new Map();
  const { v, sources, stations } = record(file);
  if (v !== 1) return out;
  const known = new Map<string, OpenSource>();
  for (const [id, source] of Object.entries(record(sources))) {
    const { kind, name, link } = record(source);
    if ((kind !== 'camera' && kind !== 'published') || typeof name !== 'string') continue;
    known.set(id, { kind, name, link: typeof link === 'string' && link.startsWith('https://') ? link : '' });
  }
  for (const [id, station] of Object.entries(record(stations))) {
    const { source, prices } = record(station);
    const from = typeof source === 'string' ? known.get(source) : undefined;
    if (!from) continue;
    const good: Partial<Record<Fuel, OpenPrice>> = {};
    for (const fuel of FUELS) {
      const { tenths, at, until, nitro } = record(record(prices)[fuel]);
      if (isPrice(tenths) && typeof at === 'number' && typeof until === 'number' && until > at) good[fuel] = { tenths, at, until, source: from, ...(isPrice(nitro) && { nitro }) };
    }
    if (Object.keys(good).length > 0) out.set(id, good);
  }
  return out;
}

/** Puts a person's price and an open one together: which to show, and whether the other disagrees. */
export function withOpen(shown: Shown | null, open: OpenPrice | undefined, usual: number | null, now: number): Shown | null {
  if (!open || now > open.until || open.at > now + CLOCK_SLACK) return shown;
  // A computer that reads something far from normal most likely misread it.
  if (open.source.kind === 'camera' && isOdd(open.tenths, usual)) return shown;
  const asShown: Shown = { tenths: open.tenths, at: open.at, reports: 0, odd: false, rival: null, open: open.source };
  if (!shown || shown.odd) return asShown;
  if (open.at <= shown.at) return shown;
  if (open.at - shown.at > PERSON_FIRST) return asShown;
  if (open.tenths === shown.tenths || shown.rival) return shown;
  return { ...shown, rival: { tenths: open.tenths, at: open.at, open: open.source } };
}

/** "Traffic camera" or "Posted online". */
export const sourceText = (source: OpenSource) => (source.kind === 'camera' ? 'Traffic camera' : 'Posted online');
