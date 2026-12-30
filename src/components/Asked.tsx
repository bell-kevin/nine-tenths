import type { From, Spot } from '../engine/geo.ts';
import { Away } from './Away.tsx';

export interface Ask {
  station: string;
  /** Null for a name hardly any station has: that one isn't repeated to strangers, so they say what they see. */
  name: string | null;
  spot: Spot;
  distance: number;
}

/** Stations one person added. A second one says whether they're there. */
export function Asked({ list, from, onYes, onNo, onLook }: { list: Ask[]; from: Pick<From, 'is' | 'exact'>; onYes: (ask: Ask) => void; onNo: (ask: Ask) => void; onLook: (ask: Ask) => void }) {
  return (
    <section className="hint forgotten" aria-labelledby="asked">
      <h2 id="asked">{list.length === 1 ? 'Is this station there?' : 'Are these stations there?'}</h2>
      <p>One person added {list.length === 1 ? 'it' : 'them'}. Everyone sees {list.length === 1 ? 'it' : 'one'} once a second person agrees.</p>
      {list.map((ask) => (
        <div key={ask.station} className="forgotten-one">
          <p>
            <strong>{ask.name ?? 'A station'}</strong>, <Away distance={ask.distance} from={from} />{' '}
            <button type="button" className="link" onClick={() => onLook(ask)}>
              See where
            </button>
          </p>
          <div className="forgotten-choice">
            {ask.name ? (
              <button type="button" className="big second" onClick={() => onYes(ask)} aria-label={`Yes, ${ask.name} is there`}>
                Yes
              </button>
            ) : (
              <button type="button" className="big second" onClick={() => onLook(ask)}>
                Name it
              </button>
            )}
            <button type="button" className="big second" onClick={() => onNo(ask)} aria-label={`No, ${ask.name ?? 'that station'} isn’t there`}>
              No
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}
