/**
 * Where the phone was when a picture was taken. Someone in a moving car is a
 * block farther on by the time they press "Use photo", so while the camera is
 * open this keeps every location the phone reports, and picks the one closest
 * in time to the picture.
 */
import type { Spot } from '../engine/geo.ts';

export interface Fix extends Spot {
  /** Milliseconds, the phone's own clock. */
  at: number;
  /** How far off it can be, in miles. */
  accuracy: number;
}

const METRES_IN_MILE = 1609.344;
const CLOSE_ENOUGH_MS = 20000;
const PATIENCE_MS = 15000;

/** The location closest in time to the picture, as long as it's close at all. */
export function closestInTime(fixes: Fix[], time: number, within = CLOSE_ENOUGH_MS): Fix | null {
  let best: Fix | null = null;
  for (const fix of fixes) if (!best || Math.abs(fix.at - time) < Math.abs(best.at - time)) best = fix;
  return best && Math.abs(best.at - time) <= within ? best : null;
}

const toFix = (p: GeolocationPosition): Fix => ({
  lat: p.coords.latitude,
  lng: p.coords.longitude,
  accuracy: p.coords.accuracy / METRES_IN_MILE,
  at: p.timestamp,
});

export class Fixes {
  private fixes: Fix[] = [];
  private watching: number | null = null;

  /** Starts listening, but only for someone who has already said yes: the question would cover the camera. */
  async start() {
    this.stop();
    this.fixes = [];
    try {
      const allowed = await navigator.permissions.query({ name: 'geolocation' });
      if (allowed.state !== 'granted') return;
      this.watching = navigator.geolocation.watchPosition(
        (p) => this.fixes.push(toFix(p)),
        () => {},
        { enableHighAccuracy: true, maximumAge: 5000 },
      );
    } catch {
      // This browser can't say; ask after the picture instead.
    }
  }

  stop() {
    if (this.watching !== null) navigator.geolocation.clearWatch(this.watching);
    this.watching = null;
  }

  /** The location for a picture taken at this time, asking for it now if none was heard. Null when the phone won't say. */
  async at(time: number): Promise<Fix | null> {
    const heard = closestInTime(this.fixes, time);
    if (heard) {
      this.stop();
      return heard;
    }
    if (!('geolocation' in navigator)) return null;
    return new Promise((done) => {
      navigator.geolocation.getCurrentPosition(
        (p) => {
          this.stop();
          done(toFix(p));
        },
        () => {
          this.stop();
          done(null);
        },
        { enableHighAccuracy: true, timeout: PATIENCE_MS, maximumAge: 5000 },
      );
    });
  }
}
