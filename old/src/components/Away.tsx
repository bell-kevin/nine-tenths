import { milesText } from '../engine/geo.ts';
import type { From } from '../engine/geo.ts';

/** A distance that says what it's measured from. */
export function Away({ distance, from }: { distance: number; from: Pick<From, 'is' | 'exact'> }) {
  const text = milesText(distance, from.exact);
  return <>{text === 'right here' ? text : `${text} from ${from.is === 'me' ? 'you' : 'the middle of the map'}`}</>;
}
