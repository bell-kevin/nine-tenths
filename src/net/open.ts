/** Fetches the prices read from road cameras. Missing, late or broken, the app works the same without them. */
import { readOpenPrices } from '../engine/open.ts';
import type { OpenPrices } from '../engine/open.ts';

const ADDRESS = (import.meta.env.VITE_OPEN_PRICES as string | undefined) ?? 'https://raw.githubusercontent.com/bell-kevin/nine-tenths/camera-data/prices.json';

export async function loadOpenPrices(): Promise<OpenPrices | null> {
  try {
    const res = await fetch(ADDRESS, { referrerPolicy: 'no-referrer', credentials: 'omit' });
    if (res.status === 404) return new Map();
    return res.ok ? readOpenPrices(await res.json()) : null;
  } catch {
    return null;
  }
}
