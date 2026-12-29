/** A made-up set of stations around a real map, so the browser test and its pictures never put a pretend price on a real station. */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const SPOT = { latitude: 39.7817, longitude: -89.6501 };
const NAMES = ['Corner Fuel', 'Prairie Gas & Go', 'Fuel Stop', 'Main Street Service', 'Big Oak Truck Stop', 'QuickWay', 'Sunny’s', '', 'Lakeside Gas', 'Fuel Stop', 'Old Road Filling Station', 'Farmers Co-op'];
const STREETS = ['Main St', 'S 6th St', 'E Cook St'];

const rows = NAMES.map((name, i) => {
  const ring = ((i % 5) + 1) * 0.0075;
  const known = i % 3 > 0;
  return [
    `n${1000 + i}`,
    Number((SPOT.latitude + Math.sin(i * 2.4) * ring).toFixed(5)),
    Number((SPOT.longitude + Math.cos(i * 2.4) * ring * 1.2).toFixed(5)),
    name,
    known ? `${100 + i * 37} ${STREETS[i % 3]}` : '',
    known ? 'Springfield' : '~Springfield',
    'IL',
    i % 4 ? 1 : 3,
    i % 4 === 1 ? 'Mo-Su 05:00-23:00' : '',
  ];
});

/** Swaps the real open data in a built site for the made-up town. */
export function moveIn(dist) {
  const data = join(dist, 'data');
  rmSync(data, { recursive: true, force: true });
  const save = (path, value) => writeFileSync(join(data, path), JSON.stringify(value));
  mkdirSync(join(data, 'stations'), { recursive: true });
  mkdirSync(join(data, 'places'), { recursive: true });
  save('stations/79_-180.json', rows);
  save('stations.json', { made: '2026-12-29', count: rows.length, tiles: ['79_-180'] });
  save('places/s.json', [['Springfield', 'MO', 37.195, -93.286], ['Springfield', 'IL', 39.782, -89.65]]);
  save('averages.json', {
    weeks: ['2026-12-14', '2026-12-21'],
    areas: { NUS: { regular: [2.9, 2.87] }, R20: { regular: [2.95, 2.91], midgrade: [3.2, 3.19], premium: [3.6, 3.6], diesel: [3.5, 3.49] } },
  });
}
