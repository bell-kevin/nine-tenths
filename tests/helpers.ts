import type { Report } from '../src/engine/post.ts';
import type { Prices } from '../src/engine/prices.ts';

export const NOW = 1_800_000_000;
export const HOUR = 3600;

let count = 0;
/** A report that has already been checked, a number of hours old. */
export function report(hoursAgo: number, prices: Prices, more: Partial<Report> = {}): Report {
  count++;
  return { station: 'n1', prices, at: NOW - hoursAgo * HOUR, key: `key${count}`, id: `id${String(count).padStart(4, '0')}`, cell: '9q8y', ...more };
}
