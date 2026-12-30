import { useState } from 'react';
import { averageFor } from '../engine/averages.ts';
import type { LocalAverage } from '../engine/averages.ts';
import { miles, milesText } from '../engine/geo.ts';
import { FUELS } from '../engine/prices.ts';
import type { Fuel, Prices } from '../engine/prices.ts';
import type { Place } from '../engine/search.ts';
import { addressText } from '../engine/stations.ts';
import type { Station } from '../engine/stations.ts';
import type { Typed } from '../engine/typing.ts';
import type { Snap, Trip, Why } from '../reader/trip.ts';
import { CameraIcon } from './Icons.tsx';
import { PriceEntry } from './PriceEntry.tsx';
import { SearchBox } from './SearchBox.tsx';
import { Dot } from './Sign.tsx';
import { SignPicture } from './SignPicture.tsx';

interface Props {
  trip: Trip;
  sign: Snap;
  /** There are other signs too, and they're all shared together at the end. */
  more: boolean;
  /** The camera again: for this sign, or for the next one. */
  onAgain: () => void;
  onNext: () => void;
  onRemove: () => void;
  /** The prices are right. With one sign they go out now; with more, back to the list. */
  onDone: (station: Station, prices: Prices, typed: Typed) => void;
}

const FAILED: Record<Why, string> = {
  loading: 'The sign reader didn’t load. Check your signal and take another picture, or type the prices.',
  picture: 'That picture won’t open here. Take another one, or type the prices.',
  reading: 'This phone couldn’t read the picture. You can type the prices instead.',
};

/** One sign: its picture, the prices read from it, and the station it belongs to. */
export function SignCheck({ trip, sign, more, onAgain, onNext, onRemove, onDone }: Props) {
  const [choosing, setChoosing] = useState(false);
  const { file, text, reading } = trip.shown(sign);

  const cameraRow = (
    <div className="again">
      <button type="button" className="quiet" onClick={onAgain}>
        <CameraIcon /> Same sign again
      </button>
      {!more && (
        <button type="button" className="quiet" onClick={onNext}>
          <CameraIcon /> Next sign
        </button>
      )}
      <button type="button" className="quiet" onClick={onRemove}>
        Remove
      </button>
    </div>
  );

  if (trip.busy(sign)) {
    const read = sign.shots.filter((s) => s.text || s.failed).length;
    return (
      <div className="post">
        <h2 className="photo-title">Reading the sign…</h2>
        <SignPicture file={file} text={null} reading={null} />
        <p className="center" role="status">
          {trip.part > 0 && trip.part < 1
            ? `Getting the sign reader, just this once: ${Math.round(trip.part * 100)}%`
            : read >= sign.shots.length
              ? 'Finding the station…'
              : 'The pictures stay on your phone.'}
        </p>
        {cameraRow}
      </div>
    );
  }

  const { fix, known } = sign;
  const station = choosing ? null : trip.stationOf(sign);
  const { choices } = trip.guess(sign);
  const spot = fix ?? sign.near;
  const near = station ?? (spot ? (choices[0] ?? null) : null);
  const averages = Object.fromEntries(FUELS.map((f) => [f, near ? averageFor(trip.averages, f, near, near.state) : null])) as Record<Fuel, LocalAverage | null>;
  const given = trip.digits(sign);
  const found = Object.values(given).some((d) => d !== '');
  const twice = trip.needs(sign) === 'twice';
  const agreed = trip.together(sign)?.agreed ?? true;
  const guessed = reading?.guessedFuels ?? false;
  const failed = sign.shots.find((s) => s.failed)?.failed;
  const caution = found && !sign.checked && (guessed || !agreed);
  const help = !found
    ? !reading && failed
      ? FAILED[failed]
      : 'No prices could be read from that one. Try again a little closer, or type them here.'
    : sign.checked
      ? undefined
      : guessed
        ? 'The fuel names were hard to read. Is each price under the right one?'
        : !agreed
          ? 'The pictures didn’t all say the same. Is this what’s on the sign?'
          : reading?.cashToo
            ? 'This sign has cash and card prices. These are the card ones.'
            : 'Same as the sign? Tap a price to change it.';

  return (
    <div className="post">
      {station ? (
        <header className="station-head">
          <h2>{station.name}</h2>
          <p>
            {fix && milesText(miles(fix, station))}
            {fix && addressText(station) && <Dot />}
            {addressText(station)}{' '}
            {!known && (
              <button type="button" className="link" onClick={() => setChoosing(true)}>
                Another station?
              </button>
            )}
          </p>
        </header>
      ) : (
        <section className="which" aria-label="Which station is this?">
          <h2 className="photo-title">Which station is this?</h2>
          {!fix && (
            <>
              <p className="small">Your phone didn’t say exactly where this was, so pick the station here.</p>
              <SearchBox near={sign.near} here="" onPick={(p: Place) => void trip.lookNear(sign.id, p)} />
            </>
          )}
          <ul className="choices">
            {choices.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  className="choice"
                  onClick={() => {
                    setChoosing(false);
                    trip.pick(sign.id, s);
                  }}
                >
                  <span className="row-name">{s.name}</span>
                  <span className="row-line">
                    {fix && milesText(miles(fix, s))}
                    {fix && addressText(s) && <Dot />}
                    {addressText(s)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {choices.length === 0 && fix && <p className="hint">No station is on the map around here yet.</p>}
          {fix && (
            <p className="small">
              Not listed?{' '}
              <a href={`https://www.openstreetmap.org/note/new#map=19/${fix.lat.toFixed(4)}/${fix.lng.toFixed(4)}`} target="_blank" rel="noreferrer">
                Tell OpenStreetMap
              </a>{' '}
              and it’ll show up here later.
            </p>
          )}
        </section>
      )}
      {twice && <p className="hint over">Another sign here already has this station, with different prices. Pick another station, or remove one of them.</p>}

      <SignPicture file={file} text={text} reading={reading} />
      <PriceEntry
        given={found ? given : undefined}
        start="regular"
        averages={averages}
        farAway={false}
        help={help}
        caution={caution}
        later={more}
        blocked={station ? undefined : 'Pick the station first'}
        onPost={(prices, typed) => station && onDone(station, prices, typed)}
      />
      {cameraRow}
    </div>
  );
}
