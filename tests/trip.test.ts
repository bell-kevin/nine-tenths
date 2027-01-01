import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Spot } from '../src/engine/geo.ts';
import type { Station } from '../src/engine/stations.ts';
import type { Fix } from '../src/lib/fixes.ts';
import type { Line } from '../src/reader/ocr.ts';
import { Trip } from '../src/reader/trip.ts';
import type { Snap } from '../src/reader/trip.ts';
import { line, sign } from './helpers.ts';

const MILE = 1 / 69;
const at = (id: string, name: string, miles: number): Station => ({ id, name, lat: 40 + miles * MILE, lng: -90, street: '', town: '', state: 'IL' }) as unknown as Station;
/** One road going north: two stations across from each other, and two more farther on. */
const TOWN = [at('shell', 'Shell', 0), at('chevron', 'Chevron', 0.03), at('mobil', 'Mobil', 2), at('sinclair', 'Sinclair', 4), at('maverik', 'Maverik', 30)];

/** A phone whose pictures already hold what will be read in them. */
function phone(where: (time: number) => Spot | null, middle: Spot | null = null) {
  const pictures = new Map<Blob, Line[] | Error>();
  /** What's there to read once someone points at the sign. */
  const closer = new Map<Blob, Line[]>();
  let reads = 0;
  const kept = new Map<number, Snap>();
  const trip = new Trip(
    {
      read: async (file, _, sign) => {
        reads++;
        await Promise.resolve();
        const lines = sign ? closer.get(file) : pictures.get(file);
        if (lines instanceof Error) throw lines;
        return { lines: lines ?? [], width: 1000, height: 1000 };
      },
      where: async (time) => {
        const spot = where(time);
        return spot && ({ ...spot, at: time, accuracy: 0.01 } satisfies Fix);
      },
      middle: () => middle,
      stationsNear: async () => TOWN,
    },
    (snap, id) => (snap ? kept.set(id, snap) : kept.delete(id)),
  );
  const picture = (lines: Line[] | Error, near: Line[] = []) => {
    // Every picture has a size of its own, the way real ones do.
    const file = new Blob(['x'.repeat(pictures.size + 1)]);
    pictures.set(file, lines);
    closer.set(file, near);
    return file;
  };
  const rest = () => new Promise((r) => setTimeout(r, 20));
  return { trip, picture, rest, kept, reads: () => reads };
}
const T = Date.now() - 600_000;
const spot = (miles: number) => ({ lat: 40 + miles * MILE, lng: -90 });
const SHELL = () => sign('Shell', [['Regular', '2.899'], ['Plus', '3.199'], ['Diesel', '3.499']]);
const CHEVRON = () => sign('Chevron', [['Regular', '2.999'], ['Plus', '3.299'], ['Diesel', '3.599']]);
const MOBIL = () => sign('Mobil', [['Regular', '3.099'], ['Diesel', '3.699']]);

test('several signs in a row: each keeps its own station, prices and time', async () => {
  const { trip, picture, rest } = phone((time) => spot(time < T + 60_000 ? 0.01 : 2.01));
  trip.add([picture(SHELL()), picture(SHELL()), picture(SHELL())], T);
  trip.add([picture(MOBIL()), picture(MOBIL())], T + 180_000);
  await rest();
  assert.deepEqual(trip.signs.map((s) => trip.needs(s)), ['nothing', 'nothing']);
  const out = trip.finish(trip.signs.map((s) => s.id));
  assert.deepEqual(out.map((o) => ({ station: o.station.id, prices: o.given.prices, at: o.at })), [
    { station: 'shell', prices: { regular: 2899, midgrade: 3199, diesel: 3499 }, at: T },
    { station: 'mobil', prices: { regular: 3099, diesel: 3699 }, at: T + 180_000 },
  ]);
  assert.equal(trip.signs.length, 0);
});

test('a sign too small to find is read once the person points at it', async () => {
  const { trip, picture, rest } = phone(() => spot(0.01));
  trip.add([picture([], SHELL()), picture([], SHELL())], T);
  await rest();
  const [snap] = trip.signs;
  assert.ok(trip.empty(snap));
  trip.lookAt(snap.id, { x: 0.7, y: 0.4 });
  assert.equal(trip.needs(snap), 'wait');
  await rest();
  assert.equal(trip.needs(snap), 'nothing');
  assert.deepEqual([trip.stationOf(snap)?.id, trip.prices(snap).regular], ['shell', 2899]);
});

test('two stations on one corner stay two signs', async () => {
  const { trip, picture, rest } = phone(() => spot(0.015));
  trip.add([picture(SHELL())], T);
  trip.add([picture(CHEVRON())], T + 4000);
  await rest();
  assert.deepEqual(trip.signs.map((s) => trip.stationOf(s)?.id), ['shell', 'chevron']);
  assert.deepEqual(trip.signs.map((s) => trip.prices(s).regular), [2899, 2999]);
});

test('two signs with the same prices and no name are never put on one station by themselves', async () => {
  const plain = () => sign('', [['Regular', '2.899']]);
  const { trip, picture, rest } = phone(() => spot(2));
  trip.add([picture(plain())], T);
  trip.add([picture(sign('', [['Regular', '2.899'], ['Diesel', '3.499']]))], T + 5000);
  await rest();
  assert.equal(trip.signs.length, 2);
  assert.deepEqual(trip.signs.map((s) => trip.needs(s)), ['nothing', 'station']);
  // And not after the first one has gone out either.
  trip.finish([trip.signs[0].id]);
  assert.equal(trip.needs(trip.signs[0]), 'station');
});

test('the same sign pressed twice counts once', async () => {
  const { trip, picture, rest } = phone((time) => spot(time > T ? 0.04 : 0));
  trip.add([picture(sign('Shell', [['Regular', '2.899'], ['Plus', '3.1?9'], ['Diesel', '3.499']]))], T);
  trip.add([picture(SHELL())], T + 3000);
  await rest();
  assert.equal(trip.signs.length, 1);
  assert.deepEqual(trip.prices(trip.signs[0]), { regular: 2899, midgrade: 3199, diesel: 3499 });
  assert.equal(trip.signs[0].at, T);
});

test('the same prices farther down the road are another sign', async () => {
  const { trip, picture, rest } = phone((time) => spot(time > T ? 4 : 0));
  trip.add([picture(SHELL())], T);
  trip.add([picture(SHELL())], T + 20_000);
  await rest();
  assert.equal(trip.signs.length, 2);
});

test('"same sign again" fills in what was missing', async () => {
  const { trip, picture, rest } = phone(() => spot(0));
  const id = trip.add([picture(sign('Shell', [['Regular', '2.8?9'], ['Plus', '3.199'], ['Diesel', '3.499']]))], T);
  await rest();
  assert.equal(trip.needs(trip.signs[0]), 'digits');
  trip.add([picture(SHELL())], T + 40_000, { same: id });
  assert.equal(trip.needs(trip.signs[0]), 'wait');
  assert.equal(trip.signs.length, 1);
  await rest();
  assert.equal(trip.signs.length, 1);
  assert.equal(trip.needs(trip.signs[0]), 'nothing');
  assert.equal(trip.prices(trip.signs[0]).regular, 2899);
});

test('"same sign again" on a different sign makes it a sign of its own', async () => {
  const { trip, picture, rest } = phone(() => spot(0.015));
  const id = trip.add([picture(SHELL())], T);
  trip.add([picture(CHEVRON())], T + 4000, { same: id });
  await rest();
  assert.deepEqual(trip.signs.map((s) => trip.stationOf(s)?.id), ['shell', 'chevron']);
  assert.deepEqual(trip.signs.map((s) => trip.prices(s).diesel), [3499, 3599]);
});

test('from a station page, another sign does not get that station', async () => {
  const { trip, picture, rest } = phone(() => spot(0.015));
  const id = trip.add([picture(SHELL())], T, { known: TOWN[0] });
  trip.add([picture(CHEVRON())], T + 4000, { same: id });
  await rest();
  assert.deepEqual(trip.signs.map((s) => trip.stationOf(s)?.id), ['shell', 'chevron']);
});

test('a burst that swings from one sign to the next is not mixed, and asks for a look', async () => {
  const { trip, picture, rest } = phone(() => spot(0.015));
  trip.add([picture(SHELL()), picture(CHEVRON()), picture(SHELL())], T);
  await rest();
  assert.deepEqual(trip.prices(trip.signs[0]), { regular: 2899, midgrade: 3199, diesel: 3499 });
  assert.equal(trip.needs(trip.signs[0]), 'look');
  trip.check(trip.signs[0].id, trip.digits(trip.signs[0]));
  assert.equal(trip.needs(trip.signs[0]), 'nothing');
});

test('picking a station that another sign here has: one sign if the prices fit, a warning if not', async () => {
  const { trip, picture, rest } = phone(() => spot(2));
  trip.add([picture(sign('', [['Regular', '3.099'], ['Diesel', '3.699']]))], T);
  trip.add([picture(sign('', [['Regular', '3.099'], ['Diesel', '3.699']]))], T + 60_000);
  await rest();
  assert.equal(trip.signs.length, 2);
  trip.pick(trip.signs[1].id, TOWN[2]);
  assert.equal(trip.signs.length, 1);
  trip.add([picture(sign('', [['Regular', '2.799'], ['Diesel', '3.399']]))], T + 90_000);
  await rest();
  trip.pick(trip.signs[1].id, TOWN[2]);
  assert.equal(trip.signs.length, 2);
  assert.equal(trip.needs(trip.signs[1]), 'twice');
  assert.equal(trip.needs(trip.signs[0]), 'twice');
});

test('the third picture is only read when the first two leave something open', async () => {
  const easy = phone(() => spot(0));
  easy.trip.add([easy.picture(SHELL()), easy.picture(SHELL()), easy.picture(SHELL())], T);
  await easy.rest();
  assert.equal(easy.reads(), 2);
  const hard = phone(() => spot(0));
  hard.trip.add([hard.picture(sign('Shell', [['Regular', '2.8?9'], ['Diesel', '3.499']])), hard.picture(sign('Shell', [['Regular', '2.8?9'], ['Diesel', '3.499']])), hard.picture(SHELL())], T);
  await hard.rest();
  assert.equal(hard.reads(), 3);
  assert.equal(hard.trip.prices(hard.trip.signs[0]).regular, 2899);
});

test('unshared signs are kept on the phone and come back; shared ones are not', async () => {
  const { trip, picture, rest, kept } = phone(() => spot(0));
  trip.add([picture(SHELL())], T);
  await rest();
  assert.equal(kept.size, 1);
  const again = phone(() => null);
  again.trip.bringBack([...kept.values()].map((s) => ({ ...s, around: undefined })));
  await again.rest();
  assert.equal(again.trip.stationOf(again.trip.signs[0])?.id, 'shell');
  assert.equal(again.trip.needs(again.trip.signs[0]), 'nothing');
  trip.finish([trip.signs[0].id]);
  assert.equal(kept.size, 0);
});

test('a picture that will not open leaves the prices to type', async () => {
  const { trip, picture, rest } = phone(() => spot(0));
  trip.add([picture(Object.assign(new Error('x'), { why: 'picture' }))], T);
  await rest();
  assert.equal(trip.needs(trip.signs[0]), 'digits');
  assert.equal(trip.empty(trip.signs[0]), true);
  trip.pick(trip.signs[0].id, TOWN[0]);
  trip.check(trip.signs[0].id, { regular: '289' });
  assert.equal(trip.needs(trip.signs[0]), 'nothing');
});

test('no signal for the sign reader: it is tried again once there is one', async () => {
  const { trip, picture, rest } = phone(() => spot(0));
  let online = false;
  const files = [picture(SHELL()), picture(SHELL())];
  const real = trip['phone'].read;
  trip['phone'].read = async (file, progress) => {
    if (!online) throw Object.assign(new Error('x'), { why: 'loading' });
    return real(file, progress);
  };
  trip.add(files, T);
  await rest();
  assert.equal(trip.empty(trip.signs[0]), true);
  online = true;
  trip.retry();
  await rest();
  assert.equal(trip.needs(trip.signs[0]), 'nothing');
});

test('a spare picture that was never read keeps nobody waiting', async () => {
  const { trip, picture, rest } = phone(() => spot(0));
  const id = trip.add([picture(SHELL()), picture(SHELL()), picture(SHELL())], T);
  await rest();
  trip.add([picture(SHELL()), picture(SHELL()), picture(SHELL())], T + 5000, { same: id });
  await rest();
  assert.equal(trip.signs.length, 1);
  assert.equal(trip.needs(trip.signs[0]), 'nothing');
  assert.ok(trip.shown(trip.signs[0]).file);
});

test('a long drive with forty signs stays quick', async () => {
  const { trip, picture, rest } = phone((time) => spot((time - T) / 60_000));
  for (let i = 0; i < 40; i++) trip.add([picture(SHELL())], T + i * 60_000);
  await rest();
  const start = performance.now();
  for (const s of trip.signs) trip.needs(s);
  assert.ok(performance.now() - start < 1000);
});

test('a rough location never picks a station, only where to look', async () => {
  const { trip, picture, rest } = phone(() => spot(0));
  trip['phone'].where = async (time) => ({ ...spot(0), at: time, accuracy: 3 });
  trip.add([picture(SHELL())], T);
  await rest();
  assert.equal(trip.needs(trip.signs[0]), 'station');
  assert.equal(trip.guess(trip.signs[0]).choices[0].id, 'shell');
});

const HOUR = 3600_000;
const taken = (at: number | null, place: Spot | null = null, hidden = false) => ({ at, place: place && { ...place, accuracy: 0.01 }, hidden });

test('pictures from earlier keep their own time and place, whatever order they come in', async () => {
  const { trip, picture, rest } = phone(() => null);
  const at = Date.now() - 5 * HOUR;
  trip.addEarlier([
    { file: picture(MOBIL()), taken: taken(at + 60_000, spot(2)) },
    { file: picture(SHELL()), taken: taken(at, spot(0)) },
  ]);
  await rest();
  assert.deepEqual(trip.signs.map((s) => trip.needs(s)), ['nothing', 'nothing']);
  assert.deepEqual(trip.finish(trip.signs.map((s) => s.id)).map((o) => [o.station.id, o.at]), [['shell', at], ['mobil', at + 60_000]]);
});

test('with the place taken out, the person picks the station and nothing is guessed', async () => {
  const { trip, picture, rest } = phone(() => null, spot(0));
  const at = Date.now() - 5 * HOUR;
  trip.addEarlier([{ file: picture(SHELL()), taken: taken(at, null, true) }]);
  await rest();
  const [snap] = trip.signs;
  assert.equal(trip.needs(snap), 'station');
  assert.equal(trip.stationOf(snap), null);
  // The one whose name is on the sign is first in the list.
  assert.equal(trip.guess(snap).choices[0].id, 'shell');
  trip.pick(snap.id, TOWN[0]);
  assert.equal(trip.needs(snap), 'nothing');
  assert.equal(trip.finish([snap.id])[0].at, at);
});

test('a picture without a time waits for the person to say when', async () => {
  const { trip, picture, rest } = phone(() => null);
  trip.addEarlier([{ file: picture(SHELL()), taken: taken(null, spot(0)) }]);
  await rest();
  const [snap] = trip.signs;
  assert.equal(trip.needs(snap), 'when');
  const at = Date.now() - 2 * HOUR;
  trip.date(snap.id, at);
  assert.equal(trip.needs(snap), 'nothing');
  assert.equal(trip.finish([snap.id])[0].at, at);
});

test('a time that is still to come counts as none, and one from a fast clock as now', async () => {
  const { trip, picture, rest } = phone(() => null);
  trip.addEarlier([{ file: picture(SHELL()), taken: taken(Date.now() + 30 * HOUR, spot(0)) }, { file: picture(MOBIL()), taken: taken(Date.now() + 60_000, spot(2)) }]);
  await rest();
  assert.deepEqual(trip.signs.map((s) => trip.needs(s)).sort(), ['nothing', 'when']);
  assert.ok(trip.signs.every((s) => s.at <= Date.now()));
});

test('a picture that is too old is said to be, is never read and never goes out', async () => {
  const { trip, picture, rest, reads } = phone(() => null);
  trip.addEarlier([{ file: picture(SHELL()), taken: taken(Date.now() - 73 * HOUR, spot(0)) }]);
  await rest();
  assert.equal(trip.needs(trip.signs[0]), 'old');
  assert.equal(reads(), 0);
});

test('two visits to one station: only the later prices go out, each with its own time', async () => {
  const { trip, picture, rest } = phone(() => null);
  const at = Date.now() - 30 * HOUR;
  const later = () => sign('Shell', [['Regular', '2.799'], ['Plus', '3.099'], ['Diesel', '3.399']]);
  trip.addEarlier([{ file: picture(SHELL()), taken: taken(at, spot(0)) }, { file: picture(later()), taken: taken(at + 26 * HOUR, spot(0)) }]);
  await rest();
  assert.deepEqual(trip.signs.map((s) => trip.needs(s)), ['newer', 'nothing']);
  assert.deepEqual(trip.finish([trip.signs[1].id]).map((o) => o.given.prices.regular), [2799]);
  // And the older one doesn't get another turn.
  assert.equal(trip.signs.length, 0);
});

test('the same picture added twice counts once', async () => {
  const { trip, picture, rest } = phone(() => null);
  const file = picture(SHELL());
  const at = Date.now() - HOUR;
  trip.addEarlier([{ file, taken: taken(at, spot(0)) }]);
  trip.addEarlier([{ file, taken: taken(at, spot(0)) }]);
  await rest();
  assert.equal(trip.signs.length, 1);
});

test('saved pictures added from a station belong to it, and those of one visit are read as one sign', async () => {
  const { trip, picture, rest } = phone(() => null);
  const at = Date.now() - 5 * HOUR;
  const dim = sign('Shell', [['Regular', '2.89?'], ['Plus', '3.1?9'], ['Diesel', '3.499']]);
  const id = trip.addEarlier([{ file: picture(dim), taken: taken(at) }, { file: picture(SHELL()), taken: taken(at + 60_000) }, { file: picture(SHELL()), taken: taken(null) }], { known: TOWN[0] });
  await rest();
  assert.equal(trip.signs.length, 1);
  const [snap] = trip.signs;
  assert.equal(snap.id, id);
  assert.equal(trip.needs(snap), 'nothing');
  assert.deepEqual(trip.finish([snap.id]).map((o) => [o.station.id, o.at, o.given.prices.midgrade]), [['shell', at + 60_000, 3199]]);
});

test('a saved picture that shows another chain, or was taken miles away, asks for a look first', async () => {
  const { trip, picture, rest } = phone(() => null);
  const at = Date.now() - 5 * HOUR;
  trip.addEarlier([{ file: picture(MOBIL()), taken: taken(at) }], { known: TOWN[0] });
  await rest();
  const [mobil] = trip.signs;
  assert.deepEqual(trip.doubt(mobil), { brand: 'Mobil' });
  assert.equal(trip.needs(mobil), 'look');
  trip.check(mobil.id, trip.digits(mobil));
  assert.equal(trip.needs(mobil), 'nothing');

  // Its own name is on the sign, but at another of that chain's stations.
  const other = phone(() => null);
  other.trip.addEarlier([{ file: other.picture(SHELL()), taken: taken(at, spot(4)) }], { known: TOWN[0] });
  await other.rest();
  assert.equal(other.trip.needs(other.trip.signs[0]), 'look');
});

test('one more saved picture of the same sign fills in what was missing', async () => {
  const { trip, picture, rest } = phone(() => null);
  const at = Date.now() - 5 * HOUR;
  const dim = sign('Shell', [['Regular', '2.89?'], ['Plus', '3.1?9'], ['Diesel', '3.499']]);
  const id = trip.addEarlier([{ file: picture(dim), taken: taken(at) }], { known: TOWN[0] }) as number;
  await rest();
  assert.equal(trip.needs(trip.signs[0]), 'digits');
  assert.equal(trip.addEarlier([{ file: picture(SHELL()), taken: taken(at + 60_000) }], { same: id }), id);
  await rest();
  assert.equal(trip.signs.length, 1);
  assert.equal(trip.needs(trip.signs[0]), 'nothing');
});

test('a sign with cash and card prices goes out with both, and fixing one by hand keeps the other', async () => {
  const { trip, picture, rest } = phone(() => spot(0));
  const lines = [line('Shell', 300, 0, 60), line('CASH', 300, 60, 30), line('CREDIT', 600, 60, 30), line('Regular', 0, 120, 40), line('2.899', 300, 120, 80), line('2.999', 600, 120, 80), line('Diesel', 0, 220, 40), line('3.499', 300, 220, 80), line('3.599', 600, 220, 80)];
  trip.add([picture(lines), picture(lines)], T);
  await rest();
  const [snap] = trip.signs;
  assert.equal(trip.needs(snap), 'nothing');
  const read = trip.digits(snap);
  assert.deepEqual(read, { regular: '299', regularCash: '289', diesel: '359', dieselCash: '349' });
  trip.check(snap.id, { ...read, regular: '27?' });
  assert.equal(trip.needs(trip.signs[0]), 'digits');
  trip.check(snap.id, { ...read, regular: '279' });
  assert.equal(trip.needs(trip.signs[0]), 'digits', 'cash over the card price is a slip');
  trip.check(snap.id, { ...read, regular: '309' });
  assert.deepEqual(trip.finish([snap.id]).map((o) => [o.given.prices, o.given.cash]), [[{ regular: 3099, diesel: 3599 }, { regular: 2899, diesel: 3499 }]]);
});

test('a sign with another brand than its station: saying that is its name now settles it', async () => {
  const { trip, picture, rest } = phone(() => spot(0));
  trip.add([picture(CHEVRON())], T, { known: TOWN[0] });
  await rest();
  const [snap] = trip.signs;
  assert.deepEqual(trip.doubt(snap), { brand: 'Chevron' });
  trip.renamed({ ...TOWN[0], name: 'Chevron' });
  assert.equal(trip.doubt(snap), null);
  assert.equal(trip.stationOf(snap)?.name, 'Chevron');
  assert.equal(trip.needs(snap), 'nothing');
});

/** A made-up Maverik sign: for some seconds under CREDIT, then under NITRO. */
const maverik = (word: string, rows: [string, string][]) => [...sign('MAVERIK', rows), ...(word ? [line(word, 600, 50, 40)] : [])];
const CREDIT = (word = 'CREDIT') => maverik(word, [['Unleaded', '3.169'], ['Diesel', '4.169']]);
const NITRO = (word = 'NITRO') => maverik(word, [['Unleaded', '3.019'], ['Diesel', '4.019']]);
const BOTH = { prices: { regular: 3169, diesel: 4169 }, cash: {}, nitro: { regular: 3019, diesel: 4019 } };

test('a Maverik sign snapped twice, once for each of its prices, is one sign with both', async () => {
  const { trip, picture, rest } = phone(() => spot(30.01));
  trip.add([picture(CREDIT()), picture(CREDIT()), picture(CREDIT())], T);
  // It took a while to change.
  trip.add([picture(NITRO()), picture(NITRO()), picture(NITRO())], T + 90_000);
  await rest();
  assert.equal(trip.signs.length, 1);
  const [snap] = trip.signs;
  assert.equal(trip.needs(snap), 'nothing');
  assert.ok(trip.shown(snap).file && trip.shownNitro(snap)?.file && trip.shown(snap).file !== trip.shownNitro(snap)?.file, 'there is a picture to compare each of them with');
  assert.equal(snap.shots.filter((s) => s.file).length, 2, 'and the others are let go');
  assert.deepEqual(trip.finish([snap.id]).map((o) => [o.station.id, o.given]), [['maverik', BOTH]]);
});

test('saved pictures of one visit to a Maverik: all of them are read, and both prices go in', async () => {
  const { trip, picture, rest, reads } = phone(() => null);
  const taken = (seconds: number) => ({ at: T + seconds * 1000, place: null, hidden: true });
  trip.addEarlier([{ file: picture(CREDIT('')), taken: taken(0) }, { file: picture(CREDIT('')), taken: taken(5) }, { file: picture(NITRO()), taken: taken(70) }], { known: TOWN[4] });
  await rest();
  assert.equal(reads(), 3);
  assert.equal(trip.needs(trip.signs[0]), 'nothing');
  assert.deepEqual(trip.given(trip.signs[0]), BOTH);
});

test('two saved pictures without a place become one sign once the person says both are that Maverik', async () => {
  const { trip, picture, rest } = phone(() => null, spot(30));
  const taken = (seconds: number) => ({ at: T + seconds * 1000, place: null, hidden: true });
  trip.addEarlier([{ file: picture(NITRO()), taken: taken(0) }, { file: picture(CREDIT()), taken: taken(70) }]);
  await rest();
  const [first, second] = trip.signs;
  trip.pick(first.id, TOWN[4]);
  assert.deepEqual(trip.given(first), { prices: {}, cash: {}, nitro: BOTH.nitro });
  assert.equal(trip.needs(first), 'nothing', 'the Nitro prices alone are worth sharing');
  trip.pick(second.id, TOWN[4]);
  assert.equal(trip.signs.length, 1);
  assert.deepEqual(trip.given(trip.signs[0]), BOTH);
});

test('a Maverik sign without a word that could be read: the person says which price it is', async () => {
  const { trip, picture, rest } = phone(() => spot(30.01));
  trip.add([picture(NITRO(''))], T);
  await rest();
  const [snap] = trip.signs;
  assert.deepEqual([trip.needs(snap), trip.unlit(snap)], ['pay', true]);
  trip.check(snap.id, { regular: '', regularNitro: '301', diesel: '', dieselNitro: '401' });
  assert.deepEqual([trip.needs(snap), trip.unlit(snap)], ['nothing', false]);
  assert.deepEqual(trip.finish([snap.id]).map((o) => o.given), [{ prices: {}, cash: {}, nitro: BOTH.nitro }]);
});

test('the other price, taken again for the same sign, settles which one the first was', async () => {
  const { trip, picture, rest } = phone(() => spot(30.01));
  const id = trip.add([picture(CREDIT(''))], T);
  await rest();
  assert.equal(trip.needs(trip.signs[0]), 'pay');
  trip.add([picture(NITRO())], T + 40_000, { same: id });
  await rest();
  assert.deepEqual([trip.signs.length, trip.needs(trip.signs[0])], [1, 'nothing']);
  assert.deepEqual(trip.given(trip.signs[0]), BOTH);
});

test('a price fixed by hand stays when the other one of the sign is added later', async () => {
  const { trip, picture, rest } = phone(() => spot(30.01));
  const id = trip.add([picture(CREDIT())], T);
  await rest();
  trip.check(id, { regular: '317', diesel: '416', regularNitro: '' });
  trip.add([picture(NITRO())], T + 40_000, { same: id });
  await rest();
  assert.deepEqual(trip.given(trip.signs[0]), { ...BOTH, prices: { regular: 3179, diesel: 4169 } });
});

test('the same two pictures at a station that is no Maverik stay two prices that disagree', async () => {
  const { trip, picture, rest } = phone(() => null);
  const plain = (regular: string) => sign('', [['Regular', regular], ['Diesel', '4.019']]);
  trip.addEarlier([{ file: picture(plain('3.169')), taken: { at: T, place: null, hidden: true } }, { file: picture(plain('3.019')), taken: { at: T + 5000, place: null, hidden: true } }], { known: TOWN[3] });
  await rest();
  assert.notEqual(trip.needs(trip.signs[0]), 'nothing');
  assert.deepEqual(trip.given(trip.signs[0]).nitro, {});
});

test('signs kept on the phone by an older copy of the page still go out with what was typed', async () => {
  const { trip, rest } = phone(() => null);
  const old = { id: 7, at: T, undated: false, earlier: false, hidden: false, fix: null, near: null, told: false, around: [], known: TOWN[4], shots: [], picked: null, typed: { regular: '316', midgrade: '', premium: '', diesel: '', regularCash: '' }, checked: true, meant: null, apart: false, not: null };
  trip.bringBack([old as unknown as Snap]);
  await rest();
  assert.equal(trip.needs(trip.signs[0]), 'nothing');
  assert.deepEqual(trip.finish([7]).map((o) => o.given), [{ prices: { regular: 3169 }, cash: {}, nitro: {} }]);
});
