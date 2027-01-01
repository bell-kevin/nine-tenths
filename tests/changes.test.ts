import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alreadyAdded, askedNear, cleanName, isAdded, isAgreed, nameKey, namesLike, newStationId, settle, spelled, withChanges } from '../src/engine/changes.ts';
import type { Change, Word } from '../src/engine/changes.ts';
import type { Station } from '../src/engine/stations.ts';
import { NOW } from './helpers.ts';

const HERE = { lat: 39.78, lng: -89.65 };
const near = (miles: number) => ({ lat: HERE.lat + miles / 69, lng: HERE.lng });
const station = (id: string, name: string, miles: number): Station => ({ id, name, ...near(miles), street: '1 Main St', town: 'Springfield', state: 'IL', diesel: true, allDay: false, e85: false, ethanolfree: false, members: false, base: false, hours: '' });
let count = 0;
const says = (name: string, spot: Change['spot'] = null, station = 'n1'): Change => ({ station, name, spot, at: NOW + ++count, key: `key${count}`, id: `id${count}`, cell: '9q8y' });
const word = (station: string, others: Change[], mine: Word['mine'] = null): Word => ({ station, others, mine });
const MAP = [station('n1', 'Phillips 66', 0), station('n2', 'Shell', 1)];
const names = (words: Word[], map = MAP) => withChanges(map, words).map((s) => s.name);
const NEW = newStationId();

test('one person cannot rename a station for anyone else, and two can', () => {
  assert.deepEqual(names([word('n1', [says('Sinclair')])]), ['Phillips 66', 'Shell']);
  assert.equal(settle(word('n1', [says('Sinclair')])).ask?.name, 'Sinclair', 'the next person is asked');
  const [renamed] = withChanges(MAP, [word('n1', [says('Sinclair'), says('SINCLAIR')])]);
  assert.deepEqual([renamed.name, renamed.was, renamed.by], ['Sinclair', 'Phillips 66', 'people']);
  assert.deepEqual(names([word('n1', [says('Sinclair'), says('Conoco')])]), ['Phillips 66', 'Shell'], 'two people who disagree change nothing');
});

test('your own word counts for you at once, whatever others say', () => {
  assert.deepEqual(names([word('n1', [], { name: 'Sinclair', spot: null })]), ['Sinclair', 'Shell']);
  assert.deepEqual(names([word('n1', [says('Sinclair'), says('Sinclair')], { name: '', spot: null })]), ['Phillips 66', 'Shell']);
  assert.equal(isAgreed(word('n1', [], { name: 'Sinclair', spot: null })), false);
  assert.equal(isAgreed(word('n1', [says('Sinclair')], { name: 'sinclair', spot: null })), true);
  assert.equal(isAgreed(word('n1', [says('Sinclair'), says(''), says('')], { name: 'Sinclair', spot: null })), false);
});

test('people who say the map is right hold off as many who say it is not', () => {
  assert.deepEqual(names([word('n1', [says('Sinclair'), says('Sinclair'), says(''), says('')])]), ['Phillips 66', 'Shell']);
  assert.deepEqual(names([word('n1', [says('Sinclair'), says('Sinclair'), says('')])]), ['Sinclair', 'Shell']);
  assert.equal(settle(word('n1', [says('Junk'), says(''), says('')])).ask, null, 'and nobody is asked again');
  assert.deepEqual(names([word('n1', [says('Sinclair'), says('Sinclair'), says('Conoco'), says('Conoco')])]), ['Sinclair', 'Shell'], 'a tie keeps what was there first');
});

test('a station that is missing: one person sees it, then two make it everyone’s', () => {
  const mine = { name: 'Chevron', spot: near(0.5) };
  const [, , own] = withChanges(MAP, [word(NEW, [], mine)]);
  assert.deepEqual([own.name, own.by, own.town, own.state], ['Chevron', 'me', '~Springfield', 'IL']);
  assert.deepEqual(names([word(NEW, [says('Chevron', near(0.5), NEW)])]), ['Phillips 66', 'Shell']);
  assert.deepEqual(names([word(NEW, [says('Chevron', near(0.5), NEW), says('Chevron', near(0.53), NEW)])]), ['Phillips 66', 'Shell', 'Chevron']);
  assert.deepEqual(names([word(NEW, [says('Chevron', near(0.5), NEW), says('Chevron', near(3), NEW)])]), ['Phillips 66', 'Shell'], 'two people who mean different spots do not agree');
  assert.deepEqual(names([word(NEW, [says('Chevron', near(0.5), NEW), says('Chevron', near(0.5), NEW), says('', null, NEW), says('', null, NEW)])]), ['Phillips 66', 'Shell'], 'and two who say it is not there');
});

test('once the map has the station too, or two people added it apart, it shows once', () => {
  const both = [says('Shell', near(1.02), NEW), says('Shell', near(1.02), NEW)];
  assert.deepEqual(names([word(NEW, both)]), ['Phillips 66', 'Shell']);
  const other = newStationId();
  const twice = [NEW, other].map((id) => word(id, [says('Chevron', near(0.5), id), says('Chevron', near(0.5), id)]));
  assert.deepEqual(names(twice), ['Phillips 66', 'Shell', 'Chevron']);
  assert.equal(withChanges(MAP, twice)[2].id, [NEW, other].sort()[0], 'everyone keeps the same one');
});

test('added stations far from a list stay out of it', () => {
  assert.deepEqual(names([word(NEW, [], { name: 'Chevron', spot: near(200) })]), ['Phillips 66', 'Shell']);
});

test('who gets asked: people close by, once', () => {
  const asked = [word(NEW, [says('Chevron', near(0.5), NEW)])];
  assert.deepEqual(askedNear(asked, HERE, 5).map((a) => a.name), ['Chevron']);
  assert.deepEqual(askedNear(asked, near(20), 5), []);
  assert.deepEqual(askedNear([word(NEW, asked[0].others, { name: '', spot: null })], HERE, 5), [], 'not again after an answer');
});

test('adding what someone else already added agrees with them', () => {
  const words = [word(NEW, [says('Chevron', near(0.5), NEW)])];
  assert.deepEqual(alreadyAdded(words, 'chevron', near(0.52)), { station: NEW, spot: near(0.5) });
  assert.equal(alreadyAdded(words, 'Sinclair', near(0.5)), null);
  assert.equal(alreadyAdded(words, 'Chevron', near(1)), null);
});

test('names: only what fits on a sign', () => {
  assert.equal(cleanName('  Love’s   Travel Stop '), "Love's Travel Stop");
  for (const good of ['76', 'BP', '7-Eleven', 'Kum & Go', 'Peña Fuel', "Casey's"]) assert.equal(cleanName(good), good);
  for (const bad of ['', 'x', 'a'.repeat(41), 'visit www.example', 'cheap.com', 'http://x', '<b>hi</b>', 'one\u202etwo', '!!', '- -']) assert.equal(cleanName(bad), null, bad);
  assert.equal(nameKey('7-ELEVEN'), nameKey('7 eleven'));
});

test('names to pick from: what fits what is typed, most common first', () => {
  const known = ['Shell', 'Chevron', 'Circle K', 'Sinclair', "Casey's General Store", 'Big Oak Shell'];
  assert.deepEqual(namesLike('', known, 3), ['Shell', 'Chevron', 'Circle K']);
  assert.deepEqual(namesLike('c', known), ['Chevron', 'Circle K', "Casey's General Store"]);
  assert.deepEqual(namesLike('she', known), ['Shell', 'Big Oak Shell']);
  assert.equal(spelled('SINCLAIR', known), 'Sinclair');
  assert.equal(spelled('Joe’s', known), 'Joe’s');
});

test('ids of added stations fit where a map’s id does, and are told apart from them', () => {
  assert.match(NEW, /^[nwr]\d{1,14}$/);
  assert.equal(isAdded(NEW), true);
  for (const id of ['n123', 'n90000000000001', 'w80000000000001']) assert.equal(isAdded(id), false);
});
