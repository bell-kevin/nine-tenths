import { FREE, FUEL_NAMES, FUEL_PAIRS } from '../engine/prices.ts';
import type { Fuel } from '../engine/prices.ts';

/** "free": a station around here has gas without ethanol. Everywhere else it would only be in the way. */
export function FuelTabs({ fuel, free, onPick }: { fuel: Fuel; free: boolean; onPick: (fuel: Fuel) => void }) {
  return (
    <div className="tabs" role="radiogroup" aria-label="Fuel">
      {[...FUEL_PAIRS, ...(free || fuel === FREE ? [[FREE] as Fuel[]] : [])].map((pair) => (
        <div key={pair[0]} className={pair.length > 1 ? 'two' : 'two alone'}>
          {pair.map((f) => (
            <button key={f} type="button" role="radio" aria-checked={f === fuel} className="tab" onClick={() => onPick(f)}>
              {FUEL_NAMES[f]}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
