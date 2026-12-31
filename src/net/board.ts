/**
 * The price board: every report heard so far, plus the ones made on this phone.
 * The rest of the app reads it and is told when something changes.
 */
import { KEEP_CHANGE_SECONDS } from '../engine/changes.ts';
import type { Change, Said, Word } from '../engine/changes.ts';
import { geohash } from '../engine/geo.ts';
import type { Spot } from '../engine/geo.ts';
import { asSigned } from '../engine/islands.ts';
import { KEEP_SECONDS, makeWithdrawal, newKey } from '../engine/post.ts';
import type { RelayEvent, Report } from '../engine/post.ts';
import type { Prices } from '../engine/prices.ts';
import type { Station } from '../engine/stations.ts';
import { OLDER, latestByKey } from '../engine/trust.ts';
import { read, write } from '../lib/storage.ts';
import { Relays } from './relays.ts';
import type { Socket } from './relays.ts';
import type { Answer, Ask } from './worker.ts';

/** A report made on this phone. The key stays here, so it can be fixed or taken back. "said" is there when it's about the station itself. */
export interface Mine {
  secret: string;
  /** The public half, which goes out with the report. */
  key: string;
  cell: string;
  prices: Prices;
  /** Missing in reports kept from before there were cash prices. */
  cash?: Prices;
  at: number;
  /** Null until the proof of work is done. */
  event: RelayEvent | null;
  /** At least one relay had it when last asked. */
  sent: boolean;
  /**
   * It may go out by itself. Missing in reports from before this page made sure of that: whoever made one may have
   * long given up on it, so it's only sent when they say so again.
   */
  sure?: boolean;
  /** Prices are empty then. */
  said?: Said;
}

/** Where this phone keeps what it said about a station, apart from its prices there. */
const about = (station: string) => `about:${station}`;
const stationOf = (slot: string) => slot.replace(/^about:/, '');
const keepFor = (m: Mine) => (m.said ? KEEP_CHANGE_SECONDS : KEEP_SECONDS);

const same = (a: Mine | undefined, b: Mine) => a?.key === b.key && a.at === b.at;

/** "older": this phone already shared something newer there, so nothing was sent. */
export type SendResult = 'shared' | 'waiting' | 'refused' | 'older';

const now = () => Math.floor(Date.now() / 1000);
const BATCH_MS = 60;
/** Getting out takes a moment, so a report isn't called stuck before this. */
const STUCK_SECONDS = 30;
/** How soon a report that didn't get out is tried again while the page is open. Each time takes twice as long, up to a limit. */
const TRY_AGAIN_MS = 20_000;
const MOST_WAIT_MS = 10 * 60_000;

export class Board {
  /** By station, then by event id. */
  private reports = new Map<string, Map<string, Report>>();
  /** What others say about the stations themselves: by station, then by key. */
  private changes = new Map<string, Map<string, Change>>();
  private seen = new Set<string>();
  private queue: unknown[] = [];
  private queueTimer: ReturnType<typeof setTimeout> | undefined;
  private worker: Worker;
  /** Keys whose say about a station was taken back, and when. A relay can still have the older note. */
  private gone = new Map<string, number>();
  private jobs = new Map<number, (event: RelayEvent) => void>();
  private jobCount = 0;
  private listeners = new Set<() => void>();
  private mine: Record<string, Mine> = {};
  /** Take-back notes that no relay has yet, kept until one does. */
  private owed: RelayEvent[] = [];
  readonly relays: Relays;
  /** Goes up with every change, so React knows to look again. */
  version = 0;

  constructor(urls: string[]) {
    this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (message: MessageEvent<Answer>) => this.fromWorker(message.data);
    this.relays = new Relays(urls, (url) => new WebSocket(url) as unknown as Socket, (e) => this.fromRelay(e), () => this.heard(), () => Object.values(this.mine).flatMap((m) => m.event ?? []), (id) => Object.values(this.mine).some((m) => m.sure && m.event?.id === id));
    this.recall();
    // Shared or taken back in another tab of this page.
    addEventListener('storage', () => {
      this.recall();
      this.changed();
    });
    addEventListener('online', () => void this.sendWaiting());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.relays.stop();
      else {
        this.relays.start();
        void this.sendWaiting();
      }
    });
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  snapshot = () => this.version;

  /** What's been reported about a station lately, this phone's own report included. */
  about(station: Station): Report[] {
    const cell = geohash(station);
    const list = [...(this.reports.get(station.id)?.values() ?? [])].filter((r) => r.cell === cell && r.at > now() - KEEP_SECONDS);
    const mine = this.mine[station.id];
    if (mine && !(mine.event && list.some((r) => r.id === mine.event?.id))) {
      list.push({ station: station.id, prices: mine.prices, cash: mine.cash, at: mine.at, key: mine.key, id: 'mine', cell });
    }
    return latestByKey(list);
  }

  /** Every station with a report this phone knows of, and the square of the map it's in. */
  reported(): { station: string; cell: string }[] {
    const oldest = now() - KEEP_SECONDS;
    const heard = [...this.reports.values()].flatMap((list) => [...list.values()].filter((r) => r.at > oldest).map(({ station, cell }) => ({ station, cell })));
    return [...heard, ...Object.entries(this.mine).flatMap(([station, { cell, said }]) => (said ? [] : [{ station, cell }]))];
  }

  /** What people say about the stations themselves, this phone's owner included. The same list until something changes. */
  words(): Word[] {
    if (this.said.version !== this.version) {
      const oldest = now() - KEEP_CHANGE_SECONDS;
      const mine = Object.entries(this.mine).flatMap(([slot, m]) => (m.said ? [[stationOf(slot), m] as const] : []));
      const stations = new Set([...this.changes.keys(), ...mine.map(([station]) => station)]);
      const own = new Map(mine);
      const list = [...stations].map((station): Word => ({ station, mine: own.get(station)?.said ?? null, others: [...(this.changes.get(station)?.values() ?? [])].filter((c) => c.at > oldest && c.key !== own.get(station)?.key) }));
      const text = JSON.stringify(list);
      this.said = { version: this.version, text, list: text === this.said.text ? this.said.list : list };
    }
    return this.said.list;
  }
  private said: { version: number; text: string; list: Word[] } = { version: -1, text: '[]', list: [] };

  /** What this phone said about a station itself. */
  myWord = (station: string): Mine | null => this.mine[about(station)] ?? null;

  /** Says something about a station itself: what its sign says, or that it's there and the map doesn't have it. */
  async say(station: string, at: Spot, said: Said): Promise<SendResult> {
    this.recall();
    const before = this.mine[about(station)];
    const { secret, key } = before ?? newKey();
    return this.sendNew(about(station), { secret, key, cell: geohash(at), prices: {}, said, at: Math.max(now(), (before?.at ?? 0) + 1), event: null, sent: false, sure: true });
  }

  /** Takes it back, so the map counts again. */
  unsay = (station: string) => this.takeBackFrom(about(station));

  myReport = (station: string): Mine | null => this.mine[station] ?? null;

  /** Whether this phone's report has left the phone, going by what the relays show, or else by what they showed last time. */
  isOut = (mine: Mine): boolean => mine.event !== null && (this.relays.has(mine.event.id) ?? mine.sent);

  /** How many of this phone's reports nobody else can see yet, though they've had time to get out. */
  stuck(): { prices: number; stations: number } {
    const late = Object.values(this.mine).filter((m) => m.sure && m.at < now() - STUCK_SECONDS && !this.isOut(m));
    return { prices: late.filter((m) => !m.said).length, stations: late.filter((m) => m.said).length };
  }

  /** Reports that never got out and need the person's word before they do, by station. */
  forgotten = (): { station: string; mine: Mine }[] =>
    Object.entries(this.mine)
      .filter(([, m]) => !m.sure && m.at > now() - OLDER && !this.isOut(m))
      .map(([station, mine]) => ({ station, mine }));

  /** The person says a forgotten report is still right, and it goes out with its own time. */
  async sendAfterAll(station: string): Promise<SendResult> {
    this.recall();
    const mine = this.mine[station];
    if (!mine) return 'waiting';
    mine.sure = true;
    this.keepMine(station, mine);
    this.wait = TRY_AGAIN_MS;
    const result = await this.send(station, mine);
    this.tryLater();
    return result;
  }

  /** Nobody else ever had it, so there's nothing to take back. */
  forget(station: string) {
    this.recall();
    delete this.mine[station];
    this.save();
    this.changed();
  }

  /** What's kept on the phone counts, because another tab may have added to it since. */
  private recall() {
    if (!this.saved) return;
    this.mine = Object.fromEntries(Object.entries(read('mine', this.mine)).filter(([, m]) => m.at > now() - keepFor(m)));
    this.owed = read('owed', this.owed).filter((e) => e.created_at > now() - KEEP_CHANGE_SECONDS);
  }

  private save() {
    this.saved = [write('mine', this.mine), write('owed', this.owed)].every(Boolean);
  }
  private saved = true;

  /**
   * Posts prices for a station, as seen at that time (in seconds). The board shows them right away; the promise
   * says how sending went.
   */
  async post(station: Station, prices: Prices, cash: Prices, seen = now()): Promise<SendResult> {
    // The same key as last time replaces this phone's earlier report instead of adding a second voice.
    this.recall();
    const before = this.mine[station.id];
    if (before && seen < before.at) return 'older';
    const { secret, key } = before ?? newKey();
    const at = Math.max(Math.min(seen, now()), (before?.at ?? 0) + 1);
    return this.sendNew(station.id, { secret, key, cell: geohash(station), prices: asSigned(prices, station.state), cash: asSigned(cash, station.state), at, event: null, sent: false, sure: true });
  }

  private async sendNew(slot: string, mine: Mine): Promise<SendResult> {
    this.keepMine(slot, mine);
    this.wait = TRY_AGAIN_MS;
    const result = await this.send(slot, mine);
    this.tryLater();
    return result;
  }

  /** Takes this phone's report back everywhere it can. */
  takeBack = (station: Station) => this.takeBackFrom(station.id);

  private async takeBackFrom(slot: string) {
    this.recall();
    const mine = this.mine[slot];
    if (!mine) return;
    delete this.mine[slot];
    if (mine.event) {
      this.reports.get(slot)?.delete(mine.event.id);
      this.changes.get(stationOf(slot))?.delete(mine.key);
      this.owed.push(...makeWithdrawal(mine.secret, stationOf(slot), mine.cell, mine.event.id, Math.max(now(), mine.at + 1), mine.said !== undefined));
    }
    this.save();
    this.changed();
    if (mine.event) await this.sendWaiting();
  }

  /** What was shared or taken back with no signal goes out as soon as there is one. */
  async sendWaiting() {
    if (this.sending) {
      this.sendAgain = true;
      return;
    }
    this.sending = true;
    this.recall();
    for (const event of [...this.owed]) {
      const { kept } = await this.relays.publish(event);
      if (kept === 0) continue;
      this.recall();
      this.owed = this.owed.filter((e) => e.id !== event.id);
      this.save();
    }
    for (const [station, mine] of Object.entries(this.mine)) {
      if (mine.sure && !this.isOut(mine)) await this.send(station, mine);
    }
    this.sending = false;
    if (!this.sendAgain) return this.tryLater();
    this.sendAgain = false;
    await this.sendWaiting();
  }

  private wait = TRY_AGAIN_MS;
  private later: ReturnType<typeof setTimeout> | undefined;

  /** A signal can come and go without the phone saying so, so keep trying while something hasn't left yet. */
  private tryLater() {
    clearTimeout(this.later);
    if (this.owed.length === 0 && Object.values(this.mine).every((m) => !m.sure || this.isOut(m))) return;
    this.later = setTimeout(() => {
      this.wait = Math.min(this.wait * 2, MOST_WAIT_MS);
      // Coming back to the page sends them too.
      if (!document.hidden) void this.sendWaiting();
    }, this.wait);
  }
  private sending = false;
  /** Something was added while the last round was still going out. */
  private sendAgain = false;

  private async send(station: string, mine: Mine): Promise<SendResult> {
    if (!mine.event) {
      mine.event = await this.make(station, mine);
      // Changed or taken back while the work was being done.
      if (!same(this.mine[station], mine)) return 'shared';
      this.keepMine(station, mine);
    }
    const { kept, reasons } = await this.relays.publish(mine.event);
    if (kept === 0) return reasons.length > 0 && navigator.onLine ? 'refused' : 'waiting';
    return 'shared';
  }

  private keepMine(station: string, mine: Mine) {
    this.recall();
    this.mine[station] = mine;
    this.save();
    this.changed();
  }

  /** Something changed at the relays, maybe also which of this phone's reports they have. */
  private heard() {
    const moved = Object.entries(this.mine).filter(([, m]) => m.event && m.sent !== this.isOut(m));
    if (moved.length > 0) {
      this.recall();
      for (const [station, mine] of moved) if (same(this.mine[station], mine)) this.mine[station] = { ...mine, sent: this.isOut(mine) };
      this.save();
    }
    this.changed();
  }

  private make(station: string, mine: Mine): Promise<RelayEvent> {
    const job = ++this.jobCount;
    return new Promise((resolve) => {
      this.jobs.set(job, resolve);
      const { secret, cell, at, said, prices, cash = {} } = mine;
      this.ask(said ? { type: 'say', job, secret, station: stationOf(station), cell, said, at } : { type: 'make', job, secret, station, cell, prices, cash, at });
    });
  }

  private ask(ask: Ask) {
    this.worker.postMessage(ask);
  }

  private fromRelay(event: unknown) {
    // Several relays send the same report; check each one only once.
    const id = (event as { id?: unknown } | null)?.id;
    if (typeof id !== 'string' || this.seen.has(id)) return;
    this.seen.add(id);
    this.queue.push(event);
    this.queueTimer ??= setTimeout(() => {
      this.queueTimer = undefined;
      this.ask({ type: 'read', events: this.queue.splice(0), now: now() });
    }, BATCH_MS);
  }

  private fromWorker(answer: Answer) {
    if (answer.type === 'made') {
      this.jobs.get(answer.job)?.(answer.event);
      this.jobs.delete(answer.job);
      return;
    }
    for (const report of answer.reports) {
      const list = this.reports.get(report.station) ?? new Map<string, Report>();
      list.set(report.id, report);
      this.reports.set(report.station, list);
    }
    for (const { name, ...change } of answer.changes) {
      const list = this.changes.get(change.station) ?? new Map<string, Change>();
      this.changes.set(change.station, list);
      const before = list.get(change.key);
      // One key has one say about a station, and the last one counts.
      if ((before?.at ?? this.gone.get(change.key) ?? 0) >= change.at) continue;
      if (name !== null) list.set(change.key, { ...change, name });
      else {
        list.delete(change.key);
        this.gone.set(change.key, change.at);
      }
    }
    this.changed();
  }

  private changed() {
    this.version++;
    for (const listener of this.listeners) listener();
  }
}
