import { useEffect, useState } from 'react';
import { FUELS, FUEL_NAMES, FUEL_PAIRS, againstAverage, plainPrice } from '../engine/prices.ts';
import type { Fuel, Prices } from '../engine/prices.ts';
import type { LocalAverage } from '../engine/averages.ts';
import { BLANK, CASH_SLOTS, SLOTS, cashSlot, eraseDigit, filled, fuelOf, pressDigit } from '../engine/typing.ts';
import type { Slot, Typed } from '../engine/typing.ts';
import { isOdd } from '../engine/trust.ts';
import { EraseIcon } from './Icons.tsx';

interface Props {
  /** Digits read from a photo, with ? for the ones to fill in. */
  given?: Partial<Typed>;
  start: Fuel;
  averages: Partial<Record<Fuel, LocalAverage | null>>;
  /** Signs here end in nine tenths of a cent. */
  nine: boolean;
  farAway: boolean;
  /** What to say when there's nothing to warn about. */
  help?: string;
  /** True when "help" is something to check before sharing. */
  caution?: boolean;
  /** Why it can't be shared yet, when that isn't about the prices. */
  blocked?: string;
  /** One of several signs: these prices are only checked now, and shared with the others later. */
  later?: boolean;
  /** "cash" has the cash price of each fuel that has both; "prices" are then the card ones. */
  onPost: (prices: Prices, cash: Prices, typed: Typed) => void;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

/** Three taps per price: the point and the nine tenths fill themselves in, and the next fuel comes up. */
export function PriceEntry({ given, start, averages, nine, farAway, help, caution = false, blocked, later = false, onPost }: Props) {
  const [typed, setTyped] = useState<Typed>({ ...BLANK, ...given });
  const unsure = SLOTS.find((s) => typed[s].includes('?'));
  const [slot, setSlot] = useState<Slot | null>(() => (given ? (SLOTS.find((s) => given[s]?.includes('?')) ?? null) : start));
  /** Most stations have one price for everyone, so the cash prices only show up when they're wanted. */
  const [cashToo, setCashToo] = useState(() => CASH_SLOTS.some((s) => given?.[s]));
  const slots = cashToo ? SLOTS : FUELS;

  const press = (key: string) => {
    if (!slot) return;
    const next = pressDigit(typed, slot, key, given !== undefined, slots);
    setTyped(next.typed);
    setSlot(next.slot);
  };
  const erase = () => {
    if (!slot) return;
    const next = eraseDigit(typed, slot, slots);
    setTyped(next.typed);
    setSlot(next.slot);
  };
  const toggleCash = () => {
    if (cashToo) {
      setTyped({ ...typed, ...Object.fromEntries(CASH_SLOTS.map((s) => [s, ''])) });
      if (slot) setSlot(fuelOf(slot));
    } else {
      // Pressed right after a price is done, it's about that price, though the next fuel has already come up.
      const last = [...FUELS].reverse().find((f) => typed[f].length === 3);
      const about = slot && typed[slot] !== '' ? fuelOf(slot) : (last ?? null);
      setSlot(about ? cashSlot(about) : slot);
    }
    setCashToo(!cashToo);
  };

  const { prices, cash, wrong } = filled(typed);
  const warnings: string[] = [];
  for (const f of FUELS) {
    const [tenths, average] = [prices[f], averages[f]];
    if (tenths !== undefined && average && isOdd(tenths, average.tenths)) warnings.push(`${FUEL_NAMES[f]} ${plainPrice(tenths)} is ${againstAverage(tenths, average.tenths)}.`);
  }
  const count = Object.keys(prices).length + Object.keys(cash).length;
  const complete = count > 0 && !wrong;
  const ready = complete && !blocked;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') erase();
      else if (e.key === 'Enter' && ready && !(e.target instanceof HTMLButtonElement)) onPost(prices, cash, typed);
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
          {pair.map((f) => (
            <div key={f} className="entry-fuel">
              <Entry name={FUEL_NAMES[f]} nine={nine} digits={typed[f]} on={f === slot} onPick={() => setSlot(f)} />
              {cashToo && <Entry name="Cash" label={`${FUEL_NAMES[f]} with cash`} nine={nine} digits={typed[cashSlot(f)]} on={cashSlot(f) === slot} onPick={() => setSlot(cashSlot(f))} />}
            </div>
          ))}
          </div>
        ))}
      </div>

      <p className="entry-help" aria-live="polite">
        {unsure ? (
          <span>
            Fill in the <strong>?</strong> for {nameOf(unsure)} from the picture, or erase that price.
          </span>
        ) : wrong?.why === 'cash' ? (
          <span className="over">
            {prices[fuelOf(wrong.slot)] === undefined ? `Type the card price of ${FUEL_NAMES[fuelOf(wrong.slot)].toLowerCase()} too.` : `The cash price of ${FUEL_NAMES[fuelOf(wrong.slot)].toLowerCase()} has to be a little under the card price.`}
          </span>
        ) : slot && CASH_SLOTS.includes(slot) && typed[slot] === '' ? (
          <span>
            Now the <strong>cash</strong> price of {FUEL_NAMES[fuelOf(slot)].toLowerCase()}.
          </span>
        ) : warnings.length > 0 ? (
          <span className="over">{warnings[0]} Is that what the sign says?</span>
        ) : caution ? (
          <span className="over">{help}</span>
        ) : (
          help || compare || 'Type the three big digits on the sign. Skip any you can’t see.'
        )}
      </p>

      {slot && (
        <div className="keys">
          {KEYS.map((k) => (
            <button key={k} type="button" className="key" onClick={() => press(k)}>
              {k}
            </button>
          ))}
          <button type="button" className="key key-cash" aria-pressed={cashToo} aria-label="Cash prices too" onClick={toggleCash}>
            Cash
          </button>
          <button type="button" className="key" onClick={() => press('0')}>
            0
          </button>
          <button type="button" className="key" onClick={erase} aria-label="Erase">
            <EraseIcon />
          </button>
        </div>
      )}

      <button type="button" className="big wide" disabled={!ready} onClick={() => onPost(prices, cash, typed)}>
        {blocked && complete ? blocked : later ? 'Looks right' : warnings.length > 0 || caution ? (count > 1 ? `Yes, share ${count} prices` : 'Yes, share it') : count > 1 ? `Share ${count} prices` : 'Share price'}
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

const nameOf = (slot: Slot) => `${FUEL_NAMES[fuelOf(slot)].toLowerCase()}${CASH_SLOTS.includes(slot) ? ' with cash' : ''}`;

/** One price: the three digits so far, with the point and the nine already there. */
function Entry({ name, label, nine, digits, on, onPick }: { name: string; label?: string; nine: boolean; digits: string; on: boolean; onPick: () => void }) {
  const shown = digits.padEnd(3, '-');
  return (
    <button type="button" role="radio" aria-checked={on} aria-label={label && `${label} ${shown[0]}.${shown.slice(1)}`} className={`entry${label ? ' entry-cash' : ''}${digits.includes('?') ? ' entry-unsure' : ''}`} onClick={onPick}>
      <span className="fuel-name">{name}</span>
      <span className={`entry-digits ${digits ? '' : 'entry-blank'}`}>
        {shown[0]}.{shown.slice(1)}
        {nine && <span className="sign-nine">9</span>}
      </span>
    </button>
  );
}
