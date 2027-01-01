import type { Report } from '../src/engine/post.ts';
import type { Prices } from '../src/engine/prices.ts';
import type { Line } from '../src/reader/ocr.ts';

export const NOW = 1_800_000_000;
export const HOUR = 3600;

let count = 0;
/** A report that has already been checked, a number of hours old. */
export function report(hoursAgo: number, prices: Prices, more: Partial<Report> = {}): Report {
  count++;
  return { station: 'n1', prices, at: NOW - hoursAgo * HOUR, key: `key${count}`, id: `id${String(count).padStart(4, '0')}`, cell: '9q8y', ...more };
}

/** A line of text as the reader would hand it over: its left, middle height, letter height, and letters. "unsure" lists the places of doubtful ones. */
export function line(text: string, left: number, y: number, height: number, unsure: number[] = [], doubt = 0.5): Line {
  const width = text.length * height * 0.6;
  return {
    box: { x: left + width / 2, y, width, height, angle: 0 },
    text,
    characters: [...text].map((c, i) => ({ text: c, sure: unsure.includes(i) ? doubt : 0.99, at: (i + 0.5) / text.length })),
  };
}

/** A sign as the reader would hand it over: the name on top, then a row for each fuel. A ? in a price is a digit the reader could hardly see. */
export function sign(name: string, rows: [fuel: string, price: string][]): Line[] {
  return [
    ...(name ? [line(name, 100, 50, 60)] : []),
    ...rows.flatMap(([fuel, price], i) => {
      const y = 200 + i * 110;
      const unsure = [...price].flatMap((c, at) => (c === '?' ? [at] : []));
      return [...(fuel ? [line(fuel, 100, y, 40)] : []), line(price.replaceAll('?', '0'), 450, y, 80, unsure, 0.4)];
    }),
  ];
}
