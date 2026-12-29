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
    const others = steady.filter((f) => f.station.id !== station.id).map((f) => (f.shown as Shown).tenths);
    const usual = usualPrice(others, average(station));
    const shown = withOpen(judge(reports, fuel, usual), open.get(station.id)?.[fuel], usual, now);
    if (shown) result.set(station.id, shown);
  }
  return result;
}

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

