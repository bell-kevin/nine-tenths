/**
 * One shared price report, in the open Nostr format: a small signed note that
 * public relays pass along. docs/sharing.md describes it for other apps.
 *
 * A report holds a station's id, its prices and the time. It has no free text,
 * so there's nothing rude or misleading to show, and it's signed with a key made
 * up for that one station and thrown away a week later.
 *
 * What a fuel costs with Nitro, Maverik's own card, goes in a report of its own.
 * A Maverik sign shows the two in turn, so people often see only one of them, and
 * a relay keeps the newest report for each station: one would wipe out the other.
 *
 * So does gas without ethanol, which often has a sign of its own. Copies of the app
 * from before it was added drop a report with a fuel they don't know.
 *
 * Another kind of note is about the station itself: its name, and where it is
 * when the map doesn't have it. changes.ts decides what counts.
 */
import { schnorr } from '@noble/curves/secp256k1.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { KEEP_CHANGE_SECONDS, cleanName, isAdded } from './changes.ts';
import type { Change, Said } from './changes.ts';
import { geohash } from './geo.ts';
import { COMMON, FREE, FUELS, cashBeside, isPrice } from './prices.ts';
import type { Prices } from './prices.ts';

export const KIND = 34871;
const DELETE_KIND = 5;
export const KEEP_SECONDS = 7 * 24 * 3600;
/** A phone's clock can run a little fast. */
const AHEAD_SECONDS = 10 * 60;
/** Zero bits each report's id must start with. More bits cost a spammer more, and a phone too. */
export const WORK_BITS = 17;
/** Notes about a station carry this, so they can be asked for apart from the prices. */
export const ABOUT = 'station';

export interface RelayEvent {
  id: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
  sig: string;
}

export interface Report {
  station: string;
  /** Empty when the person took their report back. */
  prices: Prices;
  /** Lower prices for cash, at a station where that makes a difference. Then the ones above are for cards. */
  cash?: Prices;
  /** These are the prices with Nitro, and say nothing about the normal ones. */
  nitro?: boolean;
  /** It's about gas without ethanol, and says nothing about the grades. */
  free?: boolean;
  at: number;
  key: string;
  id: string;
  /** The rough square it claims to be in; checked against the station's real spot. */
  cell: string;
}

/** A brand new key, made on the phone. */
export function newKey(): { secret: string; key: string } {
  const secret = schnorr.utils.randomSecretKey();
  return { secret: bytesToHex(secret), key: bytesToHex(schnorr.getPublicKey(secret)) };
}

export function zeroBits(hash: Uint8Array): number {
  let bits = 0;
  for (const byte of hash) {
    if (byte !== 0) return bits + Math.clz32(byte) - 24;
    bits += 8;
  }
  return bits;
}

const serial = (pubkey: string, at: number, kind: number, tags: string[][], content: string) =>
  JSON.stringify([0, pubkey, at, kind, tags, content]);

function sign(secret: string, at: number, kind: number, tags: string[][], content: string, hash?: Uint8Array): RelayEvent {
  const key = hexToBytes(secret);
  const pubkey = bytesToHex(schnorr.getPublicKey(key));
  const id = hash ?? sha256(utf8ToBytes(serial(pubkey, at, kind, tags, content)));
  return { id: bytesToHex(id), pubkey, created_at: at, kind, tags, content, sig: bytesToHex(schnorr.sign(id, key)) };
}

function writePrices(prices: Prices): string {
  const out: Record<string, number> = {};
  for (const fuel of FUELS) {
    const tenths = prices[fuel];
    if (tenths != null) out[fuel] = tenths / 1000;
  }
  return JSON.stringify(out);
}

/**
 * Cash prices go in tags of their own. Copies of this app from before there were any
 * skip tags they don't know, and still get the card price right.
 */
const cashTags = (cash: Prices) => FUELS.flatMap((fuel) => (cash[fuel] === undefined ? [] : [['cash', fuel, String(cash[fuel] / 1000)]]));

function readCash(tags: string[][], prices: Prices): Prices {
  const cash: Prices = {};
  for (const [name, fuel, dollars] of tags) {
    const known = name === 'cash' && FUELS.find((f) => f === fuel);
    if (known && /^\d{1,2}(\.\d{1,3})?$/.test(dollars ?? '')) cash[known] = Math.round(Number(dollars) * 1000);
  }
  return cashBeside(cash, prices);
}

/**
 * What a note is for: a station's normal prices, its gas without ethanol, either of those with Nitro, or the station
 * itself. Each has a place of its own at the relays. Copies of this app from before a kind was added skip it.
 */
export const freeAt = (station: string) => `${FREE}:${station}`;
export const nitroAt = (slot: string) => `nitro:${slot}`;
export const aboutStation = (station: string) => `about:${station}`;
const isAbout = (slot: string) => slot.startsWith(aboutStation(''));
const altOf = (slot: string) => (isAbout(slot) ? 'About a gas station' : slot.startsWith(nitroAt('')) ? 'Gas prices with Nitro at a Maverik station' : slot.startsWith(freeAt('')) ? 'The price of ethanol-free gas at a station' : 'Gas prices at a station');
/** The station a note is about, whatever it says about it. */
export const stationOf = (slot: string) => slot.replace(/^(about:|(nitro:)?(ethanolfree:)?)/, '');

/** Makes a report and does its proof of work: about a second on a phone. "slot" is the station, freeAt() of it, or nitroAt() of either. */
export function makeReport(secret: string, slot: string, cell: string, prices: Prices, at: number, bits = WORK_BITS, cash: Prices = {}): RelayEvent {
  const tags = [
    ['d', slot],
    ['g', cell],
    ['alt', altOf(slot)],
    ['expiration', String(at + KEEP_SECONDS)],
    ...cashTags(cashBeside(cash, prices)),
  ];
  return signWithWork(secret, at, tags, writePrices(prices), bits);
}

/** Makes a note about a station itself, with the same proof of work. */
export function makeChange(secret: string, station: string, cell: string, { name, spot }: Said, at: number, bits = WORK_BITS): RelayEvent {
  const tags = [['d', aboutStation(station)], ['g', cell], ['t', ABOUT], ['alt', altOf(aboutStation(station))], ['expiration', String(at + KEEP_CHANGE_SECONDS)]];
  return signWithWork(secret, at, tags, JSON.stringify(spot ? { name, lat: spot.lat, lng: spot.lng } : { name }), bits);
}

function signWithWork(secret: string, at: number, tags: string[][], content: string, bits: number): RelayEvent {
  const pubkey = bytesToHex(schnorr.getPublicKey(hexToBytes(secret)));
  const tagsWith = (nonce: string) => [...tags, ['nonce', nonce, String(bits)]];
  // Only the number near the end changes, so the start is hashed once.
  const [head, tail] = serial(pubkey, at, KIND, tagsWith('#'), content).split('"#"');
  const start = sha256.create().update(utf8ToBytes(`${head}"`));
  for (let n = 0; ; n++) {
    const hash = start.clone().update(utf8ToBytes(`${n}"${tail}`)).digest();
    if (zeroBits(hash) >= bits) return sign(secret, at, KIND, tagsWith(String(n)), content, hash);
  }
}

/** Takes a report or a note about a station back: an empty one replaces it, and a delete note asks relays to drop both. */
export function makeWithdrawal(secret: string, slot: string, cell: string, oldId: string, at: number): RelayEvent[] {
  const about = isAbout(slot);
  const tags = [['d', slot], ['g', cell], ...(about ? [['t', ABOUT]] : []), ['alt', altOf(slot)], ['expiration', String(at + (about ? KEEP_CHANGE_SECONDS : KEEP_SECONDS))]];
  const empty = sign(secret, at, KIND, tags, '{}');
  const gone = sign(secret, at + 1, DELETE_KIND, [['e', oldId], ['a', `${KIND}:${empty.pubkey}:${slot}`], ['k', String(KIND)]], '');
  return [empty, gone];
}

const tagOf = (event: RelayEvent, name: string) => event.tags.find((t) => t[0] === name)?.[1];

const looksLikeEvent = (e: unknown): e is RelayEvent => {
  const v = e as RelayEvent;
  return (
    typeof v === 'object' && v !== null &&
    typeof v.id === 'string' && /^[0-9a-f]{64}$/.test(v.id) &&
    typeof v.pubkey === 'string' && /^[0-9a-f]{64}$/.test(v.pubkey) &&
    typeof v.sig === 'string' && /^[0-9a-f]{128}$/.test(v.sig) &&
    Number.isInteger(v.created_at) && typeof v.content === 'string' && v.content.length < 200 &&
    Array.isArray(v.tags) && v.tags.length < 20 && v.tags.every((t) => Array.isArray(t) && t.every((x) => typeof x === 'string' && x.length < 100))
  );
};

/**
 * Reads what a relay sent, trusting nothing. The cheap checks come first and
 * the signature last, so a flood of junk costs little.
 */
export function readReport(raw: unknown, now: number, bits = WORK_BITS): Report | null {
  const read = readNote(raw, now, KEEP_SECONDS);
  if (!read || isAbout(read.slot)) return null;
  const station = stationOf(read.slot);
  if (!STATION.test(station)) return null;
  const nitro = read.slot.startsWith(nitroAt(''));
  const free = read.slot.endsWith(freeAt(station));
  const known: readonly string[] = free ? [FREE] : COMMON;
  const { event, cell, content } = read;
  const prices: Prices = {};
  for (const [name, dollars] of Object.entries(content)) {
    const fuel = FUELS.find((f) => f === name);
    if (!fuel || !known.includes(fuel) || typeof dollars !== 'number') return null;
    const tenths = Math.round(dollars * 1000);
    if (!isPrice(tenths)) return null;
    prices[fuel] = tenths;
  }

  // Taking a report back needs no work: it can only affect the same key's own report.
  if (!isSigned(event, Object.keys(prices).length > 0 ? bits : 0)) return null;
  return { station, prices, ...(nitro ? { nitro } : { cash: readCash(event.tags, prices) }), ...(free && { free }), at: event.created_at, key: event.pubkey, id: event.id, cell };
}

/** The same for a note about a station. Null for "name" means the person took it back. */
export function readChange(raw: unknown, now: number, bits = WORK_BITS): (Omit<Change, 'name'> & { name: string | null }) | null {
  const read = readNote(raw, now, KEEP_CHANGE_SECONDS);
  if (!read || !isAbout(read.slot)) return null;
  const { event, cell, content } = read;
  const station = read.slot.slice(aboutStation('').length);
  if (!STATION.test(station)) return null;
  const { name = null, lat = null, lng = null, ...rest } = content;
  if (Object.keys(rest).length > 0) return null;
  // One name, written the one way it can be shown. An empty one says the map is right, or that there's no such station.
  if (name !== null && (typeof name !== 'string' || (name !== '' && cleanName(name) !== name))) return null;
  const spot = typeof lat === 'number' && typeof lng === 'number' && Math.abs(lat) <= 85 && Math.abs(lng) <= 180 ? { lat, lng } : null;
  // A station that people added needs a place, and one that's on the map has one already.
  if (name && (spot !== null) !== isAdded(station)) return null;
  // Where it is has to fit the square it's asked for by.
  if (name && spot && geohash(spot) !== cell) return null;
  if (!isSigned(event, name === null ? 0 : bits)) return null;
  return { station, name, spot: name ? spot : null, at: event.created_at, key: event.pubkey, id: event.id, cell };
}

const STATION = /^[nwr]\d{1,14}$/;

/** What both kinds have in common: which station, which square of the map, and something to say. */
function readNote(raw: unknown, now: number, keep: number): { event: RelayEvent; slot: string; cell: string; content: Record<string, unknown> } | null {
  if (!looksLikeEvent(raw) || raw.kind !== KIND) return null;
  if (raw.created_at > now + AHEAD_SECONDS || raw.created_at < now - keep) return null;
  const slot = tagOf(raw, 'd');
  const cell = tagOf(raw, 'g');
  if (!slot || !cell || !/^[0-9b-hjkmnp-z]{4}$/.test(cell)) return null;
  let content: unknown;
  try {
    content = JSON.parse(raw.content);
  } catch {
    return null;
  }
  return typeof content === 'object' && content !== null && !Array.isArray(content) ? { event: raw, slot, cell, content: content as Record<string, unknown> } : null;
}

/** Whether nothing was changed after signing, and that enough work went into it. */
function isSigned(event: RelayEvent, bits: number): boolean {
  const id = sha256(utf8ToBytes(serial(event.pubkey, event.created_at, event.kind, event.tags, event.content)));
  if (bytesToHex(id) !== event.id) return false;
  if (bits > 0) {
    const claimed = Number(event.tags.find((t) => t[0] === 'nonce')?.[2]);
    if (!(claimed >= bits) || zeroBits(id) < bits) return false;
  }
  try {
    return schnorr.verify(hexToBytes(event.sig), id, hexToBytes(event.pubkey));
  } catch {
    return false;
  }
}
