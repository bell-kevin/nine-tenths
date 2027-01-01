import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addressText, hoursText, toStation, townText } from '../src/engine/stations.ts';
import { directionsTo, osmPage } from '../src/lib/directions.ts';

test('a short row fills in what it left off', () => {
  const s = toStation(['n5', 40, -90]);
  assert.equal(s.name, 'Gas station');
  assert.equal(addressText(s), '');
  assert.equal(hoursText(s), '');
  assert.equal(s.diesel, false);
});

test('flags, address and hours read well', () => {
  const s = toStation(['w5', 40, -90, 'Fuel Stop', '1 Main St', 'Springfield', 'IL', 1 + 4, 'Mo-Su 05:00-23:30']);
  assert.equal(s.diesel && s.e85, true);
  assert.equal(s.allDay || s.members, false);
  assert.equal(addressText(s), '1 Main St, Springfield');
  assert.equal(hoursText(s), '5 AM to 11:30 PM, every day');
  assert.equal(hoursText({ ...s, hours: 'Mo-Sa 06:00-24:00' }), '6 AM to 12 AM, Mon to Sat');
  assert.equal(hoursText({ ...s, hours: 'Mo-Fr 06:00-20:00; Sa off' }), '', "hours it can't read are left out");
  assert.equal(hoursText({ ...s, allDay: true }), 'Open 24 hours');
  assert.equal(hoursText({ ...s, hours: 'Mo-Su 00:00-24:00' }), 'Open 24 hours', 'not "12 AM to 12 AM"');
  assert.equal(hoursText({ ...s, hours: '00:00-23:59' }), 'Open 24 hours');
  assert.equal(hoursText({ ...s, hours: 'Mo-Fr 00:00-00:00' }), 'Open 24 hours, Mon to Fri');
});

test('a guessed town says it is only near', () => {
  assert.equal(addressText(toStation(['n5', 40, -90, 'Fuel Stop', '', '~Springfield', 'IL'])), 'Near Springfield');
  assert.equal(addressText(toStation(['n5', 40, -90, 'Fuel Stop', '1 Main St', '~Springfield', 'IL'])), '1 Main St');
});

test('from far off, the town and the state say more than the street', () => {
  assert.equal(townText(toStation(['n5', 40, -90, 'Fuel Stop', '1 Main St', 'Springfield', 'IL'])), 'Springfield, IL');
  assert.equal(townText(toStation(['n5', 40, -90, 'Fuel Stop', '1 Main St', '~Springfield', 'IL'])), 'Near Springfield, IL');
  assert.equal(townText(toStation(['n5', 40, -90, 'Fuel Stop', '1 Main St', '', 'IL'])), '1 Main St, IL');
  assert.equal(townText(toStation(['n5', 40, -90])), '');
});

test('directions open the maps app that is already there', () => {
  const s = toStation(['w77', 40.5, -90.25, 'Fuel & Go']);
  assert.equal(directionsTo(s, 'Mozilla/5.0 (Linux; Android 16)'), 'geo:40.5,-90.25?q=40.5,-90.25(Fuel%20%26%20Go)');
  assert.match(directionsTo(s, 'Mozilla/5.0 (iPhone)'), /^https:\/\/maps\.apple\.com\/\?daddr=40\.5,-90\.25/);
  assert.match(directionsTo(s, 'Mozilla/5.0 (X11; Linux)'), /openstreetmap\.org\/directions/);
  assert.equal(osmPage(s), 'https://www.openstreetmap.org/way/77');
});
