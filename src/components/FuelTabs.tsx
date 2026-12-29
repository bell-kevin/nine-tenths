import { FUELS, FUEL_NAMES } from '../engine/prices.ts';
import type { Fuel } from '../engine/prices.ts';

export function FuelTabs({ fuel, onPick }: { fuel: Fuel; onPick: (fuel: Fuel) => void }) {
  return (
    <div className="holder">
      <div className="tabs" role="radiogroup" aria-label="Fuel">
        {FUELS.map((f) => (
          <button key={f} type="button" role="radio" aria-checked={f === fuel} className="tab" onClick={() => onPick(f)}>
            {FUEL_NAMES[f]}
          </button>
        ))}
      </div>
    </div>
  );
}
