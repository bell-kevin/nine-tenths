/**
 * Makes sense of the text on a price sign: which numbers are prices, which fuel
 * each one belongs to, and which digits aren't certain. It never fills in a
 * digit it isn't sure of; the person does.
 */
import { COMMON, FREE, FUELS } from '../engine/prices.ts';
import type { Fuel } from '../engine/prices.ts';
import { brandsOn } from '../engine/where.ts';
import type { Box } from './image.ts';
import type { Line } from './ocr.ts';

/** The area's average for each fuel, in tenths of a cent, when it's known. */
export type Usual = Partial<Record<Fuel, number | null>>;

export interface SignPrice {
  fuel: Fuel;
  /** Three digits, with ? where the reader wasn't sure: "3?9". */
  digits: string;
  /** The same three digits as they were read, sure or not, and how sure each one is from 0 to 1. For comparing pictures. */
  read: string;
  sure: number[];
  /** Where it is in the picture. */
  box: Box;
}

export interface SignReading {
  prices: SignPrice[];
  /** The prices and the fuel names beside them, for cutting out the part of the picture worth showing. */
  boxes: Box[];
  /** The fuels were worked out from the order of the prices, because no names could be read. */
  guessedFuels: boolean;
  /** What each fuel costs with cash, where the sign says that's less. */
  cash: SignPrice[];
  /** The sign has two prices for a fuel without saying what the lower one is for. The higher one is used. */
  twoPrices: boolean;
  /** Everything read, for matching the station's name. */
  words: string[];
  /** Every fuel named on it, with or without a price that could be read. */
  named: Fuel[];
  /** Which of its two prices a Maverik sign is showing, when that word could be read. */
  lit: Lit | null;
  /** What each fuel costs with Nitro. Only for a Maverik sign, which takes together.ts to tell. */
  nitro: SignPrice[];
}

/** Maverik's signs take turns: CREDIT for the price everyone pays, and NITRO for the lower one. */
export type Lit = 'credit' | 'nitro';

type Label = Fuel | 'other';

/** A price number or a fuel name, somewhere on the sign. */
export interface Spot {
  left: number;
  right: number;
  top: number;
  bottom: number;
  height: number;
}
export interface Price extends Spot {
  digits: string;
  read: string;
  sure: number[];
  value: number;
  /** Had another digit in front, so it could be part of a bigger number. */
  stray: boolean;
  /** Came with a point or something that could be the raised nine, as prices do. */
  shaped: boolean;
  /** Which of the line's characters its three digits are. */
  places: number[];
  box: Box;
}
interface Name extends Spot {
  label: Label;
  /** 1 for a real fuel name, less for a word that only might be one. */
  weight: number;
  /** "Unleaded Plus" or "Regular Plus": midgrade at most stations, but the only regular some have. */
  either: boolean;
  box: Box;
}

/** A digit counts as read from here up. */
export const SURE = 0.75;
/** Digits that glowing or worn signs make look like letters. */
const LOOKALIKE: Record<string, string> = { O: '0', o: '0', D: '0', Q: '0', I: '1', l: '1', i: '1', Z: '2', z: '2', S: '5', s: '5', G: '6', b: '6', T: '7', B: '8' };

/**
 * Gas without ethanol, which has no one name: "Ethanol free 90", "Unleaded non-ethanol", "No ethanol 91", "E0", "Rec 90"
 * for boats and mowers, and "Clear" in the Midwest. "Clear diesel" is diesel, and "Clear flex" is full of ethanol.
 */
const GRADE = 'PREMIUM|PREM|SUPER|REGULAR|REG|UNLEADED|UNL|PLUS|MIDGRADE|MARINE|8[5-9]|9[0-4]|GAS|GASOLINE|FUEL|OCTANE';
const FREE_WORDS = 'ETHANOLFREE|FREEOFETHANOL|NON?ETHANOL|NON?ETH|ZEROETHANOL|0ETHANOL|WITHOUTETHANOL|E0|RECREATIONAL|RECREATION|REC';
const FREE_NAMES = new RegExp(`^((${GRADE})*(${FREE_WORDS})(${GRADE}|${FREE_WORDS})*|CLEAR|CLEAR(${GRADE})+|(${GRADE})+CLEAR)$`);
const NAMES: [RegExp, Label][] = [
  // Before all others: whatever grade it is, its price must never pass for that grade's.
  [FREE_NAMES, FREE],
  // "Ethanol" by itself is half a name: the price can be for gas with a lot of it.
  [/^(E85|E15|E20|88|ECO|UNLEADED88|FLEX|FLEXFUEL|CLEARFLEX|PROPANE|KEROSENE|KERO|DEF|ETHANOL|RACING|RACE|LPG|CNG|WASH|CARWASH|MARINE)$/, 'other'],
  [/^(DIESEL|DSL|DIESE|IESEL|DEISEL|DIESEL2|2DIESEL|ULSD|BIODIESEL|AUTODIESEL|TRUCKDIESEL|DIESELNO2)$/, 'diesel'],
  [/^(PREMIUM|PREM|SUPREME|SUPER|SUPERUNLEADED|PREMIUMUNLEADED|VPOWER|ULTIMATE|HIGHPERFORMANCE|91|92|93|SUPREMEPLUS)$/, 'premium'],
  [/^(MIDGRADE|MID|PLUS|UNLEADEDPLUS|PERFORMANCEPLUS|SPECIAL|89|90|MIDGRADEPLUS|REGULARPLUS|EXTRA)$/, 'midgrade'],
  [/^(REGULAR|REG|UNLEADED|UNL|UNLD|REGULARUNLEADED|REGUNLEADED|85|86|87|UNLEAD|UNLEADE|NOLEAD)$/, 'regular'],
];
const SLOGAN = /\b(AVAILABLE|AVAIL|HERE|SOLD|SELL|NOW|INSIDE|PUMPS?)\b/;
/** "Gasoline 2.29, Diesel 2.29" means regular, but it's more often just the sign's heading. */
const HEADING = /^(GAS|GASOLINE)$/;
/** Words that keep a fuel name company. "Unleaded detergent gasoline" is a slogan; "clean regular cash" is a name. */
const COMPANY = /^(GAS|GASOLINE|FUEL|SELF|FULL|SERVE|CASH|CREDIT|DEBIT|CARD|PRICE|CLEAN|NO|NO2|TAX|INCL|GRADE|EASY|PAY|WITH|OCTANE|SYNERGY|[0-9]+)$/;
const LONG_NAMES: [string, Label][] = [['PLUS', 'midgrade'], ['REGULAR', 'regular'], ['UNLEADED', 'regular'], ['MIDGRADE', 'midgrade'], ['PREMIUM', 'premium'], ['SUPREME', 'premium'], ['DIESEL', 'diesel'], ['PROPANE', 'other'], ['KEROSENE', 'other'], ['ETHANOL', 'other'], ['NOETHANOL', FREE], ['NONETHANOL', FREE], ['ETHANOLFREE', FREE]];

/** Letters that look alike from across a road. Mixing them up is half a slip. */
const ALIKE = ['0ODQC', '1ILTJ', '5S', '8B', 'EF', 'UVN', 'MNW', 'HN', 'RPA', 'GC', 'LE', 'LH'];
const cost = (a: string, b: string) => (a === b ? 0 : ALIKE.some((set) => set.includes(a) && set.includes(b)) ? 0.5 : 1);

/** How many letters differ, up to a limit worth caring about. */
export function slips(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + cost(a[i - 1], b[j - 1]));
    row = next;
  }
  return row[b.length];
}

/** The fuel a piece of text names, if it names one. */
export function nameOf(text: string): Label | null {
  const letters = text.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!letters) return null;
  const whole = letters.replace(/ /g, '');
  for (const [pattern, label] of NAMES) if (pattern.test(whole)) return label;
  let found: Label | null = null;
  let known = 0;
  // "Weekend special" and "Exit 89" aren't fuel names; only those words alone are.
  const vague = /^(SPECIAL|EXTRA|MID|REC|RACE|MARINE|CLEAR|8[5-9]|9[0-3])$/;
  // "UNLEADED PLUS" is midgrade and "SUPER UNLEADED" is premium, so a plainer "regular" gives way.
  for (const word of letters.split(' ')) {
    if (COMPANY.test(word) || NAMES.some(([pattern]) => pattern.test(word))) known += word.length;
    for (const [pattern, label] of NAMES) {
      if (pattern.test(word) && !(vague.test(word) && letters.length > word.length + 4) && (found === null || found === 'regular' || label === 'other')) found = label;
    }
  }
  if (found === 'other' && slips(whole, 'ETHANOLFREE') <= 2) return FREE;
  if (found) return known >= whole.length * 0.6 ? found : null;
  if (whole.length < 4 || whole.length > 12) return null;
  let closest: Label | null = null;
  let least = Infinity;
  for (const [name, label] of LONG_NAMES) {
    // "10 ethanol" is two slips away from "no ethanol", and means the opposite.
    if (name.startsWith('NO') && !/^[NMH]/.test(whole)) continue;
    const wrong = slips(whole, name);
    if (wrong < least && wrong <= (name.length >= 7 ? 2 : name.length >= 6 ? 1.5 : 0.5)) {
      least = wrong;
      closest = label;
    }
  }
  return closest;
}

/** Boxes come out a little bigger than the letters in them. */
const AIR = 0.1;

/** Where part of a line stands once the whole picture is turned level. */
function spotOf(box: Box, tilt: number, from = 0, to = 1): Spot {
  const x = box.x * Math.cos(tilt) + box.y * Math.sin(tilt);
  const y = box.y * Math.cos(tilt) - box.x * Math.sin(tilt);
  const left = x - box.width / 2;
  const height = box.height * (1 - 2 * AIR);
  return { left: left + box.width * from, right: left + box.width * to, top: y - height / 2, bottom: y + height / 2, height };
}

/** How far the sign leans in the picture: the middle one of its lines' angles, longer lines counting for more. */
export function tiltOf(lines: Line[]): number {
  const angles = lines.filter((l) => l.box.width > l.box.height * 1.5).map((l) => ({ angle: l.box.angle, weight: l.box.width }));
  angles.sort((a, b) => a.angle - b.angle);
  let left = angles.reduce((sum, a) => sum + a.weight, 0) / 2;
  for (const { angle, weight } of angles) {
    left -= weight;
    if (left <= 0) return angle;
  }
  return 0;
}

/** The raised nine, however it came out: 9, 8, a slash or all of 9/10, a percent sign. */
const NINE = /^ ?[.]? ?(9 ?\/? ?1?0?|8|9?%|1?\/?10|[gq°d])?/;

/** Finds prices in one line: 3.49, 3 49, 3499, 349 with a small 9, or several run together. */
export function pricesIn(line: Line, low: number, high: number, tilt = 0): Price[] {
  const chars = line.characters;
  const digitCount = chars.filter((c) => /\d/.test(c.text)).length;
  const mostlyNumber = digitCount * 2 >= chars.filter((c) => /[0-9A-Za-z]/.test(c.text)).length;
  const sure = chars.map((c) => (mostlyNumber && LOOKALIKE[c.text] ? Math.min(c.sure, 0.7) : c.sure));
  const text = chars.map((c) => (mostlyNumber ? (LOOKALIKE[c.text] ?? c.text) : c.text)).join('');
  const found: Price[] = [];
  const add = (places: number[], end: number, trusted = true, stray = false) => {
    const value = Number(places.map((i) => text[i]).join('')) * 10 + 9;
    if (value < low || value > high) return;
    const from = Math.max(0, chars[places[0]].at - 0.5 / chars.length);
    const to = Math.min(1, chars[end - 1].at + 0.5 / chars.length);
    const { box } = line;
    const along = ((from + to) / 2 - 0.5) * box.width;
    found.push({
      ...spotOf(box, tilt, from, to),
      digits: places.map((i) => (trusted && sure[i] >= SURE ? text[i] : '?')).join(''),
      read: places.map((i) => text[i]).join(''),
      sure: places.map((i) => (trusted ? sure[i] : 0)),
      value,
      stray,
      shaped: end > places[2] + 1 || text.slice(places[0], places[1]).includes('.'),
      places,
      box: { ...box, x: box.x + along * Math.cos(box.angle), y: box.y + along * Math.sin(box.angle), width: (to - from) * box.width },
    });
  };
  // A phone number isn't two prices.
  if (/\d{3}-\d{3}/.test(text)) return found;
  const nineAfter = (end: number) => NINE.exec(text.slice(end))?.[0].length ?? 0;

  // With a point there's no doubt which digits count: the one before it and the two after.
  const pointed = [...text.matchAll(/(\d) ?[.] ?(\d) ?(\d)/g)];
  if (pointed.length > 0) {
    for (const m of pointed) {
      const places = [...m[0]].flatMap((c, j) => (/\d/.test(c) ? [m.index + j] : []));
      const end = m.index + m[0].length;
      const before = text[m.index - 1] ?? '';
      const cents = /^\d/.test(text.slice(end)) && pointed.length === 1 ? 1 : nineAfter(end);
      // A digit in front is the raised nine of the price before, or the edge of the frame read as a 1.
      add(places, Math.min(text.length, end + cents), !/\d/.test(before) || before === '1' || pointed.length > 1, /\d/.test(before) && pointed.length === 1);
    }
    // Side by side, one price's point can come out and the other's not: "280 4.449".
    for (const m of mostlyNumber ? text.matchAll(/(?<![^ ])\d{3}(?=9? |9?$)/g) : []) {
      const places = [0, 1, 2].map((i) => m.index + i);
      if (pointed.every((p) => places[2] < p.index || places[0] > p.index + p[0].length)) add(places, places[2] + 1 + (text[places[2] + 1] === '9' ? 1 : 0));
    }
    return found;
  }
  if (!mostlyNumber) return found;

  for (const m of text.matchAll(/\d(?: ?\d)*/g)) {
    // Digits stuck to a letter are part of something else, or of a price half hidden behind a pole.
    if (/[A-Za-z]/.test(text[m.index - 1] ?? '')) continue;
    const digits = [...m[0]].flatMap((c, j) => (/\d/.test(c) ? [m.index + j] : []));
    const end = m.index + m[0].length;
    const nine = nineAfter(end);
    const n = digits.length;
    const at = (i: number) => text[digits[i]];
    const alike = (a: number, b: number) => Math.abs(digitsAt(text, digits, a) - digitsAt(text, digits, b)) < 80;
    if (n === 3) add(digits, end + nine);
    else if (n === 4 && at(0) === '1' && nine > 0 && low > 2000) add(digits.slice(1), end + nine, true, true);
    // Three digits and the raised nine, which is small and often comes out as something else. If that one is certain
    // and isn't a 9 or the 8 it looks like, a digit has slipped in somewhere.
    else if (n === 4) add(digits.slice(0, 3), end + nine, /[98]/.test(at(3)) || sure[digits[3]] < 0.9);
    else if (n === 5 && at(3) === '9') add(digits.slice(0, 3), end + nine);
    else if (n === 6 && at(3) === '9' && at(4) === '1') add(digits.slice(0, 3), end);
    else if ((n === 6 || n === 9) && alike(0, 3)) for (let i = 0; i < n; i += 3) add(digits.slice(i, i + 3), digits[i + 2] + 1);
    else if ((n === 7 || n === 8 || n === 11 || n === 12) && /[98]/.test(at(3)) && alike(0, 4)) for (let i = 0; i + 2 < n; i += 4) add(digits.slice(i, i + 3), digits[i + 2] + 1);
  }
  return found;
}

const digitsAt = (text: string, places: number[], from: number) => Number(places.slice(from, from + 3).map((p) => text[p]).join(''));

/** Everything in a line that could be a price, whatever the area's prices are. */
export const anyPrices = (line: Line) => pricesIn(line, 1000, 9999);
export const looksLikePrice = (line: Line) => anyPrices(line).length > 0;

const overlap = (aFrom: number, aTo: number, bFrom: number, bTo: number) => (Math.min(aTo, bTo) - Math.max(aFrom, bFrom)) / Math.min(aTo - aFrom, bTo - bFrom);
const spaceBetween = (aFrom: number, aTo: number, bFrom: number, bTo: number) => Math.max(0, Math.max(aFrom, bFrom) - Math.min(aTo, bTo));
const middle = (s: Spot) => (s.top + s.bottom) / 2;

/** True when two small lines are one under the other, close enough to be read as one. */
function stacked(upper: Spot, lower: Spot): boolean {
  const tall = Math.max(upper.height, lower.height);
  const apart = middle(lower) - middle(upper);
  return Math.min(upper.height, lower.height) > tall * 0.55 && apart > tall * 0.5 && apart < tall * 1.7 && overlap(upper.left, upper.right, lower.left, lower.right) > 0.5;
}

/** The next word on the same line, which came out as a piece of text of its own. */
const beside = (a: Spot, b: Spot) => overlap(a.top, a.bottom, b.top, b.bottom) > 0.6 && spaceBetween(a.left, a.right, b.left, b.right) < Math.min(a.height, b.height);
const around = (a: Spot, b: Spot) => ({ left: Math.min(a.left, b.left), right: Math.max(a.right, b.right), top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom) });

interface Paying extends Spot {
  pay: 'cash' | 'card';
}

/** What a piece of text says about paying. "Cash/Fuel Stop Card" goes over the cash price, and "Credit/Debit" over the card price. */
export function payOf(text: string): 'cash' | 'card' | 'both' | null {
  const letters = text.toUpperCase();
  if (/\bCASH\b/.test(letters)) return /\bCREDIT\b/.test(letters) ? 'both' : 'cash';
  return /\b(CREDIT|DEBIT|CARDS?)\b/.test(letters) ? 'card' : null;
}

/** The word that a Maverik sign has lit. Those are hard to read, so a slip is fine; with both there's no telling. */
function litOn(lines: Line[], first?: Sign, second?: Sign): Lit | null {
  if (first && second) {
    // The word belongs to the sign it's on, which can be the other one.
    const away = (l: Line, { prices, tilt }: Sign) => Math.min(...prices.map((p) => Math.hypot(spotOf(l.box, tilt).left - p.left, middle(spotOf(l.box, tilt)) - middle(p)) / p.height));
    return litOn(lines.filter((l) => away(l, first) < away(l, second)));
  }
  const words = lines.flatMap((l) => l.text.toUpperCase().replace(/0/g, 'O').replace(/1/g, 'I').split(/[^A-Z]+/));
  const nitro = words.some((w) => w.length >= 4 && slips(w, 'NITRO') <= 1);
  const credit = words.some((w) => w.length >= 5 && slips(w, 'CREDIT') <= 1.5);
  return nitro === credit ? null : nitro ? 'nitro' : 'credit';
}

/** Where the sign says "cash" and "credit". One line can name both, over two columns of prices. */
const payingIn = (lines: Line[], tilt: number): Paying[] =>
  lines.flatMap((line) => {
    const pay = payOf(line.text);
    if (pay === null) return [];
    if (pay !== 'both') return [{ ...spotOf(line.box, tilt), pay }];
    return [...line.text.matchAll(/\S+/g)].flatMap((m) => {
      const word = payOf(m[0]);
      return word === 'cash' || word === 'card' ? [{ ...spotOf(line.box, tilt, m.index / line.text.length, (m.index + m[0].length) / line.text.length), pay: word }] : [];
    });
  });

/** The fuel names on the sign, with names in two lines put together and lines that hold several names taken apart. */
function namesIn(lines: Line[], prices: Price[], tilt: number, cashWords: boolean): Name[] {
  const names: Name[] = [];
  const spots = lines.map((line) => ({ text: line.text.toUpperCase().trim(), spot: spotOf(line.box, tilt) }));
  lines.forEach((line, n) => {
    // A name in front of its price on the same line covers only the front of the line.
    const words = line.text.replace(/\$? ?\d ?[.] ?\d.*$/, '').replace(/\d{3,}.*$/, '');
    const part = words.length < line.text.length ? words.length / line.text.length : 1;
    const spot = spotOf(line.box, tilt, 0, part);

    // "UNLEADED MID-GRADE PREMIUM" across the top of three prices is three names.
    const over = prices.filter((p) => (p.left + p.right) / 2 > spot.left && (p.left + p.right) / 2 < spot.right && overlap(spot.top, spot.bottom, p.top, p.bottom) < 0.3);
    if (!cashWords && over.length > 1 && part === 1) {
      const pieces = [...line.text.matchAll(/\S+/g)].flatMap((m) => {
        const label = nameOf(m[0]);
        return label ? [{ ...spotOf(line.box, tilt, m.index / line.text.length, (m.index + m[0].length) / line.text.length), label, weight: 1, either: false, box: line.box }] : [];
      });
      if (new Set(pieces.map((p) => p.label)).size > 1) {
        names.push(...pieces);
        return;
      }
    }

    const plain = words.toUpperCase().replace(/[^A-Z]/g, '');
    if (plain === 'PERFORMANCE' && spots.some((s, i) => i !== n && s.text === 'HIGH' && stacked(s.spot, spot))) names.push({ ...spot, label: 'premium', weight: 1, either: false, box: line.box });
    // "Ethanol" over "free", or "non" in front of "ethanol".
    const half = plain === 'ETHANOL' ? spots.find((s, i) => i !== n && /^(FREE|NON?|ZERO|WITHOUT)$/.test(s.text.replace(/[^A-Z]/g, '')) && (stacked(s.spot, spot) || stacked(spot, s.spot) || beside(s.spot, spot))) : undefined;
    if (half) {
      names.push({ ...spot, ...around(spot, half.spot), label: FREE, weight: 1, either: false, box: line.box });
      return;
    }
    // A line that ends in "ethanol-" goes on with "free", and that second line is easy to miss.
    const label = /[-–—]$/.test(words.trim()) && slips(plain, 'ETHANOL') <= (plain.startsWith('ETHA') ? 2 : 1) ? FREE : nameOf(words);
    // "Ethanol-free available" is a board under the prices, and no price's name.
    if (label === FREE && spots.some((s, i) => i !== n && SLOGAN.test(s.text) && (stacked(s.spot, spot) || stacked(spot, s.spot) || beside(s.spot, spot)))) return;
    if (label) names.push({ ...spot, label, weight: 1, either: /^(UNLEADED|REGULAR)PLUS$/.test(plain), box: line.box });
    else if (HEADING.test(plain)) names.push({ ...spot, label: 'regular', weight: 0.4, either: false, box: line.box });
  });
  const real = names.filter((n) => n.weight === 1);
  return joinTwoLineNames(real.some((n) => n.label === 'regular') ? real : names, prices);
}

/** "Premium" over "Unleaded" in small letters is one name in two lines, not two fuels. */
function joinTwoLineNames(names: Name[], prices: Price[]): Name[] {
  const out = [...names];
  // In a row of its own, with a price of its own, each of the two is a name by itself.
  const inRow = (name: Name) => prices.filter((p) => overlap(p.top, p.bottom, name.top, name.bottom) > 0.6);
  const apart = (a: Name, b: Name) => inRow(a).length > 0 && inRow(b).length > 0 && !inRow(a).some((p) => inRow(b).includes(p));
  for (const plain of names) {
    if (plain.label !== 'regular' || plain.weight < 1 || !out.includes(plain)) continue;
    const other = out.find((n) => n !== plain && !apart(n, plain) && (stacked(n, plain) || stacked(plain, n)));
    if (!other) continue;
    out.splice(out.indexOf(plain), 1);
    out.splice(out.indexOf(other), 1, { ...other, ...around(plain, other), either: other.label === 'midgrade' && stacked(plain, other) });
  }
  // "Premium" with "non-ethanol" right under it: whichever grade it is, its price isn't that grade's.
  for (const free of names.filter((n) => n.label === FREE)) {
    const at = out.indexOf(free);
    const grade = out.find((n) => (n.label === 'premium' || n.label === 'midgrade' || n.label === 'regular') && !apart(n, free) && (stacked(n, free) || stacked(free, n)));
    if (at < 0 || !grade) continue;
    out[at] = { ...free, ...around(grade, free) };
    out.splice(out.indexOf(grade), 1);
  }
  return out;
}

/** How likely it is that this name belongs to this price, 0 to 1, going by where it stands. */
function belongs(name: Spot & { weight: number }, price: Price): number {
  const tall = Math.max(price.height, name.height);
  let best = 0;
  const level = 1 - (0.8 * Math.abs(middle(price) - middle(name))) / price.height;
  if (overlap(name.top, name.bottom, price.top, price.bottom) > 0.3) {
    const before = price.left - name.right;
    const after = name.left - price.right;
    if (before > -0.5 * tall) best = level / (1 + Math.max(0, before) / tall / 3);
    else if (after > -0.5 * tall) best = (0.75 * level) / (1 + Math.max(0, after) / tall / 2);
  }
  // Over or under it. A name between two columns of prices stands a little to the side of both.
  const aside = spaceBetween(name.left, name.right, price.left, price.right);
  const over = overlap(name.left, name.right, price.left, price.right) > 0.3 ? 1 : aside < price.height * 0.8 ? 0.6 : 0;
  const gap = spaceBetween(name.top, name.bottom, price.top, price.bottom) / tall;
  if (over > 0 && gap < 1.6) {
    const higher = middle(price) - middle(name);
    if (higher > price.height * 0.3) best = Math.max(best, (0.95 * over) / (1 + gap));
    else if (higher < -price.height * 0.4) best = Math.max(best, (0.7 * over) / (1 + gap));
  }
  return best * name.weight;
}

/** The same price twice in a row, for cash and card or with and without a car wash, is one price as far as names go. */
function rowTwins(prices: Price[]): Map<Price, Price[]> {
  const twins = new Map<Price, Price[]>();
  for (const price of prices) {
    const first = [...twins.keys()].find((p) => p.value === price.value && overlap(p.top, p.bottom, price.top, price.bottom) > 0.6);
    if (first) twins.get(first)?.push(price);
    else twins.set(price, [price]);
  }
  return twins;
}

const MOST_NAMES = 12;

/** Gives each price at most one name and each name at most one price, in the way that fits best overall. */
function pair(all: Price[], names: Name[]): Map<Price, Name> {
  const twins = rowTwins(all);
  const prices = [...twins].map(([p, same]) => (same.length === 1 ? p : { ...p, left: Math.min(...same.map((s) => s.left)), right: Math.max(...same.map((s) => s.right)) }));
  const useful = names
    .map((name) => ({ name, best: Math.max(0, ...prices.map((p) => belongs(name, p))) }))
    .filter((n) => n.best > 0.15)
    .sort((a, b) => b.best - a.best)
    .slice(0, MOST_NAMES)
    .map((n) => n.name);
  // Every set of names already used, with the best way to get there.
  let ways = new Map<number, { score: number; picks: (Name | null)[] }>([[0, { score: 0, picks: [] }]]);
  for (const price of prices) {
    const next = new Map<number, { score: number; picks: (Name | null)[] }>();
    const keep = (used: number, score: number, picks: (Name | null)[]) => {
      if (score > (next.get(used)?.score ?? -1)) next.set(used, { score, picks });
    };
    for (const [used, way] of ways) {
      keep(used, way.score, [...way.picks, null]);
      useful.forEach((name, i) => {
        const fit = used & (1 << i) ? 0 : belongs(name, price);
        if (fit > 0.15) keep(used | (1 << i), way.score + fit, [...way.picks, name]);
      });
    }
    ways = next;
  }
  const best = [...ways.values()].reduce((a, b) => (b.score > a.score ? b : a));
  return new Map([...twins.values()].flatMap((same, i) => (best.picks[i] ? same.map((p) => [p, best.picks[i] as Name] as const) : [])));
}

/** A picture can hold two signs, or a sign and an ad. Groups the prices that stand together. */
export function signsIn(prices: Price[]): Price[][] {
  const groups: Price[][] = [];
  for (const price of prices) {
    const near = groups.filter((g) =>
      g.some((p) => {
        const tall = Math.max(p.height, price.height);
        const short = Math.min(p.height, price.height);
        // In one row, a fuel's name or another word can stand between two of them.
        const reach = overlap(p.top, p.bottom, price.top, price.bottom) > 0.5 ? 4 : 3;
        return tall < short * 2.4 && Math.hypot(spaceBetween(p.left, p.right, price.left, price.right), spaceBetween(p.top, p.bottom, price.top, price.bottom)) < tall * reach;
      }),
    );
    const joined = [price, ...near.flat()];
    for (const g of near) groups.splice(groups.indexOf(g), 1);
    groups.push(joined);
  }
  return groups;
}

/** Prices on one sign are never this many times apart. */
const WIDEST = 1.8;

interface Sign {
  tilt: number;
  prices: Price[];
  names: Name[];
  pairs: Map<Price, Name>;
  cashWords: boolean;
}

/** The signs in a picture. First comes the one with the most fuel names beside its prices; without names, the one with the most numbers shaped like prices. */
function signsFound(lines: Line[], low: number, high: number, turns = false): Sign[] {
  const tilt = tiltOf(lines.filter((l) => pricesIn(l, low, high).length > 0));
  const all = lines
    .flatMap((line) => pricesIn(line, low, high, tilt))
    // The raised 9/10 can come out as a small number of its own, inside the price it belongs to.
    .filter((p, _, list) => !list.some((q) => q.height > p.height * 1.2 && overlap(p.left, p.right, q.left, q.right) > 0.5 && overlap(p.top, p.bottom, q.top, q.bottom) > 0.5));
  const cashWords = !turns && lines.some((l) => payOf(l.text) !== null);
  const found: { sign: Sign; score: number }[] = [];
  for (const prices of signsIn(all)) {
    const names = namesIn(lines, prices, tilt, cashWords);
    const pairs = pair(prices, names);
    const values = prices.map((p) => p.value);
    if (pairs.size === 0 && Math.max(...values) > Math.min(...values) * WIDEST) continue;
    const tall = Math.max(...prices.map((p) => p.height));
    const score = pairs.size * 100 + prices.reduce((sum, p) => sum + (p.shaped ? 10 : 2), 0) + tall / 1000;
    if (score > 0) found.push({ sign: { tilt, prices, names, pairs, cashWords }, score });
  }
  if (found.length === 0) return [{ tilt, prices: [], names: [], pairs: new Map(), cashWords }];
  return found.sort((a, b) => b.score - a.score).map((f) => f.sign);
}

/**
 * Where a price should be but none was found: a fuel is named, and another
 * name's price shows which way to look. Glowing digits with gaps between their
 * dots are easy to miss and easy to read once you know where they are.
 */
export function expected(lines: Line[]): Box[] {
  const [{ names, pairs }] = signsFound(lines, 1000, 9999);
  const found = new Set([...pairs.values()].map((n) => n.label));
  return names.flatMap((name) => {
    if (name.weight < 1 || name.label === 'other' || found.has(name.label)) return [];
    const from = (n: Name) => Math.hypot(n.box.x - name.box.x, n.box.y - name.box.y);
    const guide = [...pairs].filter(([, n]) => n.height < name.height * 1.6 && n.height > name.height * 0.6).sort(([, a], [, b]) => from(a) - from(b))[0];
    if (!guide) return [];
    const [price, other] = guide;
    return [{ ...price.box, x: name.box.x + price.box.x - other.box.x, y: name.box.y + price.box.y - other.box.y }];
  });
}

/** Reads the whole sign. "turns" is for a Maverik's: CREDIT stands between the names of its fuels, and has nothing to do with cash. */
export function readSign(lines: Line[], usual: Usual = {}, turns = false): SignReading {
  const known = FUELS.flatMap((f) => (usual[f] ? [usual[f] as number] : []));
  const low = known.length > 0 ? Math.min(...known) * 0.6 : 1000;
  const high = known.length > 0 ? Math.max(...known) * 1.6 : 9999;
  const [first, ...others] = signsFound(lines, low, high, turns);
  const reading = readOne(first, lines, usual, turns);
  const second = others.find((s) => s.pairs.size > 0);
  return second ? withSecond(reading, readOne(second, lines, usual, turns), first, second, lines) : reading;
}

const isWhole = (digits = '?') => !digits.includes('?');
/** What was read, before any doubts about how it goes with the other prices on its sign. */
const seen = (p: SignPrice) => [...p.read].map((d, i) => (p.sure[i] >= SURE ? d : '?')).join('');
/** With two digits or more in the same places, and the others not read. */
const fits = (part: string, whole = '?') => isWhole(whole) && [...part].filter((d) => d !== '?').length > 1 && [...part].every((d, i) => d === '?' || d === whole[i]);

/**
 * Some stations have a tall sign by the road and a small one at the curb, and one picture can show both. Glowing
 * digits that are being redrawn can miss a part on one of them, so a price that was read whole beats one that
 * wasn't. Where both are whole and say different things, the person is asked. The sign across the street can have
 * a price in common too, so only what two of their prices say makes it one station.
 */
function withSecond(a: SignReading, b: SignReading, first: Sign, second: Sign, lines: Line[]): SignReading {
  const own = { ...a, lit: litOn(lines, first, second) };
  const namedOn = (sign: Sign, reading: SignReading) => {
    const fuels = new Set<Fuel | 'other'>([...sign.pairs.values()].map((n) => n.label));
    return new Map(reading.prices.filter((p) => fuels.has(p.fuel)).map((p) => [p.fuel, p]));
  };
  const [onFirst, onSecond] = [namedOn(first, a), namedOn(second, b)];
  const spare = second.prices.filter((q) => !second.pairs.has(q)).map((q) => q.digits);
  let [same, half, against] = [0, 0, 0];
  for (const [fuel, p] of onFirst) {
    const q = onSecond.get(fuel);
    if (isWhole(seen(p)) && (q ? seen(p) === seen(q) : spare.includes(seen(p)))) same++;
    else if (q && (fits(seen(p), seen(q)) || fits(seen(q), seen(p)))) half++;
    else if (q && isWhole(p.digits) && isWhole(q.digits)) against++;
  }
  const isOn = (sign: Sign, digits: string) => sign.prices.some((q) => q.digits === digits);
  /** Prices that one sign doesn't name and the other doesn't have. With one of those, its names can be one off. */
  const strange = (sign: Sign, other: Sign) => sign.prices.some((q) => isWhole(q.digits) && q.shaped && (sign.pairs.get(q)?.label ?? 'other') === 'other' && !isOn(other, q.digits));
  const brands = brandsOn(a.words);
  if (same === 0 || brands.length > 1 || a.guessedFuels || strange(second, first)) return own;
  /** One station for sure: two prices go together and none says otherwise. */
  const sure = against === 0 && same + half > 1;
  const told = new Map<Fuel, 'second' | 'ask'>();
  const prices = FUELS.flatMap((fuel) => {
    const [p, q] = [a.prices.find((r) => r.fuel === fuel), onSecond.get(fuel)];
    if (!q) return p ?? [];
    if (!p) return sure && isWhole(q.digits) ? (told.set(fuel, 'second'), [q]) : [];
    if (isWhole(seen(p)) && seen(p) === seen(q)) return { ...p, digits: seen(p) };
    if (fits(seen(q), seen(p))) return p;
    if (sure && (fits(seen(p), seen(q)) || (!isWhole(p.digits) && isWhole(q.digits)))) {
      told.set(fuel, 'second');
      return { ...q, digits: seen(q) };
    }
    // Both are whole, and one of them is wrong or belongs to another station.
    if (!isWhole(p.digits) || !isWhole(q.digits) || brands.length === 0) return p;
    told.set(fuel, 'ask');
    return { ...p, digits: '???' };
  });
  if (prices.every((p) => own.prices.some((q) => q.fuel === p.fuel && q.digits === p.digits))) return own;
  const allOnSecond = prices.every((p) => isOn(second, p.digits));
  return {
    ...own,
    prices,
    cash: FUELS.flatMap((f) => (told.get(f) === 'second' ? b : a).cash.find((p) => p.fuel === f) ?? []),
    // What's shown beside the prices is the sign they can all be seen on, or both.
    boxes: told.size === 0 ? a.boxes : allOnSecond ? [...b.boxes, ...second.prices.map((p) => p.box)] : [...a.boxes, ...b.boxes],
    lit: own.lit ?? (sure && litOn(lines) === 'credit' ? 'credit' : null),
  };
}

function readOne({ tilt, prices, pairs, cashWords }: Sign, lines: Line[], usual: Usual, turns: boolean): SignReading {
  const paying = turns ? [] : payingIn(lines, tilt);
  /** What the words right beside or above a price say it's for. */
  const payFor = (price: Price) => {
    const [first] = paying.map((p) => ({ pay: p.pay, fit: belongs({ ...p, weight: 1 }, price) })).sort((a, b) => b.fit - a.fit);
    return first && first.fit > 0.3 ? first.pay : null;
  };

  // Two prices in one row with one name between them, or one above the other: cash and card.
  const named = [...pairs.keys()];
  for (const price of prices) {
    if (pairs.has(price)) continue;
    const close = named.filter((p) => Math.abs(p.value - price.value) <= 1500);
    const inRow = close.filter((p) => overlap(p.top, p.bottom, price.top, price.bottom) > 0.6);
    const inColumn = cashWords ? close.filter((p) => overlap(p.left, p.right, price.left, price.right) > 0.6 && (prices.length === named.length * 2 || (payFor(p) !== null && payFor(price) !== null && payFor(p) !== payFor(price)))) : [];
    const away = (p: Price) => Math.hypot(p.left - price.left, p.top - price.top);
    const partner = (inRow.length > 0 ? inRow : inColumn).sort((x, y) => away(x) - away(y))[0];
    const name = partner && pairs.get(partner);
    if (name && (cashWords || prices.length === named.length * 2)) pairs.set(price, name);
  }

  const byFuel = new Map<Fuel, Price>();
  /** The lower of two prices for one fuel. */
  const lower = new Map<Fuel, Price>();
  /** Prices whose name can't be right. */
  const odd: Price[] = [];
  const labels = new Set([...pairs.values()].map((n) => n.label));
  for (const [price, { label }] of pairs) {
    if (label === 'other') continue;
    const before = byFuel.get(label);
    if (!before) byFuel.set(label, price);
    else if (price.value !== before.value) {
      const [less, more] = price.value < before.value ? [price, before] : [before, price];
      // Two grades of it: the plainer one will do.
      if (label === FREE && !cashWords) {
        byFuel.set(label, less);
        continue;
      }
      // "Unleaded Plus, Performance Plus, High Performance": the first is that brand's regular. The same goes for "Regular, Premium, Super".
      const below = label === 'midgrade' ? 'regular' : label === 'premium' ? 'midgrade' : null;
      if (!cashWords && below && !labels.has(below)) byFuel.set(below, less);
      else if (!cashWords && label === 'regular' && overlap(price.top, price.bottom, before.top, before.bottom) < 0.3) {
        // Half a name, such as the "Unleaded" of "Mid-grade Unleaded", isn't a second regular.
        byFuel.set(label, less);
        odd.push(more);
        continue;
      } else lower.set(label, less);
      byFuel.set(label, more);
    }
  }

  const loose = prices.filter((p) => (!pairs.has(p) || odd.includes(p)) && !p.stray && ![...byFuel.values()].some((q) => q.value === p.value));
  const plus = [...pairs].find(([, name]) => name.either);
  let guesses: [Fuel, Price][] = [];
  if (byFuel.size === 0) {
    // A lone number without a fuel, a point or a raised nine could be the price of milk.
    if (loose.length > 2 || loose.some((p) => p.shaped)) guesses = inOrder(loose, usual);
  } else if (!byFuel.has('regular') && loose.length === 0 && plus && !labels.has('regular')) {
    // That name can have a cash price too, and another "plus" on the sign can be the midgrade.
    const its = [...pairs].flatMap(([p, name]) => (name.either ? [p] : [])).sort((p, q) => q.value - p.value);
    byFuel.set('regular', its[0]);
    if (its.length > 1 && its[1].value < its[0].value) lower.set('regular', its[1]);
    for (const all of [byFuel, lower]) if (its.includes(all.get('midgrade') as Price)) all.delete('midgrade');
  } else if (!byFuel.has('regular') && loose.length === 1 && plus && byFuel.has('premium') && loose[0].value > plus[0].value && loose[0].value < (byFuel.get('premium') as Price).value) {
    // The same brand with one name missing.
    byFuel.set('regular', plus[0]);
    guesses = [['midgrade', loose[0]]];
  } else guesses = whatIsLeft(loose, byFuel, usual);
  for (const [fuel, price] of guesses) byFuel.set(fuel, price);

  // Without a word about cash, the lower price could be for members or with a car wash.
  const cash = cashWords || turns ? lower : new Map<Fuel, Price>();
  /** Fuels whose cash price is all that could be read of two. */
  const half = new Set<Fuel>();
  const middleOf = (all: Price[]) => all.reduce((sum, p) => sum + (p.left + p.right) / 2, 0) / all.length;
  if (paying.some((p) => p.pay === 'cash') && paying.some((p) => p.pay === 'card')) {
    const rows = [...cash].filter(([fuel, p]) => overlap(p.top, p.bottom, (byFuel.get(fuel) as Price).top, (byFuel.get(fuel) as Price).bottom) > 0.6);
    const columns = rows.length > 0 ? { cash: middleOf(rows.map(([, p]) => p)), card: middleOf(rows.map(([fuel]) => byFuel.get(fuel) as Price)) } : null;
    for (const [fuel, price] of byFuel) {
      if (cash.has(fuel)) continue;
      const at = (price.left + price.right) / 2;
      const inCash = columns ? Math.abs(at - columns.cash) < Math.abs(at - columns.card) : payFor(price) === 'cash' && prices.some((p) => p !== price && payFor(p) === 'card');
      // A fuel with one price for everyone often stands in the middle, or under both.
      if (!inCash || (columns && Math.abs(at - columns.cash) > Math.abs(columns.card - columns.cash) * 0.25)) continue;
      cash.set(fuel, price);
      half.add(fuel);
    }
  }
  // A price left without a fuel means a name went missing, and then its neighbors' names may have moved over.
  const spare = loose.some((p) => ![...byFuel.values()].includes(p) && p.shaped);
  const guessedFuels = guesses.length > 0 || (spare && byFuel.size > 0);

  return {
    prices: FUELS.flatMap((fuel) => {
      const p = byFuel.get(fuel);
      if (!p) return [];
      return [half.has(fuel) ? { fuel, digits: '???', read: p.read, sure: [0, 0, 0], box: p.box } : { fuel, digits: doubted(fuel, p, byFuel, usual), read: p.read, sure: p.sure, box: p.box }];
    }),
    cash: FUELS.flatMap((fuel) => {
      const p = cash.get(fuel);
      return p ? [{ fuel, digits: doubted(fuel, p, cash, usual), read: p.read, sure: p.sure, box: p.box }] : [];
    }),
    boxes: [...byFuel.values(), ...cash.values()].flatMap((p) => [p.box, ...(pairs.has(p) ? [(pairs.get(p) as Name).box] : [])]),
    guessedFuels,
    twoPrices: cash.size === 0 && lower.size > 0,
    words: lines.map((l) => l.text).filter((t) => /[A-Za-z0-9]{2}/.test(t)),
    named: FUELS.filter((fuel) => lines.some((l) => nameOf(l.text) === fuel)),
    lit: litOn(lines),
    nitro: [],
  };
}

/** Costs more than premium does around here, and closer to what diesel does. */
const likeDiesel = ({ value }: Price, { premium, diesel }: Usual) => Boolean(premium && diesel && value > premium && Math.abs(value - diesel) < Math.abs(value - premium));

/** When most names were read, the prices left over can only be one thing: grades go up in price from regular to premium. */
function whatIsLeft(loose: Price[], byFuel: Map<Fuel, Price>, usual: Usual): [Fuel, Price][] {
  const [regular, midgrade, premium] = (['regular', 'midgrade', 'premium'] as const).map((f) => byFuel.get(f)?.value);
  const [a, b] = [...loose].sort((x, y) => x.value - y.value);
  if (loose.length === 1) {
    if (!regular && a.value < (midgrade ?? Infinity) && a.value < (premium ?? Infinity)) return [['regular', a]];
    if (regular && midgrade && !premium && a.value > midgrade && a.value - regular < 1800) return [['premium', a]];
    if (regular && premium && !midgrade && a.value > regular && a.value < premium) return [['midgrade', a]];
  }
  if (loose.length === 2 && regular && !midgrade && !premium && regular < a.value && a.value < b.value && b.value - regular < 1800) {
    return [['midgrade', a], [byFuel.has('diesel') || !likeDiesel(b, usual) ? 'premium' : 'diesel', b]];
  }
  if (loose.length === 3 && byFuel.size === 1 && regular) {
    const all = inOrder([byFuel.get('regular') as Price, ...loose], {});
    const [first, second, third] = all.map(([, p]) => p.value);
    if (first === regular && first < second && second < third) return all.slice(1);
  }
  return [];
}

/** With no names in sight, signs still go from regular up, with diesel last. */
function inOrder(prices: Price[], usual: Usual): [Fuel, Price][] {
  if (prices.length === 0) return [];
  const down = Math.max(...prices.map((p) => p.top)) - Math.min(...prices.map((p) => p.top)) > prices[0].height * 0.7;
  const sorted = [...prices].sort((a, b) => (down ? a.top - b.top : a.left - b.left));
  if (sorted.length === 1) return [['regular', sorted[0]]];
  if (sorted.length === 2) {
    const far = usual.diesel && usual.premium && Math.abs(sorted[1].value - usual.diesel) > Math.abs(sorted[1].value - usual.premium);
    return [['regular', sorted[0]], [far ? 'premium' : 'diesel', sorted[1]]];
  }
  if (sorted.length === 3 && likeDiesel(sorted[2], usual)) return [['regular', sorted[0]], ['midgrade', sorted[1]], ['diesel', sorted[2]]];
  return COMMON.slice(0, sorted.length).map((f, i) => [f, sorted[i]]);
}

/** Puts question marks on a price that can't be right next to the others or the area's average. */
function doubted(fuel: Fuel, price: Price, all: Map<Fuel, Price>, usual: Usual): string {
  const grades = (['regular', 'midgrade', 'premium'] as const).filter((g) => all.has(g));
  const clashes = (g: Fuel) => grades.filter((h) => {
    const [a, b] = [grades.indexOf(g as 'regular'), grades.indexOf(h)];
    const [x, y] = [(all.get(g) as Price).value, (all.get(h) as Price).value];
    return a !== b && a >= 0 && (a < b ? x > y : x < y);
  }).length;
  // With three grades, the one that clashes with both others is the slip. With two there's no telling.
  const worst = Math.max(0, ...grades.map(clashes));
  const wrongOrder = worst > 0 && clashes(fuel) === worst;
  // Gas without ethanol always costs more than regular, and never half as much again.
  const [regular, free] = [all.get('regular'), all.get(FREE)];
  if (fuel === FREE && regular && price.value <= regular.value) return '???';
  if ((fuel === FREE || fuel === 'regular') && regular && free && isWhole(regular.digits) && isWhole(free.digits) && free.value > regular.value * 1.5) {
    // The one that's farther from what it costs around here is the slip. Without an average there's no telling.
    const off = (p: Price, normal: number) => Math.abs(Math.log(p.value / normal));
    const slip = usual.regular && (off(regular, usual.regular) > off(free, usual.regular * 1.2) ? 'regular' : FREE);
    if (!slip || slip === fuel) return '???';
  }
  const normal = usual[fuel];
  const farOff = normal ? price.value < normal * 0.72 || price.value > normal * 1.45 : false;
  return wrongOrder || farOff ? '???' : price.digits;
}
