/**
 * The price board: every report heard so far, plus the ones made on this phone.
 * The rest of the app reads it and is told when something changes.
 */
import { geohash } from '../engine/geo.ts';
import { KEEP_SECONDS, makeWithdrawal, newKey } from '../engine/post.ts';
import type { RelayEvent, Report } from '../engine/post.ts';
import type { Prices } from '../engine/prices.ts';
import type { Station } from '../engine/stations.ts';
import { latestByKey } from '../engine/trust.ts';
import { read, write } from '../lib/storage.ts';
import { Relays } from './relays.ts';
import type { Socket } from './relays.ts';
import type { Answer, Ask } from './worker.ts';

/** A report made on this phone. The key stays here, so it can be fixed or taken back. */
export interface Mine {
  secret: string;
  /** The public half, which goes out with the report. */
  key: string;
  cell: string;
  prices: Prices;
  at: number;
  /** Null until the proof of work is done. */
  event: RelayEvent | null;
  /** At least one relay has it. */
  sent: boolean;
}

export type SendResult = 'shared' | 'waiting' | 'refused';

const now = () => Math.floor(Date.now() / 1000);
const BATCH_MS = 60;

export class Board {
  /** By station, then by event id. */
  private reports = new Map<string, Map<string, Report>>();
  private seen = new Set<string>();
  private queue: unknown[] = [];
  private queueTimer: ReturnType<typeof setTimeout> | undefined;
  private worker: Worker;
  private jobs = new Map<number, (event: RelayEvent) => void>();
  private jobCount = 0;
  private listeners = new Set<() => void>();
  private mine: Record<string, Mine>;
  /** Take-back notes that no relay has yet, kept until one does. */
  private owed: RelayEvent[];
  readonly relays: Relays;
  /** Goes up with every change, so React knows to look again. */
  version = 0;

  constructor(urls: string[]) {
    this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (message: MessageEvent<Answer>) => this.fromWorker(message.data);
    this.relays = new Relays(urls, (url) => new WebSocket(url) as unknown as Socket, (e) => this.fromRelay(e), () => this.changed());
    const kept = read<Record<string, Mine>>('mine', {});
    this.mine = Object.fromEntries(Object.entries(kept).filter(([, m]) => m.at > now() - KEEP_SECONDS));
    this.owed = read<RelayEvent[]>('owed', []).filter((e) => e.created_at > now() - KEEP_SECONDS);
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
      list.push({ station: station.id, prices: mine.prices, at: mine.at, key: mine.key, id: 'mine', cell });
    }
    return latestByKey(list);
  }

  /** Every station with a report this phone knows of, and the square of the map it's in. */
  reported(): { station: string; cell: string }[] {
    const oldest = now() - KEEP_SECONDS;
    const heard = [...this.reports.values()].flatMap((list) => [...list.values()].filter((r) => r.at > oldest).map(({ station, cell }) => ({ station, cell })));
    return [...heard, ...Object.entries(this.mine).map(([station, { cell }]) => ({ station, cell }))];
  }

  myReport = (station: string): Mine | null => this.mine[station] ?? null;

  /**
   * Posts prices for a station, as seen at that time (in seconds). The board shows them right away; the promise
   * says how sending went.
   */
  async post(station: Station, prices: Prices, seen = now()): Promise<SendResult> {
    // The same key as last time replaces this phone's earlier report instead of adding a second voice.
    const before = this.mine[station.id];
    const { secret, key } = before ?? newKey();
    const at = Math.max(Math.min(seen, now()), (before?.at ?? 0) + 1);
    const mine: Mine = { secret, key, cell: geohash(station), prices, at, event: null, sent: false };
    this.keepMine(station.id, mine);
    return this.send(station.id, mine);
  }

  /** Takes this phone's report back everywhere it can. */
  async takeBack(station: Station) {
    const mine = this.mine[station.id];
    if (!mine) return;
    delete this.mine[station.id];
    if (mine.event) this.reports.get(station.id)?.delete(mine.event.id);
    write('mine', this.mine);
    this.changed();
    if (!mine.event) return;
    this.owed.push(...makeWithdrawal(mine.secret, station.id, mine.cell, mine.event.id, Math.max(now(), mine.at + 1)));
    write('owed', this.owed);
    await this.sendWaiting();
  }

  /** What was shared or taken back with no signal goes out as soon as there is one. */
  async sendWaiting() {
    if (this.sending) {
      this.sendAgain = true;
      return;
    }
    this.sending = true;
    for (const event of [...this.owed]) {
      const { accepted } = await this.relays.publish(event);
      if (accepted === 0) continue;
      this.owed = this.owed.filter((e) => e.id !== event.id);
      write('owed', this.owed);
    }
    for (const [station, mine] of Object.entries(this.mine)) {
      if (!mine.sent) await this.send(station, mine);
    }
    this.sending = false;
    if (!this.sendAgain) return;
    this.sendAgain = false;
    await this.sendWaiting();
  }
  private sending = false;
  /** Something was added while the last round was still going out. */
  private sendAgain = false;

  private async send(station: string, mine: Mine): Promise<SendResult> {
    if (!mine.event) {
      mine.event = await this.make(station, mine);
      // Changed or taken back while the work was being done.
      if (this.mine[station] !== mine) return 'shared';
      this.keepMine(station, mine);
    }
    const { accepted, reasons } = await this.relays.publish(mine.event);
    if (accepted === 0) return reasons.length > 0 && navigator.onLine ? 'refused' : 'waiting';
    if (this.mine[station] === mine) {
      mine.sent = true;
      this.keepMine(station, mine);
    }
    return 'shared';
  }

  private keepMine(station: string, mine: Mine) {
    this.mine[station] = mine;
    write('mine', this.mine);
    this.changed();
  }

  private make(station: string, mine: Mine): Promise<RelayEvent> {
    const job = ++this.jobCount;
    return new Promise((resolve) => {
      this.jobs.set(job, resolve);
      this.ask({ type: 'make', job, secret: mine.secret, station, cell: mine.cell, prices: mine.prices, at: mine.at });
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
    this.changed();
  }

  private changed() {
    this.version++;
    for (const listener of this.listeners) listener();
  }
}
