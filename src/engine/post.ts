/**
 * One shared price report, in the open Nostr format: a small signed note that
 * public relays pass along. docs/sharing.md describes it for other apps.
 *
 * A report holds a station's id, its prices and the time. It has no free text,
 * so there's nothing rude or misleading to show, and it's signed with a key made
 * up for that one station and thrown away a week later.
 */
import { schnorr } from '@noble/curves/secp256k1.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { FUELS, cashBeside, isPrice } from './prices.ts';
import type { Prices } from './prices.ts';

export const KIND = 34871;
const DELETE_KIND = 5;
export const KEEP_SECONDS = 7 * 24 * 3600;
/** A phone's clock can run a little fast. */
const AHEAD_SECONDS = 10 * 60;
/** Zero bits each report's id must start with. More bits cost a spammer more, and a phone too. */
export const WORK_BITS = 17;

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

/** Makes a report and does its proof of work: about a second on a phone. */
export function makeReport(secret: string, station: string, cell: string, prices: Prices, at: number, bits = WORK_BITS, cash: Prices = {}): RelayEvent {
  const pubkey = bytesToHex(schnorr.getPublicKey(hexToBytes(secret)));
  const content = writePrices(prices);
  const tags = [
    ['d', station],
    ['g', cell],
    ['alt', 'Gas prices at a station'],
    ['expiration', String(at + KEEP_SECONDS)],
    ...cashTags(cashBeside(cash, prices)),
  ];
  const tagsWith = (nonce: string) => [...tags, ['nonce', nonce, String(bits)]];
  // Only the number near the end changes, so the start is hashed once.
  const [head, tail] = serial(pubkey, at, KIND, tagsWith('#'), content).split('"#"');
  const start = sha256.create().update(utf8ToBytes(`${head}"`));
  for (let n = 0; ; n++) {
    const hash = start.clone().update(utf8ToBytes(`${n}"${tail}`)).digest();
    if (zeroBits(hash) >= bits) return sign(secret, at, KIND, tagsWith(String(n)), content, hash);
  }
}

/** Takes a report back: an empty one replaces it, and a delete note asks relays to drop both. */
export function makeWithdrawal(secret: string, station: string, cell: string, oldId: string, at: number): RelayEvent[] {
  const tags = [['d', station], ['g', cell], ['alt', 'Gas prices at a station'], ['expiration', String(at + KEEP_SECONDS)]];
  const empty = sign(secret, at, KIND, tags, '{}');
  const gone = sign(secret, at + 1, DELETE_KIND, [['e', oldId], ['a', `${KIND}:${empty.pubkey}:${station}`], ['k', String(KIND)]], '');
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
  if (!looksLikeEvent(raw) || raw.kind !== KIND) return null;
  if (raw.created_at > now + AHEAD_SECONDS || raw.created_at < now - KEEP_SECONDS) return null;
  const station = tagOf(raw, 'd');
  const cell = tagOf(raw, 'g');
  if (!station || !/^[nwr]\d{1,14}$/.test(station) || !cell || !/^[0-9b-hjkmnp-z]{4}$/.test(cell)) return null;

  let content: unknown;
  try {
    content = JSON.parse(raw.content);
  } catch {
    return null;
  }
  if (typeof content !== 'object' || content === null || Array.isArray(content)) return null;
  const prices: Prices = {};
  for (const [name, dollars] of Object.entries(content)) {
    const fuel = FUELS.find((f) => f === name);
    if (!fuel || typeof dollars !== 'number') return null;
    const tenths = Math.round(dollars * 1000);
    if (!isPrice(tenths)) return null;
    prices[fuel] = tenths;
  }

  const id = sha256(utf8ToBytes(serial(raw.pubkey, raw.created_at, raw.kind, raw.tags, raw.content)));
  if (bytesToHex(id) !== raw.id) return null;
  // Taking a report back needs no work: it can only affect the same key's own report.
  if (Object.keys(prices).length > 0) {
    const claimed = Number(raw.tags.find((t) => t[0] === 'nonce')?.[2]);
    if (!(claimed >= bits) || zeroBits(id) < bits) return null;
  }
  try {
    if (!schnorr.verify(hexToBytes(raw.sig), id, hexToBytes(raw.pubkey))) return null;
  } catch {
    return null;
  }
  return { station, prices, cash: readCash(raw.tags, prices), at: raw.created_at, key: raw.pubkey, id: raw.id, cell };
}
