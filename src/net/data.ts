/** Loads the open data that ships with the site: stations, averages, towns and ZIP codes. */
import type { Averages } from '../engine/averages.ts';
import type { PlaceRow } from '../engine/search.ts';
import { toStation } from '../engine/stations.ts';
import type { Station, StationRow } from '../engine/stations.ts';

async function load<T>(path: string): Promise<T> {
  const res = await fetch(`./data/${path}`);
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return (await res.json()) as T;
}

/** Remembers what's been loaded, but lets a failed one be tried again. */
function once<T>(load: (key: string) => Promise<T>) {
  const kept = new Map<string, Promise<T>>();
  return (key: string) => {
    let result = kept.get(key);
    if (!result) {
      result = load(key);
      kept.set(key, result);
      result.catch(() => kept.delete(key));
    }
    return result;
  };
}

const summary = once(() => load<{ made: string; count: number; tiles: string[] }>('stations.json').then((s) => ({ ...s, tiles: new Set(s.tiles) })));

const tile = once(async (name: string): Promise<Station[]> => {
  const { tiles } = await summary('');
  if (!tiles.has(name)) return [];
  return (await load<StationRow[]>(`stations/${name}.json`)).map(toStation);
});

/** Which station file each camera's or operator's station is in, by station. The build works it out (see vite.config.ts). */
const openStations = once(() => load<Record<string, string>>('open-stations.json'));
export const loadOpenStations = () => openStations('');

/** The names that several stations have, from the most common down. The build counts them (see vite.config.ts). */
const names = once(() => load<string[]>('names.json'));
export const loadNames = () => names('');

export const loadStations = async (tiles: string[]) => (await Promise.all(tiles.map(tile))).flat();
export const loadSummary = () => summary('');
const averages = once(() => load<Averages>('averages.json'));
export const loadAverages = () => averages('');
export const loadPlaces = once((file: string) => load<PlaceRow[]>(`places/${file}.json`));
