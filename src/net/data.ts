/** Loads the open data that ships with the site: stations, averages, towns and ZIP codes. */
import type { Averages } from '../engine/averages.ts';
import type { PlaceRow } from '../engine/search.ts';
import { toStation } from '../engine/stations.ts';
import type { Station, StationRow } from '../engine/stations.ts';
import { Files } from './files.ts';

const files = new Files();
/** For whoever shows what's in these files: changes when one of them did. */
export const { subscribe: subscribeData, snapshot: dataVersion } = files;

/** A tab can stay open for days, so when someone comes back to it, the files get another look. */
const LONG_MS = 60 * 60 * 1000;
export function keepDataFresh() {
  let looked = Date.now();
  // Also when a new version of the site takes over: what's on the screen came from the one before.
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('controllerchange', () => void files.recheckAll());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - looked < LONG_MS) return;
    looked = Date.now();
    void files.recheckAll();
  });
}

/** Reads a file and makes something of it, and makes that only once for as long as the file stays the same. */
function made<T, M = T>(make: (file: T) => M) {
  const kept = new Map<string, { text: string; value: M }>();
  return async (path: string): Promise<M> => {
    const text = await files.text(path);
    const before = kept.get(path);
    if (before?.text === text) return before.value;
    const value = make(JSON.parse(text) as T);
    kept.set(path, { text, value });
    return value;
  };
}

const summary = made(({ made, count, tiles }: { made: string; count: number; tiles: string[] }) => ({ made, count, tiles: new Set(tiles) }));
export const loadSummary = () => summary('stations.json');

const stationsIn = made((rows: StationRow[]) => rows.map(toStation));
const tile = async (name: string): Promise<Station[]> => ((await loadSummary()).tiles.has(name) ? stationsIn(`stations/${name}.json`) : []);
export const loadStations = async (tiles: string[]) => (await Promise.all(tiles.map(tile))).flat();

/** Which station file each camera's or operator's station is in, by station. The build works it out (see vite.config.ts). */
const openStations = made((found: Record<string, string>) => found);
export const loadOpenStations = () => openStations('open-stations.json');
/** For when there's a price for a station that isn't in it: the camera may be newer than the list, and the station too. */
export async function recheckOpenStations() {
  if (await files.recheck('open-stations.json')) await files.recheckAll();
}

/** The names that several stations have, from the most common down. The build counts them (see vite.config.ts). */
const names = made((list: string[]) => list);
export const loadNames = () => names('names.json');
const averages = made((all: Averages) => all);
export const loadAverages = () => averages('averages.json');
const places = made((rows: PlaceRow[]) => rows);
export const loadPlaces = (file: string) => places(`places/${file}.json`);
