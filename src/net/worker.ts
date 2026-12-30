/** Does the slow arithmetic away from the page: checking signatures and proof of work. */
import type { Said } from '../engine/changes.ts';
import { WORK_BITS, makeChange, makeReport, readChange, readReport } from '../engine/post.ts';
import type { RelayEvent, Report } from '../engine/post.ts';
import type { Prices } from '../engine/prices.ts';

export type Ask =
  | { type: 'read'; events: unknown[]; now: number }
  | { type: 'make'; job: number; secret: string; station: string; cell: string; prices: Prices; cash: Prices; at: number }
  | { type: 'say'; job: number; secret: string; station: string; cell: string; said: Said; at: number };

type ReadChange = NonNullable<ReturnType<typeof readChange>>;

export type Answer = { type: 'reports'; reports: Report[]; changes: ReadChange[] } | { type: 'made'; job: number; event: RelayEvent };

self.onmessage = (message: MessageEvent<Ask>) => {
  const ask = message.data;
  if (ask.type === 'read') {
    const reports = ask.events.map((e) => readReport(e, ask.now)).filter((r) => r !== null);
    const changes = ask.events.map((e) => readChange(e, ask.now)).filter((c) => c !== null);
    if (reports.length + changes.length > 0) self.postMessage({ type: 'reports', reports, changes } satisfies Answer);
  } else {
    const event = ask.type === 'say' ? makeChange(ask.secret, ask.station, ask.cell, ask.said, ask.at) : makeReport(ask.secret, ask.station, ask.cell, ask.prices, ask.at, WORK_BITS, ask.cash);
    self.postMessage({ type: 'made', job: ask.job, event } satisfies Answer);
  }
};
