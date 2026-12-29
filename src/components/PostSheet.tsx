import type { Fuel, Prices } from '../engine/prices.ts';
import type { LocalAverage } from '../engine/averages.ts';
import { addressText } from '../engine/stations.ts';
import type { Station } from '../engine/stations.ts';
import { PriceEntry } from './PriceEntry.tsx';

interface Props {
  station: Station;
  start: Fuel;
  averages: Partial<Record<Fuel, LocalAverage | null>>;
  /** True when this phone is known to be miles away from the station. */
  farAway: boolean;
  onPost: (prices: Prices) => void;
}

/** Typing prices by hand. */
export function PostSheet({ station, start, averages, farAway, onPost }: Props) {
  return (
    <div className="post">
      <header className="station-head">
        <h2>{station.name}</h2>
        <p>{addressText(station)}</p>
      </header>
      <PriceEntry start={start} averages={averages} farAway={farAway} onPost={onPost} />
    </div>
  );
}
