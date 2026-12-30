/** Does the slow arithmetic away from the page: checking signatures and proof of work. */
import { WORK_BITS, makeReport, readReport } from '../engine/post.ts';
import type { RelayEvent, Report } from '../engine/post.ts';
import type { Prices } from '../engine/prices.ts';

export type Ask =
  | { type: 'read'; events: unknown[]; now: number }
  | { type: 'make'; job: number; secret: string; station: string; cell: string; prices: Prices; cash: Prices; at: number };

export type Answer = { type: 'reports'; reports: Report[] } | { type: 'made'; job: number; event: RelayEvent };

self.onmessage = (message: MessageEvent<Ask>) => {
  const ask = message.data;
  if (ask.type === 'read') {
    const reports = ask.events.map((e) => readReport(e, ask.now)).filter((r) => r !== null);
    if (reports.length > 0) self.postMessage({ type: 'reports', reports } satisfies Answer);
  } else {
    const event = makeReport(ask.secret, ask.station, ask.cell, ask.prices, ask.at, WORK_BITS, ask.cash);
    self.postMessage({ type: 'made', job: ask.job, event } satisfies Answer);
  }
};
