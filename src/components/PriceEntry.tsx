import { useEffect, useState } from 'react';
import { FUELS, FUEL_NAMES, FUEL_PAIRS, againstAverage, fromDigits, plainPrice } from '../engine/prices.ts';
import type { Fuel, Prices } from '../engine/prices.ts';
import type { LocalAverage } from '../engine/averages.ts';
import { pressDigit, eraseDigit } from '../engine/typing.ts';
import type { Typed } from '../engine/typing.ts';
import { isOdd } from '../engine/trust.ts';
import { EraseIcon } from './Icons.tsx';

interface Props {
  /** Digits read from a photo, with ? for the ones to fill in. */
  given?: Partial<Typed>;
  start: Fuel;
  averages: Partial<Record<Fuel, LocalAverage | null>>;
  farAway: boolean;
  /** What to say when there's nothing to warn about. */
  help?: string;
  /** True when "help" is something to check before sharing. */
  caution?: boolean;
  /** Why it can't be shared yet, when that isn't about the prices. */
  blocked?: string;
  /** One of several signs: these prices are only checked now, and shared with the others later. */
  later?: boolean;
  onPost: (prices: Prices, typed: Typed) => void;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
const NOTHING: Typed = { regular: '', midgrade: '', premium: '', diesel: '' };

/** Three taps per price: the point and the nine tenths fill themselves in, and the next fuel comes up. */
export function PriceEntry({ given, start, averages, farAway, help, caution = false, blocked, later = false, onPost }: Props) {
  const [typed, setTyped] = useState<Typed>({ ...NOTHING, ...given });
  const unsure = FUELS.find((f) => typed[f].includes('?'));
  const [fuel, setFuel] = useState<Fuel | null>(() => (given ? (FUELS.find((f) => given[f]?.includes('?')) ?? null) : start));

  const press = (key: string) => {
    if (!fuel) return;
    const next = pressDigit(typed, fuel, key, given !== undefined);
    setTyped(next.typed);
    setFuel(next.fuel);
  };
  const erase = () => {
    if (!fuel) return;
    const next = eraseDigit(typed, fuel);
    setTyped(next.typed);
    setFuel(next.fuel);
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
  const ready = count > 0 && !unfinished && !blocked;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') erase();
      else if (e.key === 'Enter' && ready && !(e.target instanceof HTMLButtonElement)) onPost(prices, typed);
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  const last = [...FUELS].reverse().find((f) => prices[f] != null);
  const compare = last && averages[last] ? `${FUEL_NAMES[last]} is ${againstAverage(prices[last] as number, averages[last].tenths)}.` : '';

  return (
    <>
      <div className="entries" role="radiogroup" aria-label="Which price are you typing?">
        {FUEL_PAIRS.map((pair) => (
          <div key={pair[0]} className="two">
          {pair.map((f) => {
            const digits = typed[f].padEnd(3, '-');
            return (
              <button
                key={f}
                type="button"
                role="radio"
                aria-checked={f === fuel}
                className={typed[f].includes('?') ? 'entry entry-unsure' : 'entry'}
                onClick={() => setFuel(f)}
              >
                <span className="fuel-name">{FUEL_NAMES[f]}</span>
                <span className={`entry-digits ${typed[f] ? '' : 'entry-blank'}`}>
                  {digits[0]}.{digits.slice(1)}
                  <span className="sign-nine">9</span>
                </span>
              </button>
            );
          })}
          </div>
        ))}
      </div>

      <p className="entry-help" aria-live="polite">
        {unsure ? (
          <span>
            Fill in the <strong>?</strong> for {FUEL_NAMES[unsure].toLowerCase()} from the picture, or erase that price.
          </span>
        ) : warnings.length > 0 ? (
          <span className="over">{warnings[0]} Is that what the sign says?</span>
        ) : caution ? (
          <span className="over">{help}</span>
        ) : (
          help || compare || 'Type the three big digits on the sign. Skip any you can’t see.'
        )}
      </p>

      {fuel && (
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
      )}

      <button type="button" className="big wide" disabled={!ready} onClick={() => onPost(prices, typed)}>
        {blocked && count > 0 && !unfinished ? blocked : later ? 'Looks right' : warnings.length > 0 || caution ? (count > 1 ? `Yes, share ${count} prices` : 'Yes, share it') : count > 1 ? `Share ${count} prices` : 'Share price'}
      </button>
      {!later && (
        <p className="small center">
          {farAway && 'You’re not near this station right now, so share only what you saw there today. '}
          Goes out in public: this station, the prices and the time. Nothing about you.
        </p>
      )}
    </>
  );
}
