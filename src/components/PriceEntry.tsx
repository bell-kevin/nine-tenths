import { useEffect, useState } from 'react';
import { COMMON, DEALS, FREE, FUELS, FUEL_NAMES, FUEL_PAIRS, againstAverage, fuelWord, plainPrice } from '../engine/prices.ts';
import type { Deal, Fuel, SignPrices } from '../engine/prices.ts';
import type { LocalAverage } from '../engine/averages.ts';
import { BLANK, SLOTS, dealOf, eraseDigit, filled, fuelOf, pressDigit, slotFor, slotsWith, swapped } from '../engine/typing.ts';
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
  /** The lower price a station like this one can have besides the normal one. */
  deal: Deal;
  /** This station is known to sell gas without ethanol. */
  free?: boolean;
  /** The picture shows one of a Maverik sign's two prices, and not which. */
  whichOne?: boolean;
  /** What to say when there's nothing to warn about. */
  help?: string;
  /** True when "help" is something to check before sharing. */
  caution?: boolean;
  /** Why it can't be shared yet, when that isn't about the prices. */
  blocked?: string;
  /** One of several signs: these prices are only checked now, and shared with the others later. */
  later?: boolean;
  onPost: (given: SignPrices, typed: Typed) => void;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
/** What to call them: on the key, in a sentence, and the price that goes beside them. */
const WORDS: Record<Deal, { name: string; word: string; normal: string }> = {
  cash: { name: 'Cash', word: 'cash', normal: 'card price' },
  nitro: { name: 'Nitro', word: 'Nitro', normal: 'normal price' },
};

/** Three taps per price: the point and the nine tenths fill themselves in, and the next fuel comes up. */
export function PriceEntry({ given, start, averages, nine, farAway, deal, free = false, whichOne = false, help, caution = false, blocked, later = false, onPost }: Props) {
  const [typed, setTyped] = useState<Typed>({ ...BLANK, ...given });
  const unsure = SLOTS.find((s) => typed[s].includes('?'));
  const [slot, setSlot] = useState<Slot | null>(() => (given ? (SLOTS.find((s) => given[s]?.includes('?')) ?? null) : start));
  /** Most stations have one price for everyone, so the lower ones only show up when they're wanted. */
  const [deals, setDeals] = useState(() => DEALS.filter((d) => FUELS.some((f) => given?.[slotFor(f, d)])));
  const both = deals.includes(deal);
  /** Few stations have gas without ethanol, so its place only shows up when it's wanted, too. */
  const [withFree, setWithFree] = useState(() => free || start === FREE || [FREE, ...DEALS.map((d) => slotFor(FREE, d))].some((s) => given?.[s as Slot]));
  const slots = slotsWith(deals, withFree ? FUELS : COMMON);
  const groups: Fuel[][] = withFree ? [...FUEL_PAIRS, [FREE]] : FUEL_PAIRS;
  /** Which of a Maverik sign's two prices this is, once they've said. */
  const [answer, setAnswer] = useState<'normal' | 'nitro' | null>(null);
  const asking = whichOne && answer === null && !unsure;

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
  const toggleDeal = () => {
    if (both) {
      setTyped({ ...typed, ...Object.fromEntries(FUELS.map((f) => [slotFor(f, deal), ''])) });
      if (slot) setSlot(fuelOf(slot));
      setDeals(deals.filter((d) => d !== deal));
      return;
    }
    // Pressed right after a price is done, it's about that price, though the next fuel has already come up.
    const last = [...FUELS].reverse().find((f) => typed[f].length === 3);
    const about = slot && typed[slot] !== '' ? fuelOf(slot) : (last ?? null);
    // Somebody who saw only the Nitro price presses it first.
    setSlot(about || (slot && deal === 'nitro') ? slotFor(about ?? fuelOf(slot as Slot), deal) : slot);
    setDeals([...deals, deal]);
  };
  const say = (which: 'normal' | 'nitro') => {
    setAnswer(which);
    if (which === 'normal') return;
    setTyped(swapped(typed, which));
    setDeals([...new Set([...deals, which])]);
  };

  const { wrong, ...sign } = filled(typed);
  const { prices } = sign;
  const warnings: string[] = [];
  for (const f of FUELS) {
    const [tenths, average] = [prices[f] ?? sign.nitro[f], averages[f]];
    if (tenths !== undefined && average && isOdd(tenths, average.tenths)) warnings.push(`${FUEL_NAMES[f]} ${plainPrice(tenths)} is ${againstAverage(tenths, average.tenths, average.day)}.`);
  }
  const count = Object.values(sign).reduce((sum, some) => sum + Object.keys(some).length, 0);
  const complete = count > 0 && !wrong;
  const why = blocked ?? (asking ? 'Say which price it is first' : undefined);
  const ready = complete && !why;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') erase();
      else if (e.key === 'Enter' && ready && !(e.target instanceof HTMLButtonElement)) onPost(sign, typed);
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  const last = [...FUELS].reverse().find((f) => prices[f] != null);
  const compare = last && averages[last] ? `${FUEL_NAMES[last]} is ${againstAverage(prices[last] as number, averages[last].tenths, averages[last].day)}.` : '';

  return (
    <>
      <div className="entries" role="radiogroup" aria-label="Which price are you typing?">
        {groups.map((pair) => (
          <div key={pair[0]} className={pair.length > 1 ? 'two' : 'two alone'}>
          {pair.map((f) => (
            <div key={f} className="entry-fuel">
              <Entry name={FUEL_NAMES[f]} nine={nine} digits={typed[f]} on={f === slot} onPick={() => setSlot(f)} />
              {deals.map((d) => (
                <Entry key={d} name={WORDS[d].name} label={`${FUEL_NAMES[f]} with ${WORDS[d].word}`} nine={nine} digits={typed[slotFor(f, d)]} on={slotFor(f, d) === slot} onPick={() => setSlot(slotFor(f, d))} />
              ))}
            </div>
          ))}
          </div>
        ))}
      </div>

      {asking && (
        <section className="when" aria-labelledby="which-one">
          <strong id="which-one">Does the sign say CREDIT or NITRO?</strong>
          <span className="small">Maverik’s signs take turns. CREDIT is the price everyone pays, and NITRO is a lower one for Maverik’s own card.</span>
          <div className="when-choices">
            <button type="button" className="when-choice" onClick={() => say('normal')}>
              Credit, or no word
            </button>
            <button type="button" className="when-choice" onClick={() => say('nitro')}>
              Nitro
            </button>
          </div>
        </section>
      )}

      <p className="entry-help" aria-live="polite">
        {unsure ? (
          <span>
            Fill in the <strong>?</strong> for {nameOf(unsure)} from the picture, or erase that price.
          </span>
        ) : wrong && wrong.why !== 'gap' ? (
          <span className="over">
            {wrong.why === 'alone'
              ? `Type the ${wordsOn(wrong.slot).normal} of ${fuelWord(fuelOf(wrong.slot))} too.`
              : `The ${wordsOn(wrong.slot).word} price of ${fuelWord(fuelOf(wrong.slot))} has to be a little under the ${wordsOn(wrong.slot).normal}.`}
          </span>
        ) : slot && dealOf(slot) && typed[slot] === '' ? (
          <span>
            Now the <strong>{wordsOn(slot).word}</strong> price of {fuelWord(fuelOf(slot))}.
          </span>
        ) : warnings.length > 0 ? (
          <span className="over">{warnings[0]} Is that what the sign says?</span>
        ) : caution ? (
          <span className="over">{help}</span>
        ) : (
          help ||
          compare ||
          (deal === 'nitro' ? 'Type the three big digits under CREDIT. For the ones under NITRO, tap Nitro first.' : 'Type the three big digits on the sign. Skip any you can’t see.')
        )}
      </p>

      {slot && (
        <div className="keys">
          {KEYS.map((k) => (
            <button key={k} type="button" className="key" onClick={() => press(k)}>
              {k}
            </button>
          ))}
          <button type="button" className="key key-cash" aria-pressed={both} aria-label={`${WORDS[deal].name} prices too`} onClick={toggleDeal}>
            {WORDS[deal].name}
          </button>
          <button type="button" className="key" onClick={() => press('0')}>
            0
          </button>
          <button type="button" className="key" onClick={erase} aria-label="Erase">
            <EraseIcon />
          </button>
        </div>
      )}

      <button type="button" className="big wide" disabled={!ready} onClick={() => onPost(sign, typed)}>
        {why && complete ? why : later ? 'Looks right' : warnings.length > 0 || caution ? (count > 1 ? `Yes, share ${count} prices` : 'Yes, share it') : count > 1 ? `Share ${count} prices` : 'Share price'}
      </button>
      {!withFree && (
        <button
          type="button"
          className="link small center"
          onClick={() => {
            setWithFree(true);
            setSlot(FREE);
          }}
        >
          Add an ethanol-free price
        </button>
      )}
      {!later && (
        <p className="small center">
          {farAway && 'You’re not near this station right now, so share only what you saw there today. '}
          Goes out in public: this station, the prices and the time. Nothing about you.
        </p>
      )}
    </>
  );
}

const wordsOn = (slot: Slot) => WORDS[dealOf(slot) ?? 'cash'];
const nameOf = (slot: Slot) => `${fuelWord(fuelOf(slot))}${dealOf(slot) ? ` with ${wordsOn(slot).word}` : ''}`;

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
