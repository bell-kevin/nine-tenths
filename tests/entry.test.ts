import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addedStation, withChanges } from '../src/engine/changes.ts';
import { clubIn, entryFor } from '../src/engine/entry.ts';
import { toStation } from '../src/engine/stations.ts';

const station = (name: string, flags: number) => toStation(['n5', 40, -90, name, '1 Main St', 'Springfield', 'IL', flags]);
const note = (name: string, flags: number) => entryFor(station(name, flags));

test('a warehouse club says whose membership it takes', () => {
  assert.deepEqual(note('Costco Gasoline', 8), { short: 'Membership needed', whole: 'You need a Costco membership to buy gas here.' });
  assert.equal(note("BJ's Wholesale Club", 9)?.whole, 'You need a BJ’s membership to buy gas here.');
  assert.match(note("Sam's Club", 8)?.whole ?? '', /^You need a Sam’s Club or Walmart\+ membership to buy gas here\. Only a few/);
  assert.equal(note('Lakeside Yacht Club', 8)?.whole, 'You need a membership to buy gas here.');
});

test('a station on a military base says you need to get in, club or not', () => {
  const base = { short: 'Only if you can access the base', whole: 'This gas station is on a military base. You cannot use it unless you can access the base.' };
  assert.deepEqual(note('Express', 16), base);
  assert.deepEqual(note('Costco', 16 + 8), base);
});

test('an exchange outside the gate is not about getting onto the base', () => {
  assert.deepEqual(note('Express', 1 + 64), { short: 'Military customers only', whole: 'This gas station belongs to a military exchange. You need to be allowed to shop there to buy gas.' });
});

test('everywhere else there is no note, whatever the name sounds like', () => {
  for (const name of ['Fuel Stop', 'Army Trail Gas', 'Costco', '']) assert.equal(note(name, 1 + 2 + 4), null, name);
});

test('clubs by name, and stations that only sound like one', () => {
  const names: [string, string | null][] = [['Costco', 'Costco'], ['costco gas station', 'Costco'], ['Sam’s Club Fuel Center', 'Sam’s Club'], ['Sams Club', 'Sam’s Club'], ["BJ's", 'BJ’s'], ["BJ's Gas", 'BJ’s'], ["BJ's Food Mart", null], ['BJ', null], ["Sam's Place", null], ['Country Club 26', null]];
  for (const [name, club] of names) assert.equal(clubIn(name), club, name);
});

test('a station that people add or rename gets the note its new name calls for', () => {
  const spot = { lat: 40, lng: -90 };
  assert.equal(addedStation('n81234567890123', { name: 'Costco', spot }, []).members, true);
  assert.equal(addedStation('n81234567890123', { name: 'Fuel Stop', spot }, []).members, false);
  const renamed = (from: string, flags: number, to: string) => withChanges([station(from, flags)], [{ station: 'n5', others: [], mine: { name: to, spot: null } }])[0];
  assert.equal(renamed('Fuel Stop', 1, "Sam's Club").members, true);
  assert.equal(renamed('Costco', 8, 'Fuel Stop').members, false);
  assert.equal(renamed('Costco', 0, 'Costco Gas').members, false, 'one that sells to everyone still does');
  assert.equal(renamed('Express', 16, 'Fuel Stop').base, true);
});
