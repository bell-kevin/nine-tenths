/** Fetches the prices read from road cameras. Missing, late or broken, the app works the same without them. */
import { readOpenPrices } from '../engine/open.ts';
import type { OpenPrices } from '../engine/open.ts';

const ADDRESS = (import.meta.env.VITE_OPEN_PRICES as string | undefined) ?? 'https://raw.githubusercontent.com/bell-kevin/nine-tenths/camera-data/prices.json';

/** Some networks never answer instead of saying no. */
const PATIENCE_MS = 20000;
const PAUSE_MS = 3000;

/** The prices, or null when they can't be had. One failed try can be a weak signal, so that takes two. */
export const loadOpenPrices = async (): Promise<OpenPrices | null> => (await ask()) ?? (await new Promise((r) => setTimeout(r, PAUSE_MS)).then(ask));

async function ask(): Promise<OpenPrices | null> {
  try {
    const res = await fetch(ADDRESS, { referrerPolicy: 'no-referrer', credentials: 'omit', signal: AbortSignal.timeout?.(PATIENCE_MS) });
    if (res.status === 404) return new Map();
    return res.ok ? readOpenPrices(await res.json()) : null;
  } catch {
    return null;
  }
}
