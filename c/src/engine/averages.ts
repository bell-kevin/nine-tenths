/** The government's weekly averages, and which one applies to a spot. */
import { miles } from './geo.ts';
import type { Spot } from './geo.ts';
import { FREE } from './prices.ts';
import type { Fuel } from './prices.ts';
import { isIsland } from './islands.ts';

export interface Averages {
  /** Mondays, oldest first. */
  weeks: string[];
  /** Dollars per gallon, one per week, by EIA's area code. */
  areas: Record<string, Partial<Record<Fuel, (number | null)[]>>>;
}

export interface LocalAverage {
  tenths: number;
  /** Cents up or down from the week before, or null when that isn't known. */
  change: number | null;
  week: string;
  /** The day it's from, such as "Dec 21", when a newer one should have been here by now. */
  day: string;
  area: string;
}

/** A new week comes out every Tuesday, so when all is well the newest Monday is ten days ago at most. */
const CURRENT_DAYS = 10;
/** An older one is only worth a comparison that says what day it's from, and after three weeks not even that: late in 2026 regular fell by 50 cents in that time. */
const COMPARE_DAYS = 21;
/** It can tell a slip from a price for twice as long: regular fell by 19 percent in six weeks, and a fifth under the average still counts as possible. */
const CHECK_DAYS = 42;

export const dayText = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const ageInDays = (week: string, now: number) => (now - Date.parse(`${week}T12:00:00Z`) / 1000) / 86400;

const CITIES: [code: string, name: string, lat: number, lng: number][] = [
  ['YBOS', 'Boston', 42.36, -71.06],
  ['YORD', 'Chicago', 41.88, -87.63],
  ['YCLE', 'Cleveland', 41.5, -81.69],
  ['YDEN', 'Denver', 39.74, -104.99],
  ['Y44HO', 'Houston', 29.76, -95.37],
  ['Y05LA', 'Los Angeles', 34.05, -118.24],
  ['YMIA', 'Miami', 25.77, -80.19],
  ['Y35NY', 'New York City', 40.71, -74.01],
  ['Y05SF', 'San Francisco', 37.77, -122.42],
  ['Y48SE', 'Seattle', 47.61, -122.33],
];
const CITY_REACH = 25;

const STATES: Record<string, [string, string]> = {
  CA: ['SCA', 'California'],
  CO: ['SCO', 'Colorado'],
  FL: ['SFL', 'Florida'],
  MA: ['SMA', 'Massachusetts'],
  MN: ['SMN', 'Minnesota'],
  NY: ['SNY', 'New York'],
  OH: ['SOH', 'Ohio'],
  TX: ['STX', 'Texas'],
  WA: ['SWA', 'Washington'],
};

const REGIONS: [code: string, name: string, states: string][] = [
  ['R1X', 'New England', 'CT ME MA NH RI VT'],
  ['R1Y', 'Central Atlantic', 'DE DC MD NJ NY PA'],
  ['R1Z', 'Lower Atlantic', 'FL GA NC SC VA WV'],
  ['R20', 'Midwest', 'IL IN IA KS KY MI MN MO NE ND OH OK SD TN WI'],
  ['R30', 'Gulf Coast', 'AL AR LA MS NM TX'],
  ['R40', 'Rocky Mountain', 'CO ID MT UT WY'],
  ['R5XCA', 'West Coast', 'AK AZ HI NV OR WA'],
  ['R50', 'West Coast', 'AK AZ CA HI NV OR WA'],
];

/** The closest fit first: the city, then the state, then the region, then the country. The averages leave out the islands, where gas costs a lot more. */
export function areasFor(spot: Spot, state: string): [code: string, name: string][] {
  if (isIsland(state)) return [];
  const found: [string, string][] = [];
  for (const [code, name, lat, lng] of CITIES) {
    if (miles(spot, { lat, lng }) <= CITY_REACH) found.push([code, name]);
  }
  if (STATES[state]) found.push(STATES[state]);
  for (const [code, name, states] of REGIONS) {
    if (states.split(' ').includes(state)) found.push([code, name]);
  }
  found.push(['NUS', 'US']);
  return found;
}

/** Gas without ethanol has no average of its own. It runs about a fifth over regular, which is enough to tell a slip. */
const FREE_OVER_REGULAR = 1.2;
/** About what a fuel costs here, for telling whether a price can be right. */
export function aboutUsual(averages: Averages | null, fuel: Fuel, spot: Spot, state: string, now = Date.now() / 1000): number | null {
  const average = newest(averages, fuel === FREE ? 'regular' : fuel, spot, state);
  if (!average || ageInDays(average.week, now) > CHECK_DAYS) return null;
  return Math.round(average.tenths * (fuel === FREE ? FREE_OVER_REGULAR : 1));
}

/** The average to show beside a price, for as long as it says something about today. */
export function averageFor(averages: Averages | null, fuel: Fuel, spot: Spot, state: string, now = Date.now() / 1000): LocalAverage | null {
  const average = newest(averages, fuel, spot, state);
  if (!average) return null;
  const age = ageInDays(average.week, now);
  return age > COMPARE_DAYS ? null : { ...average, day: age > CURRENT_DAYS ? dayText(average.week) : '' };
}

function newest(averages: Averages | null, fuel: Fuel, spot: Spot, state: string): Omit<LocalAverage, 'day'> | null {
  if (!averages) return null;
  for (const [code, name] of areasFor(spot, state)) {
    const series = averages.areas[code]?.[fuel];
    if (!series) continue;
    let last = series.length - 1;
    // Diesel and gasoline can come out a day apart, so the newest week may be blank.
    if (series[last] == null) last--;
    const now = series[last];
    if (now == null) continue;
    const before = series[last - 1];
    return {
      tenths: Math.round(now * 1000),
      change: before == null ? null : Math.round((now - before) * 100),
      week: averages.weeks[last],
      area: name,
    };
  }
  return null;
}
