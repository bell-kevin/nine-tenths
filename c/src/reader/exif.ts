/**
 * What a picture says about itself: when it was taken, and where. Cameras write
 * this into the file (Exif). It's read here on the phone and nothing else in it
 * is looked at.
 *
 * Android takes the place out of a picture before a website gets it: the fields
 * are still there, but filled with zeros. That's told apart from a picture that
 * never had a place, so the person hears the real reason.
 */
import type { Spot } from '../engine/geo.ts';

export interface Taken {
  /** Milliseconds, or null when the picture doesn't say. */
  at: number | null;
  /** "accuracy" is how far off it can be, in miles. */
  place: (Spot & { accuracy: number }) | null;
  /** The phone took the place out before handing the picture over. */
  hidden: boolean;
}

const NOTHING: Taken = { at: null, place: null, hidden: false };
const METRES_IN_MILE = 1609.344;
/** What a phone outdoors usually manages, for a picture that doesn't say. */
const USUAL_ACCURACY = 0.02;
/** A place this rough only says which town to look in. */
const ROUGH_ACCURACY = 1;
const MINUTE = 60_000;
/** The clock's own offset is a multiple of this in every time zone. */
const QUARTER = 15 * MINUTE;
/** A location older than this, compared with the picture, was from farther back on the road. */
const STALE = 2 * MINUTE;

const EXIF_PART = 0x8769;
const GPS_PART = 0x8825;

type Value = string | number[];

class Tags {
  private view: DataView;
  private little: boolean;
  constructor(bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.little = this.view.getUint16(0) === 0x4949;
  }
  private u16 = (at: number) => this.view.getUint16(at, this.little);
  private u32 = (at: number) => this.view.getUint32(at, this.little);

  /** One table of tags: text as text, numbers and fractions as numbers. */
  part(at: number): Map<number, Value> {
    const found = new Map<number, Value>();
    if (at <= 0 || at + 2 > this.view.byteLength) return found;
    const count = this.u16(at);
    for (let i = 0; i < count; i++) {
      const entry = at + 2 + i * 12;
      if (entry + 12 > this.view.byteLength) break;
      const value = this.value(this.u16(entry + 2), this.u32(entry + 4), entry + 8);
      if (value !== null) found.set(this.u16(entry), value);
    }
    return found;
  }
  first = () => this.part(this.u32(4));

  private value(type: number, count: number, here: number): Value | null {
    const size = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 10: 8 }[type];
    if (!size || count > 1000) return null;
    const from = size * count > 4 ? this.u32(here) : here;
    if (from + size * count > this.view.byteLength) return null;
    const each = Array.from({ length: count }, (_, i) => from + i * size);
    if (type === 2) return String.fromCharCode(...each.map((p) => this.view.getUint8(p))).replace(/\0.*$/s, '').trim();
    if (type === 3) return each.map(this.u16);
    if (type === 4) return each.map(this.u32);
    // A fraction out of nothing is what's left of a place that was taken out.
    if (type === 5 || type === 10) return each.map((p) => (this.u32(p + 4) === 0 ? NaN : this.u32(p) / this.u32(p + 4)));
    return each.map((p) => this.view.getUint8(p));
  }
}

/** Where the tags start: in a JPEG in its own labeled part, in other kinds wherever the tags' first eight bytes turn up. */
function tagsIn(bytes: Uint8Array): Uint8Array | null {
  const starts = (at: number) => (bytes[at] === 0x49 && bytes[at + 1] === 0x49 && bytes[at + 2] === 0x2a && bytes[at + 3] === 0) || (bytes[at] === 0x4d && bytes[at + 1] === 0x4d && bytes[at + 2] === 0 && bytes[at + 3] === 0x2a);
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    for (let at = 2; at + 4 < bytes.length && bytes[at] === 0xff; ) {
      const length = bytes[at + 2] * 256 + bytes[at + 3];
      // "Exif", two zeros, then the tags.
      if (bytes[at + 1] === 0xe1 && bytes[at + 4] === 0x45 && bytes[at + 5] === 0x78 && starts(at + 10)) return bytes.subarray(at + 10, at + 2 + length);
      if (bytes[at + 1] === 0xda) return null;
      at += 2 + length;
    }
    return null;
  }
  for (let at = 0; at + 8 < bytes.length; at++) {
    if (starts(at) && (bytes[at] === 0x49 ? bytes[at + 4] === 8 && bytes[at + 5] + bytes[at + 6] + bytes[at + 7] === 0 : bytes[at + 7] === 8 && bytes[at + 4] + bytes[at + 5] + bytes[at + 6] === 0)) return bytes.subarray(at);
  }
  return null;
}

/** "2026:12:29 17:02:11" as if it were in UTC. */
function clock(text: Value | undefined): number | null {
  const m = typeof text === 'string' && /^(\d{4})[:-](\d\d)[:-](\d\d)[ T](\d\d):(\d\d):(\d\d)/.exec(text);
  if (!m) return null;
  const [year, month, day, hour, minute, second] = m.slice(1).map(Number);
  return year < 2000 || month < 1 || month > 12 || day < 1 || day > 31 ? null : Date.UTC(year, month - 1, day, hour, minute, second);
}

function offsetOf(text: Value | undefined): number | null {
  const m = typeof text === 'string' && /^([+-])(\d\d):(\d\d)$/.exec(text);
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * MINUTE : null;
}

/** The same time on this phone's own clock, for a picture that doesn't name its time zone. */
const here = (utc: number) => {
  const d = new Date(utc);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()).getTime();
};

const degrees = (value: Value | undefined, ref: Value | undefined, negative: string): number => {
  if (!Array.isArray(value) || value.length !== 3) return NaN;
  const size = value[0] + value[1] / 60 + value[2] / 3600;
  return ref === negative ? -size : size;
};

export function readTaken(bytes: Uint8Array): Taken {
  try {
    const start = tagsIn(bytes);
    if (!start) return NOTHING;
    const tags = new Tags(start);
    const first = tags.first();
    const part = (tag: number) => tags.part((first.get(tag) as number[] | undefined)?.[0] ?? 0);
    const [exif, gps] = [part(EXIF_PART), part(GPS_PART)];

    // The satellites' own clock is in UTC, but some phones write their local time there instead.
    const day = gps.get(29);
    const time = gps.get(7);
    const heard = typeof day === 'string' && Array.isArray(time) && time.every(Number.isFinite) && time.length === 3 ? clock(`${day} 00:00:00`) : null;
    const satellite = heard === null ? null : heard + ((time as number[])[0] * 60 + (time as number[])[1]) * MINUTE + (time as number[])[2] * 1000;

    const written = clock(exif.get(0x9003)) ?? clock(exif.get(0x9004));
    const zone = offsetOf(exif.get(0x9011)) ?? offsetOf(exif.get(0x9012)) ?? offsetOf(exif.get(0x9010));
    const apart = written !== null && satellite !== null ? written - satellite : null;
    const lag = apart === null ? null : apart - Math.round(apart / QUARTER) * QUARTER;
    const at = written === null ? null : zone !== null ? written - zone : here(written);

    const lat = degrees(gps.get(2), gps.get(1), 'S');
    const lng = degrees(gps.get(4), gps.get(3), 'W');
    const real = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0);
    if (!real) return { at, place: null, hidden: gps.has(2) || gps.has(4) };
    const off = (gps.get(31) as number[] | undefined)?.[0];
    let accuracy = off !== undefined && Number.isFinite(off) && off > 0 ? off / METRES_IN_MILE : USUAL_ACCURACY;
    // Written well before the picture, so it's from farther back on the road.
    if (lag !== null && Math.abs(lag) > STALE) accuracy = Math.max(accuracy, ROUGH_ACCURACY);
    return { at, place: { lat, lng, accuracy }, hidden: false };
  } catch {
    // A damaged file. The person can still say when and where.
    return NOTHING;
  }
}

/** Reads it from a file. The tags of a JPEG are at its start; other kinds can have them anywhere. */
export async function takenOf(file: Blob): Promise<Taken> {
  try {
    const start = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
    const jpeg = start[0] === 0xff && start[1] === 0xd8;
    return readTaken(jpeg || file.size <= start.length ? start : new Uint8Array(await file.arrayBuffer()));
  } catch {
    return NOTHING;
  }
}
