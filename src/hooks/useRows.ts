import { useMemo } from 'react';
import { aboutUsual } from '../engine/averages.ts';
import type { Averages } from '../engine/averages.ts';
import { miles } from '../engine/geo.ts';
import type { Spot } from '../engine/geo.ts';
import { isMaverik, nitroFor } from '../engine/nitro.ts';
import type { NitroPrice, NitroPrices } from '../engine/nitro.ts';
import { withOpen } from '../engine/open.ts';
import type { OpenPrices } from '../engine/open.ts';
import { FREE, FUELS } from '../engine/prices.ts';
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
  /** Without a price for the chosen fuel: one that this station has for another fuel. */
  other?: { fuel: Fuel; shown: Shown };
  /** What the chosen fuel is with Nitro. It has no say in the order, or in which price is the lowest. */
  nitro?: NitroPrice;
  /** What gas without ethanol is there, when another fuel is picked. */
  free?: Shown;
  /** Nobody has shared a price for the fuel that's picked, gas without ethanol, but the map says it's sold here. */
  sells?: boolean;
}

export type AllPrices = Record<Fuel, Map<string, Shown>>;

/** What a station has when it has nothing for the chosen fuel. */
export function otherAt(prices: AllPrices, fuel: Fuel, id: string): Row['other'] {
  for (const f of FUELS) {
    const shown = f === fuel ? undefined : prices[f].get(id);
    if (shown) return { fuel: f, shown };
  }
  return undefined;
}

/** For rows that have no price at all for the chosen fuel: the other fuel with the most prices, so that they don't look like there's nothing. */
export function otherFuel(rows: Row[], prices: AllPrices, fuel: Fuel): { fuel: Fuel; count: number } | null {
  if (rows.some((r) => r.shown)) return null;
  const counts = FUELS.filter((f) => f !== fuel).map((f) => ({ fuel: f, count: rows.filter((r) => prices[f].has(r.station.id)).length }));
  const best = counts.sort((a, b) => b.count - a.count)[0];
  return best.count > 0 ? best : null;
}

/** Judges every station with a price, for one fuel, against its neighbors and the area's average. */
export function judgeAll(reported: { station: Station; reports: Report[] }[], open: OpenPrices, fuel: Fuel, averages: Averages | null, now: number): Map<string, Shown> {
  const average = (s: Station) => aboutUsual(averages, fuel, s, s.state, now);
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

/** The prices with Nitro, at the stations that have them. */
export function judgeNitro(reported: { station: Station; nitro: Report[] }[], open: OpenPrices, prices: AllPrices, averages: Averages | null, now: number): NitroPrices {
  const result: NitroPrices = new Map();
  for (const { station, nitro } of reported) {
    const posted = open.get(station.id) ?? {};
    // The map can still have a Maverik under the name it had before, and a camera's list knows better.
    if (!isMaverik(station) && !FUELS.some((f) => posted[f]?.nitro)) continue;
    const here: Partial<Record<Fuel, NitroPrice>> = {};
    for (const fuel of FUELS) {
      const price = nitroFor(nitro, posted[fuel], prices[fuel].get(station.id) ?? null, fuel, aboutUsual(averages, fuel, station, station.state, now), now);
      if (price) here[fuel] = price;
    }
    if (Object.keys(here).length > 0) result.set(station.id, here);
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
    return stations.map((station) => ({ station, reports: board.about(station), nitro: board.about(station, true) })).filter((r) => r.reports.length + r.nitro.length > 0 || open.has(r.station.id));
  }, [stations, board, version, open]);

  const prices = useMemo(() => {
    const all = {} as AllPrices;
    for (const f of FUELS) all[f] = judgeAll(reported, open, f, averages, now);
    return all;
  }, [reported, open, averages, now]);

  const nitro = useMemo(() => judgeNitro(reported, open, prices, averages, now), [reported, open, prices, averages, now]);

  const rows = useMemo(
    () =>
      stations
        .map((station): Row => {
          const shown = prices[fuel].get(station.id) ?? null;
          return { station, distance: miles(from, station), shown, standing: standing(shown, now), other: shown ? undefined : otherAt(prices, fuel, station.id), free: fuel === FREE ? undefined : prices[FREE].get(station.id), sells: fuel === FREE && !shown && station.ethanolfree, nitro: nitro.get(station.id)?.[fuel] };
        })
        .sort(
          (a, b) =>
            // Without a price, the few that are known to have gas without ethanol come first.
            (a.standing === b.standing ? Number(b.sells ?? false) - Number(a.sells ?? false) : 0) ||
            byPrice(
              { standing: a.standing, tenths: a.shown?.tenths ?? 0, distance: a.distance },
              { standing: b.standing, tenths: b.shown?.tenths ?? 0, distance: b.distance },
            ),
        ),
    [stations, prices, nitro, fuel, from, now],
  );
  return { rows, prices, nitro };
}

