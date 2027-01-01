import { FUEL_NAMES, FUEL_PAIRS } from '../engine/prices.ts';
import type { Fuel } from '../engine/prices.ts';

export function FuelTabs({ fuel, onPick }: { fuel: Fuel; onPick: (fuel: Fuel) => void }) {
  return (
    <div className="tabs" role="radiogroup" aria-label="Fuel">
      {FUEL_PAIRS.map((pair) => (
        <div key={pair[0]} className="two">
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
