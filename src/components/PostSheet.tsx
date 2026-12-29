import { useEffect, useState } from 'react';
import { FUELS, FUEL_NAMES, againstAverage, fromDigits, plainPrice } from '../engine/prices.ts';
import type { Fuel, Prices } from '../engine/prices.ts';
import type { LocalAverage } from '../engine/averages.ts';
import { addressText } from '../engine/stations.ts';
import type { Station } from '../engine/stations.ts';
import { isOdd } from '../engine/trust.ts';
import { EraseIcon } from './Icons.tsx';

interface Props {
  station: Station;
  start: Fuel;
  averages: Partial<Record<Fuel, LocalAverage | null>>;
  /** True when this phone is known to be miles away from the station. */
  farAway: boolean;
  onPost: (prices: Prices) => void;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

/** Three taps per price: the point and the nine tenths fill themselves in, and the next fuel comes up. */
export function PostSheet({ station, start, averages, farAway, onPost }: Props) {
  const [typed, setTyped] = useState<Record<Fuel, string>>({ regular: '', midgrade: '', premium: '', diesel: '' });
  const [fuel, setFuel] = useState<Fuel>(start);

  const press = (key: string) => {
    const digits = typed[fuel].length === 3 ? key : typed[fuel] + key;
    setTyped({ ...typed, [fuel]: digits });
    if (digits.length === 3) {
      const next = FUELS.slice(FUELS.indexOf(fuel) + 1).find((f) => typed[f] === '');
      if (next) setFuel(next);
    }
  };
  const erase = () => {
    // With nothing typed here yet, step back to the fuel before, so a slip is one tap to fix.
    const back = typed[fuel] === '' ? [...FUELS.slice(0, FUELS.indexOf(fuel))].reverse().find((f) => typed[f] !== '') : fuel;
    if (!back) return;
    setFuel(back);
    setTyped({ ...typed, [back]: typed[back].slice(0, -1) });
  };

  const prices: Prices = {};
  let unfinished = false;
  const warnings: string[] = [];
  for (const f of FUELS) {
    if (typed[f] === '') continue;
    const tenths = fromDigits(typed[f]);
    if (tenths === null) {
      unfinished = true;
      continue;
    }
    prices[f] = tenths;
    const average = averages[f];
    if (average && isOdd(tenths, average.tenths)) warnings.push(`${FUEL_NAMES[f]} ${plainPrice(tenths)} is ${againstAverage(tenths, average.tenths)}.`);
  }
  const count = Object.keys(prices).length;
  const ready = count > 0 && !unfinished;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') erase();
      else if (e.key === 'Enter' && ready && !(e.target instanceof HTMLButtonElement)) onPost(prices);
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  const last = [...FUELS].reverse().find((f) => prices[f] != null);
  const compare = last && averages[last] ? `${FUEL_NAMES[last]} is ${againstAverage(prices[last] as number, averages[last].tenths)}.` : '';

  return (
    <div className="post">
      <header className="station-head">
        <h2>{station.name}</h2>
        <p>{addressText(station)}</p>
      </header>

      <div className="holder">
        <div className="entries" role="radiogroup" aria-label="Which price are you typing?">
          {FUELS.map((f) => {
            const digits = typed[f].padEnd(3, '-');
            return (
              <button key={f} type="button" role="radio" aria-checked={f === fuel} className="entry" onClick={() => setFuel(f)}>
                <span className="fuel-name">{FUEL_NAMES[f]}</span>
                <span className={`entry-digits ${typed[f] ? '' : 'entry-blank'}`}>
                  {digits[0]}.{digits.slice(1)}
                  <span className="sign-nine">9</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <p className="entry-help" aria-live="polite">
        {warnings.length > 0 ? (
          <span className="over">{warnings[0]} Is that what the sign says?</span>
        ) : (
          compare || 'Type the three big digits on the sign. Skip any you can’t see.'
        )}
      </p>

      <div className="keys">
        {KEYS.map((k) => (
          <button key={k} type="button" className="key" onClick={() => press(k)}>
            {k}
          </button>
        ))}
        <span />
        <button type="button" className="key" onClick={() => press('0')}>
          0
        </button>
        <button type="button" className="key" onClick={erase} aria-label="Erase">
          <EraseIcon />
        </button>
      </div>

      <button type="button" className="big wide" disabled={!ready} onClick={() => onPost(prices)}>
        {warnings.length > 0 ? 'Yes, share it' : count > 1 ? `Share ${count} prices` : 'Share price'}
      </button>
      <p className="small center">
        {farAway && 'You’re not near this station right now, so share only what you saw there today. '}
        Goes out in public: this station, the prices and the time. Nothing about you.
      </p>
    </div>
  );
}
