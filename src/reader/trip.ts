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
import { FUELS } from '../engine/prices.ts';
import type { Fuel, Prices } from '../engine/prices.ts';
import type { Station } from '../engine/stations.ts';
import { OLDER, isOdd } from '../engine/trust.ts';
import { cashSlot, filled } from '../engine/typing.ts';
import type { Typed } from '../engine/typing.ts';
import { otherBrand, stationsFor, whichStation } from '../engine/where.ts';
import { ROUGH } from '../lib/fixes.ts';
import type { Fix } from '../lib/fixes.ts';
import type { PictureText } from './client.ts';
import type { Taken } from './exif.ts';
import type { Point } from './image.ts';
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
  /** Where the person says the sign is, from 0 to 1 across and down. */
  sign?: Point;
}

export interface Snap {
  id: number;
  /** When it was taken, in milliseconds. */
  at: number;
  /** The picture doesn't say when it was taken, so the person has to. Until then, "at" is when it was added. */
  undated: boolean;
  /** Taken earlier with the phone's own camera, and added from its pictures. */
  earlier: boolean;
  /** The phone took the place out of the picture before handing it over. */
  hidden: boolean;
  /** undefined while the phone is still working it out, null when it can't or won't say. */
  fix: Fix | null | undefined;
  /** Without a location: where to look for the station instead, such as a town the person typed. */
  near: Spot | null;
  /** That place came from the person, so it stays. */
  told: boolean;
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
/** "old": from too long ago to help anyone. "newer": another picture here shows the same station later on. */
export type Needs = 'old' | 'wait' | 'digits' | 'station' | 'when' | 'twice' | 'newer' | 'look' | 'nothing';

/** The parts of the phone a trip uses, so the tests can bring their own. */
export interface Phone {
  /** "sign" is where to look, when the person has pointed at it. */
  read(file: Blob, progress: (part: number) => void, sign?: Point): Promise<PictureText>;
  where(time: number): Promise<Fix | null>;
  /** Somewhere to start looking when the phone won't say where it is. */
  middle(): Spot | null;
  /** Stations around a place, at least this many miles out. */
  stationsNear(spot: Spot, reach: number): Promise<Station[]>;
}

const SAME_SIGN_MS = 30_000;
const SAME_SIGN_MILES = 0.2;
/** Two pictures of one station this far apart are two visits, and only the later prices count. */
const SAME_VISIT_MS = 3600_000;
/** Signs from one drive are likely in the same part of the country. */
const SAME_DRIVE_MS = 3 * 3600_000;
/** A phone's clock can run a little fast. */
const AHEAD_MS = 10 * 60_000;
/** In sight of the phone, or a drive around a town. */
const SIGHT = 2;
/** A sign can't be read from this far, whatever the phone's location is off by. */
const AWAY = 1;
const TOWN = 15;
/** Signs wait this long to be shared. The board calls a price older than this one it's not sure of, so then it's too late. */
export const KEEP_MS = OLDER * 1000;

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
      this.snaps.push({ ...snap, fix: snap.fix ?? null, around: snap.known ? [] : undefined });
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
    // Some phones don't say when a picture was taken.
    const snap = this.make(files, { at: Math.min(at || now, now), known: place, fix: place ? null : undefined, around: place ? [] : undefined, meant: target?.id ?? null });
    this.changed();
    void this.readOn();
    if (!place) void this.locate(snap);
    return snap.id;
  }

  /**
   * Pictures taken earlier, each with what it says about its own time and place. Any that are already here are skipped.
   * With "known", they're all of that station's sign, so the ones from one visit are read together. Give "same" when
   * they're meant to help with a sign that's already here. Returns the newest sign that came of it.
   */
  addEarlier(pictures: { file: Blob; taken: Taken }[], { known = null, same = null }: { known?: Station | null; same?: number | null } = {}): number | null {
    const now = Date.now();
    const added: Snap[] = [];
    const target = same === null ? null : this.find(same);
    for (const { file, taken } of [...pictures].sort((a, b) => (a.taken.at ?? Infinity) - (b.taken.at ?? Infinity))) {
      // A time that's still to come is from a clock that was wrong, so it's as good as none.
      const at = taken.at !== null && taken.at <= now + AHEAD_MS ? Math.min(taken.at, now) : null;
      if (this.snaps.some((s) => s.earlier && (at === null ? s.undated : Math.abs(s.at - at) < SAME_VISIT_MS) && s.shots.some((shot) => shot.file?.size === file.size))) continue;
      const { place } = taken;
      const exact = place !== null && place.accuracy <= ROUGH;
      const station = target?.known ?? known;
      const spot = { fix: exact ? { ...place, at: at ?? now } : null, near: exact ? null : place };
      const visit = station && added.find((s) => at === null || s.undated || Math.abs(s.at - at) < SAME_VISIT_MS);
      if (visit) {
        visit.shots.push({ file, text: null, failed: null });
        // The latest one says when the prices were last seen.
        if (at !== null) Object.assign(visit, { at, undated: false });
        visit.fix ??= spot.fix;
        continue;
      }
      added.push(this.make([file], { at: at ?? now, undated: at === null, earlier: true, hidden: taken.hidden, known: station, meant: target?.id ?? null, ...spot }));
    }
    for (const snap of added) {
      this.keep(snap, snap.id);
      if (this.old(snap) || snap.known) snap.around = [];
      else void this.lookAround(snap);
    }
    this.changed();
    void this.readOn();
    return target?.id ?? added.at(-1)?.id ?? null;
  }

  private make(files: Blob[], more: Partial<Snap>): Snap {
    // Different every time, also after the page was closed and opened again.
    this.last = Math.max(this.last + 1, Date.now());
    const snap: Snap = {
      id: this.last,
      at: this.last,
      undated: false,
      earlier: false,
      hidden: false,
      fix: undefined,
      near: null,
      told: false,
      around: undefined,
      known: null,
      shots: files.map((file): Shot => ({ file, text: null, failed: null })),
      picked: null,
      typed: null,
      checked: false,
      meant: null,
      apart: false,
      not: null,
      ...more,
    };
    this.snaps.push(snap);
    this.keep(snap, snap.id);
    return snap;
  }

  remove(id: number) {
    this.snaps = this.snaps.filter((s) => s.id !== id);
    this.keep(null, id);
    this.changed();
  }

  /** The person says which station it is. When another sign here from the same visit already has that station, they're the same sign. */
  pick(id: number, station: Station | null) {
    const snap = this.find(id);
    if (!snap) return;
    snap.picked = station;
    this.touched(snap);
    this.joinTwin(snap);
    // The next picture without a place was likely taken not far from here.
    for (const other of this.snaps) if (other !== snap && this.lost(other)) void this.lookAround(other);
  }

  /** People here gave a station another name, so every sign that's about it goes by that one. */
  renamed(station: Station) {
    const same = <T extends Station | null>(s: T) => (s?.id === station.id ? (station as T) : s);
    for (const snap of this.snaps) {
      snap.known = same(snap.known);
      snap.picked = same(snap.picked);
      if (snap.around) snap.around = snap.around.map(same);
      this.touched(snap);
    }
  }

  /** The person points at the sign in a picture that showed no prices: look closer there. */
  lookAt(id: number, sign: Point) {
    const snap = this.find(id);
    const shot = snap?.shots.find((s) => s.file);
    if (!snap || !shot) return;
    // The others showed nothing, and have no say in what's found now.
    snap.shots = [{ ...shot, sign, text: null, failed: null }];
    this.touched(snap);
    void this.readOn();
  }

  /** The person says when it was taken. */
  date(id: number, at: number) {
    const snap = this.find(id);
    if (!snap) return;
    snap.at = Math.min(at, Date.now());
    snap.undated = false;
    this.touched(snap);
    this.joinTwin(snap);
  }

  /** The person typed a town, for a picture with no location. It goes for the others without one too. */
  async lookNear(id: number, spot: Spot) {
    const snap = this.find(id);
    if (!snap) return;
    snap.near = spot;
    snap.told = true;
    await Promise.all([snap, ...this.snaps.filter((s) => s !== snap && this.lost(s))].map((s) => this.lookAround(s)));
  }

  /** These went out: what's needed to share them, and they leave the list. */
  finish(ids: number[]): { station: Station; prices: Prices; cash: Prices; at: number }[] {
    const out = ids.flatMap((id) => {
      const snap = this.find(id);
      const station = snap && this.stationOf(snap);
      return snap && station ? [{ id, station, prices: this.prices(snap), cash: this.cash(snap), at: snap.at }] : [];
    });
    // A sign that was held back because its station was taken must not get that station now.
    const late = this.signs.filter((s) => !ids.includes(s.id) && this.needs(s) === 'newer' && out.some((o) => o.station.id === this.stationOf(s)?.id));
    for (const snap of this.snaps) {
      const guess = this.guess(snap).station;
      if (guess && !snap.picked && !ids.includes(snap.id) && out.some((o) => o.station.id === guess.id && Math.abs(o.at - snap.at) < SAME_VISIT_MS)) {
        snap.not = guess.id;
        this.touched(snap);
      }
    }
    for (const { id } of [...out, ...late]) this.remove(id);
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
    const key = `${read.length} ${snap.shots.some((s) => s.sign)} ${near?.id ?? ''} ${this.averages !== null}`;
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
    const reading = this.together(snap)?.reading;
    return snap.typed ?? Object.fromEntries([...(reading?.prices ?? []).map((p) => [p.fuel, p.digits]), ...(reading?.cash ?? []).map((p) => [cashSlot(p.fuel), p.digits])]);
  }

  /** All read, and no prices in it. */
  empty = (snap: Snap) => !this.busy(snap) && Object.values(this.digits(snap)).every((d) => d === '');

  /** The card prices, or the only ones. */
  prices = (snap: Snap): Prices => filled(this.digits(snap)).prices;
  /** What it costs with cash, for fuels where that's less. */
  cash = (snap: Snap): Prices => filled(this.digits(snap)).cash;

  guess(snap: Snap): { station: Station | null; choices: Station[] } {
    if (snap.known) return { station: snap.known, choices: [] };
    const words = this.together(snap)?.reading.words ?? [];
    if (snap.fix) return whichStation(snap.around ?? [], snap.fix, snap.fix.accuracy, words);
    // No location: offer what's around there and let the person say.
    return { station: null, choices: snap.near ? stationsFor(snap.around ?? [], snap.near, words, TOWN) : [] };
  }

  /** The station, when it's clear. A second sign for the same station isn't clear: it could be the one next door. */
  stationOf(snap: Snap): Station | null {
    if (snap.picked) return snap.picked;
    if (this.placed?.version !== this.version) {
      const stations = new Map<Snap, Station>();
      for (const sign of this.signs) {
        const station = sign.picked ?? this.guess(sign).station;
        if (!station || (!sign.picked && (station.id === sign.not || [...stations].some(([other, s]) => s.id === station.id && this.sameVisit(other, sign))))) continue;
        stations.set(sign, station);
      }
      this.placed = { version: this.version, stations };
    }
    return this.placed.stations.get(snap) ?? null;
  }

  needs(snap: Snap): Needs {
    if (this.old(snap)) return 'old';
    if (this.busy(snap)) return 'wait';
    const { prices, wrong } = filled(this.digits(snap));
    if (wrong || Object.keys(prices).length === 0) return 'digits';
    const station = this.stationOf(snap);
    if (!station) return 'station';
    if (snap.undated) return 'when';
    const others = this.signs.filter((s) => s !== snap && this.stationOf(s)?.id === station.id);
    if (others.some((s) => this.sameVisit(s, snap))) return 'twice';
    if (others.some((s) => s.at > snap.at && !this.old(s))) return 'newer';
    if (snap.checked) return 'nothing';
    if (this.doubt(snap)) return 'look';
    const together = this.together(snap);
    const odd = (Object.entries(this.prices(snap)) as [Fuel, number][]).some(([fuel, tenths]) => isOdd(tenths, averageFor(this.averages, fuel, station, station.state)?.tenths ?? null));
    return !together?.agreed || together.reading.guessedFuels || together.reading.twoPrices || odd ? 'look' : 'nothing';
  }

  /** What says that a sign isn't this station's: another chain's name on it, or a picture taken miles away. */
  doubt(snap: Snap): { brand: string } | { miles: number } | null {
    const station = snap.known ?? snap.picked;
    if (!station) return null;
    const brand = otherBrand(station, this.together(snap)?.reading.words ?? []);
    if (brand) return { brand };
    const away = snap.fix ? miles(snap.fix, station) : 0;
    return away > AWAY ? { miles: away } : null;
  }

  /** Taken too long ago to be worth sharing. */
  old = (snap: Snap) => !snap.undated && snap.at < Date.now() - KEEP_MS;

  private sameVisit = (a: Snap, b: Snap) => !a.undated && !b.undated && Math.abs(a.at - b.at) < SAME_VISIT_MS;

  /** No location, and nobody has said yet where it was. */
  private lost = (snap: Snap) => !snap.known && !snap.fix && snap.fix !== undefined && !snap.picked && !snap.told && !this.old(snap);

  /** Where to look for the station of a picture without a place: by the sign closest to it in time that has one, or else on the map. */
  private company(snap: Snap): Spot | null {
    let best: Spot | null = null;
    let least = SAME_DRIVE_MS;
    for (const other of this.snaps) {
      const spot = other === snap ? null : (other.fix ?? other.picked ?? other.known ?? (other.told ? other.near : null));
      const apart = snap.undated || other.undated ? SAME_DRIVE_MS - 1 : Math.abs(other.at - snap.at);
      if (spot && apart < least) [best, least] = [spot, apart];
    }
    return best ?? this.phone.middle();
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
    return !this.old(snap) && file !== null && !text && !failed && this.wanted(snap, i);
  }

  /** Two pictures that agree on everything are enough; the third is a spare. */
  private wanted(snap: Snap, shot: number): boolean {
    if (snap.shots.slice(0, shot).filter((s) => s.text).length < 2 || snap.shots.length > 3) return true;
    const together = this.together(snap);
    return !together?.agreed || together.reading.guessedFuels || together.reading.prices.length === 0 || [...together.reading.prices, ...together.reading.cash].some((p) => p.digits.includes('?'));
  }

  private async locate(snap: Snap) {
    const fix = await this.phone.where(snap.at);
    // A rough one is only good for where to look.
    snap.fix = fix && fix.accuracy <= ROUGH ? fix : null;
    if (fix && !snap.fix) snap.near = { lat: fix.lat, lng: fix.lng };
    this.touched(snap);
    await this.lookAround(snap);
  }

  private async lookAround(snap: Snap) {
    let around: Station[] = [];
    if (!snap.fix && !snap.near) snap.near = this.company(snap);
    else if (this.lost(snap) && snap.earlier) snap.near = this.company(snap) ?? snap.near;
    const spot = snap.fix ?? snap.near;
    if (spot) {
      try {
        around = await this.phone.stationsNear(spot, snap.fix ? SIGHT : TOWN);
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
        const progress = (part: number) => {
          this.part = part;
          this.changed();
        };
        shot.text = await this.phone.read(shot.file, progress, shot.sign);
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
    if (a.typed || b.typed || a.apart || b.apart || a.undated || b.undated || Math.abs(a.at - b.at) > SAME_SIGN_MS) return false;
    if (a.fix && b.fix && miles(a.fix, b.fix) > SAME_SIGN_MILES) return false;
    const [ra, rb] = [this.together(a)?.reading, this.together(b)?.reading];
    if (!ra || !rb || clash(ra, rb)) return false;
    const { prices, brand } = alike(ra, rb);
    if (prices > 0 && brand) return true;
    const [here, there] = [this.guess(a).station, this.guess(b).station];
    if (!here || here.id !== there?.id) return false;
    return prices > 1 || (prices > 0 && ra.prices.length === prices && rb.prices.length === prices);
  }

  private joinTwin(snap: Snap) {
    const station = this.stationOf(snap);
    const twin = station && this.signs.find((s) => s !== snap && (this.sameVisit(s, snap) || (s.undated && snap.undated)) && this.stationOf(s)?.id === station.id);
    if (twin) this.join(twin, snap);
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
        Object.assign(extra, { known: null, fix: extra.earlier ? extra.fix : undefined, around: undefined });
        void (extra.earlier ? this.lookAround(extra) : this.locate(extra));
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
