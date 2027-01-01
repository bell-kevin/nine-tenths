import { useState } from 'react';
import { averageFor } from '../engine/averages.ts';
import { endsInNine } from '../engine/islands.ts';
import type { LocalAverage } from '../engine/averages.ts';
import { miles, milesText } from '../engine/geo.ts';
import type { Spot } from '../engine/geo.ts';
import { FUELS, FUEL_NAMES } from '../engine/prices.ts';
import type { Fuel } from '../engine/prices.ts';
import { addressText } from '../engine/stations.ts';
import type { Station } from '../engine/stations.ts';
import { SLOTS, slotFor } from '../engine/typing.ts';
import type { Typed } from '../engine/typing.ts';
import { KEEP_MS } from '../reader/trip.ts';
import type { Snap, Trip, Why } from '../reader/trip.ts';
import { CameraIcon, PicturesIcon } from './Icons.tsx';
import { PriceEntry } from './PriceEntry.tsx';
import { Dot } from './Sign.tsx';
import { SignPicture } from './SignPicture.tsx';
import { StationPicker } from './StationPicker.tsx';
import { boxTime, whenChoices, whenText } from './when.ts';

interface Props {
  trip: Trip;
  sign: Snap;
  /** There are other signs too, and they're all shared together at the end. */
  more: boolean;
  /** The camera again: for this sign, or for the next one. */
  onAgain: () => void;
  onNext: () => void;
  /** Pictures from the phone's gallery. */
  onEarlier: () => void;
  /** The map doesn't have the station, or has it under another name. */
  onMissing: (spot: Spot) => void;
  onRename: (station: Station, name: string) => void;
  onRemove: () => void;
  /** The prices are right. With one sign they go out now; with more, back to the list. */
  onDone: (station: Station, typed: Typed) => void;
}

/** A sign is read from across the street. Only a picture from farther off is worth a word. */
const NEXT_TO_IT = 0.1;
const FAILED: Record<Why, string> = {
  loading: 'The sign reader didn’t load. Check your signal and take another picture, or type the prices.',
  picture: 'That picture won’t open here. Take another one, or type the prices.',
  reading: 'This phone couldn’t read the picture. You can type the prices instead.',
};

/** One sign: its picture, the prices read from it, and the station it belongs to. */
export function SignCheck({ trip, sign, more, onAgain, onNext, onEarlier, onMissing, onRename, onRemove, onDone }: Props) {
  const [choosing, setChoosing] = useState(false);
  const { file, text, reading } = trip.shown(sign);
  const second = trip.shownNitro(sign);

  const cameraRow = (
    <div className="again">
      {!sign.earlier && (
        <button type="button" className="quiet" onClick={onAgain}>
          <CameraIcon /> Same sign again
        </button>
      )}
      {!more &&
        (sign.earlier ? (
          <button type="button" className="quiet" onClick={onEarlier}>
            <PicturesIcon /> More pictures
          </button>
        ) : (
          <button type="button" className="quiet" onClick={onNext}>
            <CameraIcon /> Next sign
          </button>
        ))}
      <button type="button" className="quiet" onClick={onRemove}>
        Remove
      </button>
    </div>
  );

  if (trip.old(sign)) {
    return (
      <div className="post">
        <h2 className="photo-title">That one is too old</h2>
        <SignPicture file={file} text={null} boxes={null} />
        <p>It was taken {whenText(sign.at)}. Gas prices change, so only pictures from the last {KEEP_MS / 86_400_000} days can be shared.</p>
        {cameraRow}
      </div>
    );
  }

  if (trip.busy(sign)) {
    const read = sign.shots.filter((s) => s.text || s.failed).length;
    return (
      <div className="post">
        <h2 className="photo-title">Reading the sign…</h2>
        <SignPicture file={file} text={null} boxes={null} />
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
  /** The places that have something in them. Which ones those are can depend on the station. */
  const places = SLOTS.filter((s) => given[s]);
  const found = places.length > 0;
  /** With both of a Maverik sign's prices here, a fuel that has only the one with Nitro. */
  const hidden = FUELS.some((f) => given[f]) && FUELS.find((f) => !given[f] && given[slotFor(f, 'nitro')]);
  const needs = trip.needs(sign);
  const twice = needs === 'twice';
  const agreed = trip.together(sign)?.agreed ?? true;
  const guessed = reading?.guessedFuels ?? false;
  const failed = sign.shots.find((s) => s.failed)?.failed;
  const doubt = sign.checked || choosing ? null : trip.doubt(sign);
  const away = fix && station ? miles(fix, station) : 0;
  const pointed = sign.shots.some((s) => s.sign);
  const tappable = !found && reading !== null && file !== null && !pointed;
  const twoPrices = reading?.twoPrices ?? false;
  const caution = found && !sign.checked && (guessed || !agreed || twoPrices || doubt !== null);
  const help = !found
    ? !reading && failed
      ? FAILED[failed]
      : pointed
        ? 'No prices could be read there either. Type them here.'
        : 'No prices could be read from that one.'
    : sign.checked
      ? undefined
      : guessed
        ? 'The fuel names were hard to read. Is each price under the right one?'
        : !agreed
          ? second
            ? 'The lower prices went in as the ones with Nitro. Is that right?'
            : 'The pictures didn’t all say the same. Is this what’s on the sign?'
          : twoPrices
            ? 'This sign shows two prices for a fuel. Are these the ones everyone pays with a card?'
            : hidden
              ? `The normal price of ${FUEL_NAMES[hidden].toLowerCase()} couldn’t be read. Tap it to type it, if you can see it.`
              : 'Same as the sign? Tap a price to change it.';

  return (
    <div className="post">
      {station ? (
        <header className="station-head">
          <h2>{station.name}</h2>
          <p>
            {away >= NEXT_TO_IT && `${milesText(away)} from where it was taken`}
            {away >= NEXT_TO_IT && addressText(station) && <Dot />}
            {addressText(station)}{' '}
            {!known && (
              <button type="button" className="link" onClick={() => setChoosing(true)}>
                Another station?
              </button>
            )}
          </p>
          {sign.earlier && !sign.undated && <p className="facts">Taken {whenText(sign.at)}</p>}
        </header>
      ) : (
        <StationPicker trip={trip} sign={sign} onPicked={() => setChoosing(false)} onMissing={onMissing} />
      )}
      {twice && <p className="hint over">Another sign here already has this station, with different prices. Pick another station, or remove one of them.</p>}

      {doubt && station && (
        <p className="hint over">
          {'brand' in doubt ? `This sign says ${doubt.brand}, not ${station.name}.` : `This picture was taken ${milesText(doubt.miles)} from this station.`} Is it the right one?{' '}
          <button type="button" className="link" onClick={() => setChoosing(true)}>
            Pick another station
          </button>
          {'brand' in doubt && (
            <>
              {' '}
              <Dot />{' '}
              <button type="button" className="link" onClick={() => onRename(station, doubt.brand)}>
                It’s {doubt.brand} now
              </button>
            </>
          )}
        </p>
      )}
      {needs === 'newer' && <p className="hint">Another picture here shows this station later on, so only that one goes out.</p>}
      {sign.undated && <When onSet={(at) => trip.date(sign.id, at)} />}

      {tappable && (
        <p className="hint">
          <strong>Tap the sign in the picture</strong> to look closer there, or type the prices.
        </p>
      )}
      {second ? (
        <div className="turns">
          <SignPicture file={file} text={text} boxes={reading?.boxes ?? null} />
          <SignPicture {...second} />
        </div>
      ) : (
        <SignPicture file={file} text={text} boxes={reading?.boxes ?? null} onPoint={tappable ? (at) => trip.lookAt(sign.id, at) : undefined} />
      )}
      <PriceEntry
        key={places.join()}
        given={found ? given : undefined}
        start="regular"
        averages={averages}
        nine={endsInNine(near?.state ?? '')}
        farAway={false}
        deal={trip.deal(sign)}
        whichOne={trip.unlit(sign)}
        help={help}
        caution={caution}
        later={more}
        blocked={!station ? 'Pick the station first' : sign.undated ? 'Say when it was first' : undefined}
        onPost={(_, typed) => station && onDone(station, typed)}
      />
      {cameraRow}
    </div>
  );
}

/** For a picture that doesn't say when it was taken. The price goes out with this time, so the page doesn't guess it. */
function When({ onSet }: { onSet: (at: number) => void }) {
  const [now] = useState(() => Date.now());
  const [exact, setExact] = useState(false);
  const [text, setText] = useState('');
  const at = text ? new Date(text).getTime() : NaN;
  const fits = at <= now + 60_000 && at >= now - KEEP_MS;
  if (!exact) {
    return (
      <section className="when" aria-labelledby="when">
        <strong id="when">When was it taken?</strong>
        <span className="small">The picture doesn’t say, and prices go out with the time of the picture.</span>
        <div className="when-choices">
          {whenChoices(now).map((c) => (
            <button key={c.name} type="button" className="when-choice" onClick={() => onSet(c.at)}>
              {c.name}
            </button>
          ))}
          <button type="button" className="when-choice" onClick={() => setExact(true)}>
            Another time
          </button>
        </div>
      </section>
    );
  }
  return (
    <section className="when">
      <label>
        <strong>When was it taken?</strong>
        <span className="small">The picture doesn’t say, and prices go out with the time of the picture.</span>
        <input type="datetime-local" value={text} min={boxTime(now - KEEP_MS)} max={boxTime(now)} onChange={(e) => setText(e.target.value)} />
      </label>
      {text !== '' && !fits && <p className="small over">{at > now ? 'That’s still to come.' : `Only pictures from the last ${KEEP_MS / 86_400_000} days can be shared.`}</p>}
      <button type="button" className="big second" disabled={!fits} onClick={() => onSet(at)}>
        That’s when
      </button>
    </section>
  );
}
