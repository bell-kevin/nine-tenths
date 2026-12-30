import { useMemo } from 'react';
import { averageFor } from '../engine/averages.ts';
import type { Averages } from '../engine/averages.ts';
import { miles } from '../engine/geo.ts';
import type { Spot } from '../engine/geo.ts';
import { withOpen } from '../engine/open.ts';
import type { OpenPrices } from '../engine/open.ts';
import { FUELS } from '../engine/prices.ts';
import type { Fuel } from '../engine/prices.ts';
import type { Report } from '../engine/post.ts';
import type { Station } from '../engine/stations.ts';
import { byPrice, judge, standing, usualPrice } from '../engine/trust.ts';
import type { Shown, Standing } from '../engine/trust.ts';
import type { Board } from '../net/board.ts';

/** Prices farther away than this say nothing about what's normal at a station. */
const NEIGHBORS = 50;

export interface Row {
  station: Station;
  distance: number;
  shown: Shown | null;
  standing: Standing;
}

/** Judges every station with a price, for one fuel, against its neighbors and the area's average. */
export function judgeAll(reported: { station: Station; reports: Report[] }[], open: OpenPrices, fuel: Fuel, averages: Averages | null, now: number): Map<string, Shown> {
  const average = (s: Station) => averageFor(averages, fuel, s, s.state)?.tenths ?? null;
  const first = reported.map(({ station, reports }) => ({ station, reports, shown: judge(reports, fuel, average(station)) }));
  const steady = first.filter((f) => f.shown && !f.shown.odd);
  const result = new Map<string, Shown>();
  for (const { station, reports } of first) {
    const others = steady.filter((f) => f.station.id !== station.id && miles(f.station, station) <= NEIGHBORS).map((f) => (f.shown as Shown).tenths);
    const usual = usualPrice(others, average(station));
    const shown = withOpen(judge(reports, fuel, usual), open.get(station.id)?.[fuel], usual, now);
    if (shown) result.set(station.id, shown);
  }
  return result;
}

/** This many stations with the same price from the same owner are worth putting together. */
const ENOUGH = 3;

/**
 * A toll road's owner sets one price for all of its gas stations. Those come
 * as one group, headed by its first station; everything else stays by itself.
 * A price that a person or a camera saw is about that one station, so it's
 * never part of a group.
 */
export function together(rows: Row[]): Row[][] {
  const groups = new Map<string, Row[]>();
  const list: Row[][] = [];
  for (const row of rows) {
    const open = row.shown?.open;
    const key = open?.kind === 'published' ? JSON.stringify([open.name, row.station.name, row.shown?.tenths, row.standing]) : '';
    const group = groups.get(key);
    if (key && group) group.push(row);
    else {
      const fresh = [row];
      list.push(fresh);
      if (key) groups.set(key, fresh);
    }
  }
  return list.flatMap((group) => (group.length >= ENOUGH ? [group] : group.map((row) => [row])));
}

/** Whether this is the lowest price of the last day, or tied with it. */
export const isBest = (row: Row, rows: Row[]) => row.standing === 'today' && row.shown?.tenths === rows[0].shown?.tenths;

export function useRows(stations: Station[], from: Spot, fuel: Fuel, averages: Averages | null, board: Board, version: number, open: OpenPrices, now: number) {
  const reported = useMemo(() => {
    void version;
    return stations.map((station) => ({ station, reports: board.about(station) })).filter((r) => r.reports.length > 0 || open.has(r.station.id));
  }, [stations, board, version, open]);

  const prices = useMemo(() => {
    const all = {} as Record<Fuel, Map<string, Shown>>;
    for (const f of FUELS) all[f] = judgeAll(reported, open, f, averages, now);
    return all;
  }, [reported, open, averages, now]);

  const rows = useMemo(
    () =>
      stations
        .map((station): Row => {
          const shown = prices[fuel].get(station.id) ?? null;
          return { station, distance: miles(from, station), shown, standing: standing(shown, now) };
        })
        .sort((a, b) =>
          byPrice(
            { standing: a.standing, tenths: a.shown?.tenths ?? 0, distance: a.distance },
            { standing: b.standing, tenths: b.shown?.tenths ?? 0, distance: b.distance },
          ),
        ),
    [stations, prices, fuel, from, now],
  );
  return { rows, prices };
}

