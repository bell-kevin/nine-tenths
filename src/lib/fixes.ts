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
const NEXT_FIX_MS = 1500;
/** Farther off than this, it can't tell one station from the next. Phones do this when "precise location" is off. */
export const ROUGH = 0.5;
/** Without a fresh location, one this old still says which town to look in. */
const SAME_AREA_MS = 300_000;
/** At one a second, a quarter of an hour. */
const MOST_KEPT = 900;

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
  private drive = false;
  private refused = false;

  /**
   * Starts listening, for someone who has already said yes. Others are asked later: with the phone's own camera
   * app after the picture, with the camera on this page once it's running. A drive goes on until stop().
   */
  async start(drive = false) {
    this.stop();
    this.drive = drive;
    try {
      const allowed = await navigator.permissions.query({ name: 'geolocation' });
      if (allowed.state === 'granted') this.listen();
    } catch {
      // This browser can't say; ask later instead.
    }
  }

  /** Listens now, which asks the person if they haven't been asked yet. */
  listen() {
    if (this.watching !== null || !('geolocation' in navigator)) return;
    this.watching = navigator.geolocation.watchPosition(
      (p) => {
        this.fixes.push(toFix(p));
        if (this.fixes.length > MOST_KEPT) this.fixes.shift();
      },
      (error) => {
        this.refused = error.code === error.PERMISSION_DENIED;
      },
      { enableHighAccuracy: true, maximumAge: 5000 },
    );
  }

  stop() {
    if (this.watching !== null) navigator.geolocation.clearWatch(this.watching);
    this.watching = null;
  }

  /** The newest location heard, while it's still worth something. */
  latest(): Fix | null {
    const fix = this.fixes.at(-1);
    return fix && fix.accuracy <= ROUGH && Date.now() - fix.at < CLOSE_ENOUGH_MS ? fix : null;
  }

  /** One picture needs one location. A drive needs them until it's over. */
  private rest() {
    if (!this.drive) this.stop();
  }

  /** The location for a picture taken at this time, asking for it now if none was heard. Null when the phone won't say. */
  async at(time: number): Promise<Fix | null> {
    // In a moving car the next location can be closer to the picture than the last one.
    if (this.drive && this.watching !== null) await new Promise((r) => setTimeout(r, NEXT_FIX_MS));
    const heard = closestInTime(this.fixes, time);
    if (heard) {
      this.rest();
      return heard;
    }
    if (!('geolocation' in navigator) || this.refused) return null;
    return new Promise((done) => {
      navigator.geolocation.getCurrentPosition(
        (p) => {
          this.rest();
          done(toFix(p));
        },
        () => {
          this.rest();
          const old = closestInTime(this.fixes, time, SAME_AREA_MS);
          done(old && { ...old, accuracy: Math.max(old.accuracy, 1) });
        },
        { enableHighAccuracy: true, timeout: PATIENCE_MS, maximumAge: 5000 },
      );
    });
  }
}
