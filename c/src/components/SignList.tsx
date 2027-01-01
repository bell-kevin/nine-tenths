import { DEALS, FUELS, FUEL_NAMES } from '../engine/prices.ts';
import { addressText } from '../engine/stations.ts';
import { slotFor } from '../engine/typing.ts';
import type { Needs, Snap, Trip } from '../reader/trip.ts';
import { CameraIcon, CloseIcon, PicturesIcon } from './Icons.tsx';
import { Dot } from './Sign.tsx';
import { SignPicture } from './SignPicture.tsx';
import { whenText } from './when.ts';

interface Props {
  trip: Trip;
  onOpen: (sign: Snap) => void;
  onNext: () => void;
  /** Pictures from the phone's gallery. */
  onEarlier: () => void;
  onShare: () => void;
}

const NOTES: Record<Exclude<Needs, 'wait' | 'nothing' | 'digits'>, string> = {
  old: 'Too old to share. Only the last 3 days count.',
  when: 'When was it taken?',
  newer: 'A later picture here has this station',
  station: 'Which station is it?',
  twice: 'Two signs for one station',
  pay: 'Does it say CREDIT or NITRO?',
  look: 'Are these right?',
};

function noteFor(trip: Trip, sign: Snap, needs: Needs): string {
  if (needs === 'nothing') return '';
  if (needs === 'wait') return sign.shots.every((s) => s.text || s.failed) ? 'Finding the station…' : 'Reading…';
  if (needs === 'digits') return Object.values(trip.digits(sign)).some((d) => d !== '') ? 'Fill in the ?' : 'No prices read. Type them, or remove it.';
  return NOTES[needs];
}

/** A price as it was read, with ? for the digits still to fill in. */
const priceText = (digits = '') => `$${digits[0]}.${digits.slice(1).padEnd(2, '?')}`;

/** Every sign from this drive, to check at a glance and share in one go. */
export function SignList({ trip, onOpen, onNext, onEarlier, onShare }: Props) {
  const signs = trip.signs.map((sign) => ({ sign, needs: trip.needs(sign), station: trip.stationOf(sign) }));
  const ready = signs.filter((s) => s.needs === 'nothing').length;
  const waiting = signs.filter((s) => s.needs === 'wait').length;
  const never = signs.filter((s) => s.needs === 'old' || s.needs === 'newer').length;
  const left = signs.length - ready - waiting - never;

  return (
    <div className="post">
      <h2 className="photo-title">{signs.length} signs. Same as the pictures?</h2>
      <ul className="cards">
        {signs.map(({ sign, needs, station }) => {
          const { file, text, reading } = trip.shown(sign);
          const digits = trip.digits(sign);
          const note = noteFor(trip, sign, needs);
          const name = station?.name ?? (sign.undated ? 'A sign from earlier' : `Sign from ${whenText(sign.at)}`);
          return (
            <li key={sign.id} className={needs === 'nothing' || needs === 'wait' ? 'card' : 'card card-wants'}>
              <button type="button" className="card-open" onClick={() => onOpen(sign)} aria-label={`${name}. ${note || 'Ready to share.'} Open to change it.`}>
                <SignPicture file={file} text={text} boxes={reading?.boxes ?? null} />
                <span className="card-words">
                  <span className="card-name">{name}</span>
                  {station && (
                    <span className="row-line">
                      {!sign.undated && whenText(sign.at)}
                      {!sign.undated && addressText(station) && <Dot />}
                      {addressText(station)}
                    </span>
                  )}
                  <span className="card-prices">
                    {FUELS.filter((f) => [f, ...DEALS.map((d) => slotFor(f, d))].some((s) => digits[s])).map((f) => (
                      <span key={f}>
                        <span>{FUEL_NAMES[f]}</span> {digits[f] && <strong>{priceText(digits[f])}</strong>}
                        {DEALS.map((d) => digits[slotFor(f, d)] && <span key={d}>{priceText(digits[slotFor(f, d)])} {d === 'cash' ? 'cash' : 'Nitro'}</span>)}
                      </span>
                    ))}
                  </span>
                  {note && <span className={needs === 'wait' ? 'row-line' : 'card-note'}>{note}</span>}
                </span>
              </button>
              <button type="button" className="card-remove" onClick={() => trip.remove(sign.id)} aria-label={`Remove ${name}`}>
                <CloseIcon />
              </button>
            </li>
          );
        })}
      </ul>
      {trip.part > 0 && trip.part < 1 && <p className="small center">Getting the sign reader, just this once: {Math.round(trip.part * 100)}%</p>}
      <button type="button" className="big wide" disabled={ready === 0} onClick={onShare}>
        {ready === 0 ? (waiting > 0 ? 'Reading the signs…' : left > 0 ? 'Tap a sign to finish it' : 'Nothing to share') : ready === signs.length ? `Share all ${ready}` : ready === 1 ? 'Share 1 station' : `Share ${ready} stations`}
      </button>
      {ready > 0 && left > 0 && <p className="center">{left === 1 ? 'The other one still needs a look.' : `${left} still need a look.`}</p>}
      <div className="again">
        <button type="button" className="quiet" onClick={onNext}>
          <CameraIcon /> Snap another sign
        </button>
        <button type="button" className="quiet" onClick={onEarlier}>
          <PicturesIcon /> Add pictures
        </button>
      </div>
      <p className="small center">Goes out in public: the stations, the prices and the times. Nothing about you.</p>
    </div>
  );
}
