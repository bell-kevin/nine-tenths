import { DEAL_TEXT, FUELS, FUEL_NAMES, ageText, plainPrice } from '../engine/prices.ts';
import { addressText } from '../engine/stations.ts';
import type { Station } from '../engine/stations.ts';
import type { Mine } from '../net/board.ts';
import { Dot } from './Sign.tsx';

/** Prices from before this page made sure that they get out. The person says whether they're still worth sharing. */
export function Forgotten({ list, now, onShare, onRemove }: { list: { station: Station; mine: Mine }[]; now: number; onShare: (station: Station) => void; onRemove: (station: Station) => void }) {
  return (
    <section className="hint forgotten" aria-labelledby="forgotten">
      <h2 id="forgotten">{list.length === 1 ? 'A price of yours never got out' : `Prices at ${list.length} stations never got out`}</h2>
      <p>Only this phone shows {list.length === 1 ? 'it' : 'them'}. Right station and still worth sharing?</p>
      {list.map(({ station, mine }) => (
        <div key={station.id} className="forgotten-one">
          <p>
            <strong>{station.name}</strong>
            {addressText(station) && <Dot />}
            {addressText(station)}
          </p>
          <p>
            {FUELS.filter((f) => mine.prices[f] !== undefined)
              .map((f) => `${FUEL_NAMES[f]} ${plainPrice(mine.prices[f] as number)}${mine.cash?.[f] ? ` (${plainPrice(mine.cash[f])} ${DEAL_TEXT.cash})` : ''}`)
              .join(', ')}
            <Dot />
            {ageText(now - mine.at)}
          </p>
          <div className="forgotten-choice">
            <button type="button" className="big second" onClick={() => onShare(station)} aria-label={`Share the price at ${station.name}`}>
              Share
            </button>
            <button type="button" className="big second" onClick={() => onRemove(station)} aria-label={`Remove the price at ${station.name}`}>
              Remove
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}
