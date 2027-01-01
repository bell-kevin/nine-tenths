/**
 * Asks the phone where it is. Its first answer is quick and often rough, so this
 * listens a little longer and passes on every better one, then lets the GPS rest.
 */
import { miles } from '../engine/geo.ts';
import type { Me } from '../engine/geo.ts';

const METRES_IN_MILE = 1609.344;
/** About 50 metres. It hardly gets better indoors, and nothing here needs more. */
const GOOD = 0.03;
const SETTLE_MS = 12_000;
const PATIENCE_MS = 12_000;
/** A phone can say it doesn't know where it is a moment before it does. */
const SECOND_THOUGHT_MS = 3_000;

const toMe = ({ coords }: GeolocationPosition): Me => ({ lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy / METRES_IN_MILE, at: Date.now() });

/** A rougher answer only counts when the person can't still be where the better one said. */
export const isBetter = (had: Me | null, next: Me) => !had || next.accuracy <= had.accuracy || miles(had, next) > had.accuracy + next.accuracy;

interface Ears {
  onFix: (me: Me) => void;
  /** Done listening. "error" is why, when the phone had no answer at all. */
  onEnd: (error: GeolocationPositionError | null) => void;
  /** Keeps quiet until the answer is as good as it gets, for someone who is already on the map. */
  hold?: boolean;
}

/** Returns what stops it, or null when it's done already. */
export function findMe({ onFix, onEnd, hold = false }: Ears, phone: Pick<Geolocation, 'watchPosition' | 'clearWatch'> = navigator.geolocation): (() => void) | null {
  let best: Me | null = null;
  let over = false;
  let watch: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const end = (error: GeolocationPositionError | null) => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    if (watch !== null) phone.clearWatch(watch);
    if (hold && best) onFix(best);
    onEnd(best ? null : error);
  };
  watch = phone.watchPosition(
    (p) => {
      const next = toMe(p);
      if (over || !isBetter(best, next)) return;
      if (!best) {
        clearTimeout(timer);
        timer = setTimeout(() => end(null), SETTLE_MS);
      }
      best = next;
      if (!hold) onFix(next);
      if (next.accuracy <= GOOD) end(null);
    },
    (error) => {
      if (error.code === error.PERMISSION_DENIED || error.code === error.TIMEOUT) end(error);
      // With an answer in hand, it just keeps listening for a better one.
      else if (!best && !over) {
        clearTimeout(timer);
        timer = setTimeout(() => end(error), SECOND_THOUGHT_MS);
      }
    },
    // Someone in a car is somewhere else a minute later.
    { enableHighAccuracy: true, timeout: PATIENCE_MS, maximumAge: 5000 },
  );
  // Some answers come before watchPosition has said what to call it.
  if (!over) return () => end(null);
  phone.clearWatch(watch);
  return null;
}

/** Where people turn on their exact location. Only Android has the same way there for every browser. */
export const PRECISE_STEPS = /Android/.test(globalThis.navigator?.userAgent ?? '')
  ? 'For the exact spot, hold down this browser’s icon and tap App info, Permissions, Location, Use precise location.'
  : 'For the exact spot, turn on precise location for this browser in your settings.';
