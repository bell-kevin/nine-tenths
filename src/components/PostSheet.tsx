import { endsInNine } from '../engine/islands.ts';
import { isMaverik } from '../engine/nitro.ts';
import type { Fuel, SignPrices } from '../engine/prices.ts';
import type { LocalAverage } from '../engine/averages.ts';
import { addressText } from '../engine/stations.ts';
import type { Station } from '../engine/stations.ts';
import { CameraIcon, PicturesIcon } from './Icons.tsx';
import { PriceEntry } from './PriceEntry.tsx';

interface Props {
  station: Station;
  start: Fuel;
  averages: Partial<Record<Fuel, LocalAverage | null>>;
  /** True when this phone is known to be miles away from the station. */
  farAway: boolean;
  /** With a picture from the phone's gallery instead, or with the camera. */
  onSaved: () => void;
  onCamera: () => void;
  onPost: (given: SignPrices) => void;
}

/** Prices typed by hand, or read from a picture of the sign. */
export function PostSheet({ station, start, averages, farAway, onSaved, onCamera, onPost }: Props) {
  return (
    <div className="post">
      <header className="station-head">
        <h2>{station.name}</h2>
        <p>{addressText(station)}</p>
      </header>
      <div className="ways">
        <button type="button" className="big second" onClick={onSaved}>
          <PicturesIcon /> Upload the sign
        </button>
        <button type="button" className="big second" onClick={onCamera}>
          <CameraIcon /> Snap the sign
        </button>
      </div>
      <p className="ways-or">or type the prices</p>
      <PriceEntry start={start} averages={averages} nine={endsInNine(station.state)} farAway={farAway} deal={isMaverik(station) ? 'nitro' : 'cash'} free={station.ethanolfree} onPost={onPost} />
    </div>
  );
}
