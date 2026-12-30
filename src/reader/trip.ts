/**
 * The signs photographed on one drive. Each press of the shutter is a sign of
 * its own, with its own pictures, place and time, and nothing goes out until
 * the person has seen the prices and shares them.
 *
 * Pictures from separate presses are only put together when they clearly show
 * the same sign. Two stations on one corner stay two signs.
 */
import { averageFor } from '../engine/averages.ts';
import type { Averages } from '../engine/averages.ts';
import { miles } from '../engine/geo.ts';
import type { Spot } from '../engine/geo.ts';
import { FUELS, fromDigits } from '../engine/prices.ts';
import type { Fuel, Prices } from '../engine/prices.ts';
import type { Station } from '../engine/stations.ts';
import { isOdd } from '../engine/trust.ts';
import type { Typed } from '../engine/typing.ts';
import { whichStation } from '../engine/where.ts';
import { ROUGH } from '../lib/fixes.ts';
import type { Fix } from '../lib/fixes.ts';
import type { PictureText } from './client.ts';
import { readSign } from './signs.ts';
import type { SignReading } from './signs.ts';
import { alike, clash, readTogether } from './together.ts';
import type { Together } from './together.ts';

export type Why = 'loading' | 'picture' | 'reading';

export interface Shot {
  /** Let go once another picture of the same sign turns out better. */
  file: Blob | null;
  text: PictureText | null;
  failed: Why | null;
}

export interface Snap {
  id: number;
  /** When it was taken, in milliseconds. */
  at: number;
  /** undefined while the phone is still working it out, null when it can't or won't say. */
  fix: Fix | null | undefined;
  /** Without a location: where to look for the station instead, such as a town the person typed. */
  near: Spot | null;
  /** The stations around it; undefined until they're loaded. */
  around: Station[] | undefined;
  /** Set when the picture was taken from a station's own page. */
  known: Station | null;
  shots: Shot[];
  /** The station the person picked. */
  picked: Station | null;
  /** What the person typed over the reading. */
  typed: Partial<Typed> | null;
  /** The person looked at it and said it's right. */
  checked: boolean;
  /** The sign these pictures were taken again for, until they've been read and compared. */
  meant: number | null;
  /** They were meant for another sign, but show a different one. */
  apart: boolean;
  /** A station whose price just went out from another sign, so this one is probably next door. */
  not: string | null;
}

/** What a sign needs from the person before it can go out. */
export type Needs = 'wait' | 'station' | 'twice' | 'digits' | 'look' | 'nothing';

/** The parts of the phone a trip uses, so the tests can bring their own. */
export interface Phone {
  read(file: Blob, progress: (part: number) => void): Promise<PictureText>;
  where(time: number): Promise<Fix | null>;
  /** Somewhere to start looking when the phone won't say where it is. */
  middle(): Spot | null;
  stationsNear(spot: Spot): Promise<Station[]>;
}

const SAME_SIGN_MS = 30_000;
const SAME_SIGN_MILES = 0.2;
/** Pictures left unshared this long are thrown away. */
export const KEEP_MS = 24 * 3600 * 1000;

export class Trip {
  snaps: Snap[] = [];
  averages: Averages | null = null;
  /** How much of the sign reader has arrived, from 0 to 1. */
  part = 0;
  version = 0;
  private listeners = new Set<() => void>();
  private last = 0;
  private reading = false;
  private seen = new WeakMap<Snap, { key: string; together: Together | null }>();
  private placed: { version: number; stations: Map<Snap, Station> } | null = null;
  private understood = new WeakMap<PictureText, { key: string; reading: SignReading }>();
  private phone: Phone;
  /** Told about each sign that changed, and each one that's gone, to keep a copy on the phone. */
  private keep: (snap: Snap | null, id: number) => void;

  constructor(phone: Phone, keep: (snap: Snap | null, id: number) => void = () => {}) {
    this.phone = phone;
    this.keep = keep;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  snapshot = () => this.version;
  /** Every sign so far, oldest first. */
  get signs() {
    return this.snaps.filter((s) => s.meant === null);
  }
  find = (id: number) => this.snaps.find((s) => s.id === id) ?? null;

  /** Brings back signs that were never shared, from before the page was closed. */
  bringBack(snaps: Snap[]) {
    for (const snap of snaps) {
      this.snaps.push({ ...snap, fix: snap.fix ?? null, near: snap.near ?? this.phone.middle(), around: snap.known ? [] : undefined });
      if (!snap.known) void this.lookAround(this.snaps[this.snaps.length - 1]);
    }
    this.retry();
  }

  /** There's a signal again: read the pictures that were waiting for the reader itself. */
  retry() {
    for (const snap of this.snaps) {
      for (const shot of snap.shots) if (shot.file && shot.failed === 'loading') shot.failed = null;
      if (snap.around?.length === 0 && !snap.known) void this.lookAround(snap);
    }
    this.changed();
    void this.readOn();
  }

  /** A press of the shutter: one or more pictures of one sign. Give "same" when they're meant to help with a sign that's already here. */
  add(files: Blob[], at: number, { known = null, same = null }: { known?: Station | null; same?: number | null } = {}): number {
    const target = same === null ? null : this.find(same);
    const place = target?.known ?? known;
    const now = Date.now();
    // Different every time, also after the page was closed and opened again.
    this.last = Math.max(this.last + 1, now);
    const snap: Snap = {
      id: this.last,
      // Some phones don't say when a picture was taken.
      at: Math.min(at || now, now),
      fix: place ? null : undefined,
      near: null,
      around: place ? [] : undefined,
      known: place,
      shots: files.map((file): Shot => ({ file, text: null, failed: null })),
      picked: null,
      typed: null,
      checked: false,
      meant: target?.id ?? null,
      apart: false,
      not: null,
    };
    this.snaps.push(snap);
    this.changed();
    void this.readOn();
    if (!place) void this.locate(snap);
    return snap.id;
  }

  remove(id: number) {
    this.snaps = this.snaps.filter((s) => s.id !== id);
    this.keep(null, id);
    this.changed();
  }

  /** The person says which station it is. When another sign here already has that station, they're the same sign. */
  pick(id: number, station: Station | null) {
    const snap = this.find(id);
    if (!snap) return;
    snap.picked = station;
    this.touched(snap);
    const twin = station && this.signs.find((s) => s !== snap && this.stationOf(s)?.id === station.id);
    if (twin) this.join(twin, snap);
  }

  /** The person typed a town, for a picture with no location. */
  async lookNear(id: number, spot: Spot) {
    const snap = this.find(id);
    if (!snap) return;
    snap.near = spot;
    await this.lookAround(snap);
  }

  /** These went out: what's needed to share them, and they leave the list. */
  finish(ids: number[]): { station: Station; prices: Prices; at: number }[] {
    const out = ids.flatMap((id) => {
      const snap = this.find(id);
      const station = snap && this.stationOf(snap);
      return snap && station ? [{ id, station, prices: this.prices(snap), at: snap.at }] : [];
    });
    // A sign that was held back because its station was taken must not get that station now.
    for (const snap of this.snaps) {
      const guess = this.guess(snap).station;
      if (guess && !snap.picked && !ids.includes(snap.id) && out.some((o) => o.station.id === guess.id)) {
        snap.not = guess.id;
        this.touched(snap);
      }
    }
    for (const { id } of out) this.remove(id);
    return out;
  }

  /** The person has seen it, and maybe changed it. */
  check(id: number, typed: Partial<Typed>) {
    const snap = this.find(id);
    if (!snap) return;
    snap.typed = typed;
    snap.checked = true;
    this.touched(snap);
  }

  /** All of a sign's pictures, read as one. Null until the first one is read. */
  together(snap: Snap): Together | null {
    const read = snap.shots.flatMap((s) => (s.text ? [s.text] : []));
    const near = this.nearest(snap);
    const key = `${read.length} ${near?.id ?? ''} ${this.averages !== null}`;
    const before = this.seen.get(snap);
    if (before?.key === key) return before.together;
    const usual = near ? Object.fromEntries(FUELS.map((f) => [f, averageFor(this.averages, f, near, near.state)?.tenths ?? null])) : {};
    const together = read.length === 0 ? null : readTogether(read.map((t) => this.understand(t, near?.id ?? '', usual)));
    this.seen.set(snap, { key, together });
    return together;
  }

  /** The picture to show beside the prices, and what was read in it. */
  shown(snap: Snap): { file: Blob | null; text: PictureText | null; reading: SignReading | null } {
    const together = this.together(snap);
    const read = snap.shots.filter((s) => s.text);
    const shot = together ? read[together.best] : snap.shots[0];
    const reading = together?.reading ?? null;
    if (shot?.file) return { file: shot.file, text: shot.text, reading };
    // The best one was let go before it turned out best. Without its text, all of another one is shown.
    return { file: snap.shots.find((s) => s.file)?.file ?? null, text: null, reading };
  }

  /** Still reading, or still finding out where it was. */
  busy = (snap: Snap): boolean =>
    this.snaps.some((s) => s.meant === snap.id && this.busy(s)) || snap.around === undefined || snap.shots.some((_, i) => this.toRead(snap, i));

  digits(snap: Snap): Partial<Typed> {
    return snap.typed ?? Object.fromEntries((this.together(snap)?.reading.prices ?? []).map((p) => [p.fuel, p.digits]));
  }

  /** All read, and no prices in it. */
  empty = (snap: Snap) => !this.busy(snap) && Object.values(this.digits(snap)).every((d) => d === '');

  prices(snap: Snap): Prices {
    const out: Prices = {};
    for (const [fuel, digits] of Object.entries(this.digits(snap)) as [Fuel, string][]) {
      const tenths = fromDigits(digits);
      if (tenths !== null) out[fuel] = tenths;
    }
    return out;
  }

  guess(snap: Snap): { station: Station | null; choices: Station[] } {
    if (snap.known) return { station: snap.known, choices: [] };
    const words = this.together(snap)?.reading.words ?? [];
    if (snap.fix) return whichStation(snap.around ?? [], snap.fix, snap.fix.accuracy, words);
    // No location: offer what's there and let the person say.
    return { station: null, choices: snap.near ? whichStation(snap.around ?? [], snap.near, 0, words).choices : [] };
  }

  /** The station, when it's clear. A second sign for the same station isn't clear: it could be the one next door. */
  stationOf(snap: Snap): Station | null {
    if (snap.picked) return snap.picked;
    if (this.placed?.version !== this.version) {
      const stations = new Map<Snap, Station>();
      const taken = new Set<string>();
      for (const sign of this.signs) {
        const station = sign.picked ?? this.guess(sign).station;
        if (!station || (!sign.picked && (taken.has(station.id) || station.id === sign.not))) continue;
        stations.set(sign, station);
        taken.add(station.id);
      }
      this.placed = { version: this.version, stations };
    }
    return this.placed.stations.get(snap) ?? null;
  }

  needs(snap: Snap): Needs {
    if (this.busy(snap)) return 'wait';
    const typed = Object.values(this.digits(snap)).filter((d) => d !== '');
    if (typed.length === 0 || typed.some((d) => fromDigits(d) === null)) return 'digits';
    const station = this.stationOf(snap);
    if (!station) return 'station';
    if (this.signs.some((s) => s !== snap && this.stationOf(s)?.id === station.id)) return 'twice';
    if (snap.checked) return 'nothing';
    const together = this.together(snap);
    const odd = (Object.entries(this.prices(snap)) as [Fuel, number][]).some(([fuel, tenths]) => isOdd(tenths, averageFor(this.averages, fuel, station, station.state)?.tenths ?? null));
    return !together?.agreed || together.reading.guessedFuels || odd ? 'look' : 'nothing';
  }

  /** The stations' averages arrived. */
  setAverages(averages: Averages | null) {
    this.averages = averages;
    this.changed();
  }

  private nearest(snap: Snap): Station | null {
    if (snap.known ?? snap.picked) return snap.known ?? snap.picked;
    const spot = snap.fix ?? snap.near;
    if (!spot) return null;
    return (snap.around ?? []).reduce<Station | null>((best, s) => (!best || miles(spot, s) < miles(spot, best) ? s : best), null);
  }

  /** Pictures don't change, so each is made sense of once for every station it could belong to. */
  private understand(text: PictureText, key: string, usual: Partial<Record<Fuel, number | null>>): SignReading {
    const full = `${key} ${this.averages !== null}`;
    const before = this.understood.get(text);
    if (before?.key === full) return before.reading;
    const reading = readSign(text.lines, usual);
    this.understood.set(text, { key: full, reading });
    return reading;
  }

  private toRead(snap: Snap, i: number): boolean {
    const { file, text, failed } = snap.shots[i];
    return file !== null && !text && !failed && this.wanted(snap, i);
  }

  /** Two pictures that agree on everything are enough; the third is a spare. */
  private wanted(snap: Snap, shot: number): boolean {
    if (snap.shots.slice(0, shot).filter((s) => s.text).length < 2 || snap.shots.length > 3) return true;
    const together = this.together(snap);
    return !together?.agreed || together.reading.guessedFuels || together.reading.prices.length === 0 || together.reading.prices.some((p) => p.digits.includes('?'));
  }

  private async locate(snap: Snap) {
    const fix = await this.phone.where(snap.at);
    // A rough one is only good for where to look.
    snap.fix = fix && fix.accuracy <= ROUGH ? fix : null;
    if (!snap.fix) snap.near = fix ? { lat: fix.lat, lng: fix.lng } : this.phone.middle();
    this.touched(snap);
    await this.lookAround(snap);
  }

  private async lookAround(snap: Snap) {
    let around: Station[] = [];
    const spot = snap.fix ?? snap.near;
    if (spot) {
      try {
        around = await this.phone.stationsNear(spot);
      } catch {
        // No signal and never been here: the person can still pick by hand later.
      }
    }
    snap.around = around;
    this.settled(snap);
  }

  /** Reads one picture after another, oldest sign first. */
  private async readOn() {
    if (this.reading) return;
    this.reading = true;
    for (;;) {
      const snap = this.snaps.find((s) => s.shots.some((_, i) => this.toRead(s, i)));
      const shot = snap?.shots.find((_, i) => this.toRead(snap, i));
      if (!snap || !shot?.file) break;
      try {
        shot.text = await this.phone.read(shot.file, (part) => {
          this.part = part;
          this.changed();
        });
      } catch (error) {
        shot.failed = (error as { why?: Why } | null)?.why ?? 'reading';
      }
      this.settled(snap);
    }
    this.reading = false;
  }

  /** Something new is known about a sign: see whether it belongs with another one. */
  private settled(snap: Snap) {
    if (!this.snaps.includes(snap)) return;
    this.touched(snap);
    if (this.busy(snap)) return;
    for (const extra of this.snaps.filter((s) => s.meant === snap.id)) this.addTo(snap, extra);
    if (snap.meant !== null) {
      const target = this.find(snap.meant);
      if (target && this.busy(target)) return;
      if (target) {
        this.addTo(target, snap);
        return;
      }
      snap.meant = null;
    }
    // The person sees one picture; the others have done their work.
    const { file } = this.shown(snap);
    if (file) for (const shot of snap.shots) if (shot.file !== file) shot.file = null;
    this.touched(snap);
    for (const other of this.snaps) {
      if (other === snap || other.meant !== null || this.busy(other)) continue;
      const [first, second] = this.snaps.indexOf(other) < this.snaps.indexOf(snap) ? [other, snap] : [snap, other];
      if (this.sameSign(first, second)) {
        this.join(first, second);
        return;
      }
    }
  }

  /** For pictures from separate presses: only when everything points to one sign. */
  private sameSign(a: Snap, b: Snap): boolean {
    if (a.typed || b.typed || a.apart || b.apart || Math.abs(a.at - b.at) > SAME_SIGN_MS) return false;
    if (a.fix && b.fix && miles(a.fix, b.fix) > SAME_SIGN_MILES) return false;
    const [ra, rb] = [this.together(a)?.reading, this.together(b)?.reading];
    if (!ra || !rb || clash(ra, rb)) return false;
    const { prices, brand } = alike(ra, rb);
    if (prices > 0 && brand) return true;
    const [here, there] = [this.guess(a).station, this.guess(b).station];
    if (!here || here.id !== there?.id) return false;
    return prices > 1 || (prices > 0 && ra.prices.length === prices && rb.prices.length === prices);
  }

  private join(into: Snap, from: Snap) {
    const [a, b] = [this.together(into)?.reading, this.together(from)?.reading];
    // The person says they're one, but the prices say otherwise: leave both for them to sort out.
    if (a && b && clash(a, b)) return;
    into.shots.push(...from.shots);
    into.picked ??= from.picked;
    if (from.typed && !into.typed) {
      into.typed = from.typed;
      into.checked = from.checked;
    }
    this.remove(from.id);
    this.touched(into);
  }

  /** "Same sign again": the new pictures join in, unless they turn out to show another sign. */
  private addTo(sign: Snap, extra: Snap) {
    extra.meant = null;
    const [a, b] = [this.together(sign)?.reading, this.together(extra)?.reading];
    if (a && b && a.prices.length > 0 && b.prices.length > 0 && readTogether([a, b]).used.length < 2) {
      extra.apart = true;
      if (extra.known) {
        // Then it isn't at the station whose page was open either.
        Object.assign(extra, { known: null, fix: undefined, around: undefined });
        void this.locate(extra);
      }
      this.touched(extra);
      return;
    }
    sign.checked = false;
    this.join(sign, extra);
  }

  private touched(snap: Snap) {
    this.seen.delete(snap);
    this.keep(snap, snap.id);
    this.changed();
  }

  private changed() {
    this.version++;
    for (const listener of this.listeners) listener();
  }
}
