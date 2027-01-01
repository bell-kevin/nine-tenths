/**
 * Two phones, one gas station. Drives the built site in real browsers (Chromium
 * as an Android phone, WebKit as an iPhone) against stand-in relays on this
 * computer, never the public ones, and with a made-up town's stations.
 *
 *   npm run test:browser          needs: npx playwright install chromium webkit
 *
 * Pictures go to test-results/.
 */
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { SITE, openStage, spotProblems } from './stage.mjs';
import { tagged } from '../tags.ts';
import { SPOT, cameraPrices, drawSign, fakeCamera, outside, rows } from './town.mjs';
import { geohash } from '../../src/engine/geo.ts';
import { makeChange, makeReport, newKey } from '../../src/engine/post.ts';

const stage = await openStage();
const { relays, picture } = stage;
const { problems, watch, checkAccess, fits } = spotProblems();
const mapIsIn = (page) => page.waitForTimeout(3500);
const began = Date.now();
const step = (text) => console.log(`- ${text} (${Math.round((Date.now() - began) / 1000)} s)`);
const pages = [];

const android = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const iphone = await webkit.launch();
try {
  const oneContext = await android.newContext({ viewport: { width: 412, height: 860 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, reducedMotion: 'reduce', geolocation: SPOT, permissions: ['geolocation'], locale: 'en-US' });
  const twoContext = await iphone.newContext({ viewport: { width: 390, height: 760 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, colorScheme: 'dark', reducedMotion: 'reduce', locale: 'en-US' });
  await oneContext.addInitScript(fakeCamera);
  const one = await oneContext.newPage();
  const two = await twoContext.newPage();
  pages.push(one, two);
  watch(one, 'one');
  watch(two, 'two');

  step('phone one already allows location, so it opens on the stations around it');
  await one.goto(SITE);
  await one.getByRole('heading', { name: 'No price yet' }).waitFor();
  await one.getByText('Nobody has shared a price here this week').waitFor();
  await mapIsIn(one);
  await picture(one, '1-nobody-yet');
  await checkAccess(one, 'list');
  await fits(one, 'list');

  step('phone two types a town instead');
  await two.goto(SITE);
  await two.getByRole('heading', { name: 'Find cheap gas nearby' }).waitFor();
  await picture(two, '2-first-visit-dark');
  await checkAccess(two, 'first visit');
  await two.getByRole('combobox').fill('springfield il');
  await two.getByRole('option', { name: 'Springfield, IL' }).click();
  await two.getByRole('heading', { name: 'No price yet' }).waitFor();

  const type = async (page, digits) => {
    for (const d of digits) await page.locator('.key', { hasText: d }).click();
  };
  const snap = async (page, button, file) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
    await chooser.setFiles(file);
  };
  const stamp = (ms) => new Date(ms).toISOString().slice(0, 19).replaceAll('-', ':').replace('T', ' ');
  const hours = (n) => Math.floor(Date.now() / 1000) * 1000 - n * 3600_000;
  const earlier = async (name, prices, tags, word = null) => {
    const drawn = await drawSign(android, name, prices, word);
    return { ...drawn, name: `${name}.jpg`, buffer: Buffer.from(tagged(drawn.buffer, { zone: '+00:00', ...tags })) };
  };
  const atMaverik = one.locator('.row-main', { hasText: 'Maverik' });
  const maverikHas = (relay = relays[0]) => Object.fromEntries([...relay.events.values()].map((e) => [e.tags.find((t) => t[0] === 'd')?.[1], e]).filter(([slot]) => /^(nitro:)?(ethanolfree:)?n1012$/.test(slot)).map(([slot, e]) => [slot, JSON.parse(e.content)]));
  await oneContext.setGeolocation(SPOT);
  step('a Maverik sign under NITRO that names it too: that price goes out apart from the grades, and never as what everybody pays');
  await atMaverik.click();
  await snap(one, one.getByRole('button', { name: 'Upload the sign' }), [await earlier('MAVERIK', [['Unleaded', '2.74'], ['Ethanol Free', '3.14'], ['Diesel', '3.34']], { taken: stamp(hours(0)) }, 'NITRO')]);
  await one.getByRole('button', { name: 'Share 3 prices' }).waitFor({ timeout: 60000 });
  await one.waitForTimeout(400);
  await picture(one, '65-ethanol-free-nitro');
  await checkAccess(one, 'ethanol-free with Nitro');
  await fits(one, 'ethanol-free with Nitro');
  await one.getByRole('button', { name: 'Share 3 prices' }).click();
  await one.getByText('Shared. Thank you!').waitFor({ timeout: 30000 });
  assert.deepEqual(Object.fromEntries(Object.entries(maverikHas()).filter(([, prices]) => Object.keys(prices).length > 0)), { 'nitro:n1012': { regular: 2.749, diesel: 3.349 }, 'nitro:ethanolfree:n1012': { ethanolfree: 3.149 } });
  await one.locator('.fuel', { hasText: '$3.14 with Nitro card' }).waitFor();
  await one.locator('.toast').waitFor({ state: 'detached', timeout: 15000 });
  await picture(one, '66-station-ethanol-free-nitro');
  await one.getByRole('button', { name: 'Take them back' }).click();
  await one.getByRole('button', { name: 'Take them back' }).waitFor({ state: 'detached' });
  // They go one after the other.
  for (let i = 0; i < 100 && Object.values(maverikHas()).some((prices) => Object.keys(prices).length > 0); i++) await one.waitForTimeout(200);
  assert.deepEqual(Object.values(maverikHas()).filter((prices) => Object.keys(prices).length > 0), []);
  await one.getByRole('button', { name: 'Close' }).click();

  step('a station the map does not have: phone one adds it, prices and all, and only sees it itself');
  await oneContext.setGeolocation(SPOT);
  await one.getByRole('button', { name: 'Go to my location' }).click();
  await one.waitForTimeout(1500);
  await one.locator('.list-end').getByRole('button', { name: 'Add it' }).click();
  await one.locator('.pin-map .maplibregl-canvas').waitFor();
  await mapIsIn(one);
  await one.getByLabel('What does its sign say?').fill('shel');
  await one.getByRole('button', { name: 'Shell', exact: true }).click();
  // The pin starts where the phone is, and that spot never goes out without saying so.
  await one.getByRole('button', { name: 'Add Shell right here' }).waitFor();
  const map = await one.locator('.pin-map .map').boundingBox();
  await one.mouse.move(map.x + 200, map.y + 120);
  await one.mouse.down();
  for (let i = 1; i <= 8; i++) await one.mouse.move(map.x + 200 - i * 10, map.y + 120 + i * 6);
  await one.mouse.up();
  await one.getByRole('button', { name: 'Add Shell', exact: true }).waitFor();
  await one.waitForTimeout(1500);
  await picture(one, '46-a-missing-station');
  await checkAccess(one, 'a missing station');
  await fits(one, 'a missing station');
  await one.getByRole('button', { name: 'Add Shell', exact: true }).click();
  await one.getByText('Everyone else sees it once a second person agrees.').waitFor({ timeout: 30000 });
  await one.getByRole('heading', { name: 'Shell' }).waitFor();
  await one.getByText('You added this station.').waitFor();
  const notes = () => [...relays[0].events.values()].filter((e) => e.tags.some((t) => t[0] === 'd' && t[1].startsWith('about:n8')));
  const [added] = notes().map((e) => JSON.parse(e.content));
  assert.equal(added.name, 'Shell');
  assert.ok(Math.hypot(added.lat - SPOT.latitude, added.lng - SPOT.longitude) > 0.0003, 'the pin’s spot goes out, not the phone’s');
  await one.locator('.fuel').first().click();
  await type(one, '274');
  await one.getByRole('button', { name: 'Share price' }).click();
  await one.getByText('Shared. Thank you!').waitFor({ timeout: 30000 });
  await picture(one, '47-added');
  await checkAccess(one, 'an added station');
  await one.getByRole('button', { name: 'Close' }).click();
  await one.locator('.row', { hasText: 'Shell' }).locator('.sign[aria-label="$2.74"]').waitFor();

  step('phone two is asked whether it is there, says yes, and then it is there for everyone');
  const question = two.locator('section', { hasText: 'Is this station there?' });
  await question.getByText('Shell').waitFor({ timeout: 30000 });
  assert.equal(await two.locator('.list .sign[aria-label="$2.74"]').count(), 0, 'one person can’t add a station for everyone');
  await question.scrollIntoViewIfNeeded();
  await picture(two, '48-is-it-there-dark');
  await checkAccess(two, 'is it there, dark');
  await two.getByRole('button', { name: 'Yes, Shell is there' }).click();
  await two.getByText('Thank you! Everyone sees it now.').waitFor({ timeout: 30000 });
  await two.locator('.row', { hasText: 'Shell' }).locator('.sign[aria-label="$2.74"]').waitFor();
  assert.equal(notes().length, 2);
  await question.waitFor({ state: 'detached' });

  step('a wrong name: fixed for phone one, then for everyone, and undone again');
  await one.locator('.row-main', { hasText: 'QuickWay' }).first().click();
  await one.getByRole('button', { name: 'Wrong name?' }).click();
  await one.getByLabel('What does its sign say?').fill('prai');
  await picture(one, '49-wrong-name');
  await checkAccess(one, 'a wrong name');
  await one.getByRole('button', { name: 'Prairie Star', exact: true }).click();
  await one.getByRole('button', { name: 'Save Prairie Star' }).click();
  await one.getByRole('heading', { name: 'Prairie Star' }).waitFor();
  await one.getByText('The map calls it QuickWay.').waitFor();
  await two.locator('.row-main', { hasText: 'QuickWay' }).first().click();
  await two.getByText('Someone says the sign says Prairie Star now. Does it?').waitFor({ timeout: 30000 });
  await picture(two, '50-does-it-dark');
  await checkAccess(two, 'does it say that, dark');
  await two.getByRole('button', { name: 'Yes', exact: true }).click();
  await two.getByRole('heading', { name: 'Prairie Star' }).waitFor();
  await one.getByText('Others say so too, so everyone sees it.').waitFor({ timeout: 30000 });
  await one.getByRole('button', { name: 'Undo it' }).click();
  await one.getByRole('heading', { name: 'QuickWay' }).waitFor();
  await one.getByRole('button', { name: 'Close' }).click();
  await two.getByRole('button', { name: 'Close' }).click();

  step('a stranger’s made-up name is never shown to anyone else');
  const stranger = newKey();
  const rude = makeChange(stranger.secret, 'n1001', geohash({ lat: SPOT.latitude, lng: SPOT.longitude }), { name: 'Something Rude', spot: null }, Math.floor(Date.now() / 1000));
  relays[0].events.set('rude', rude);
  await one.reload();
  await one.locator('.row-main', { hasText: 'Prairie Gas & Go' }).click();
  await one.getByText('Someone says this station has another name now.').waitFor({ timeout: 30000 });
  assert.equal(await one.getByText('Something Rude').count(), 0);
  await one.getByRole('button', { name: 'Still Prairie Gas & Go' }).click();
  await one.getByText('Someone says this station has another name now.').waitFor({ state: 'detached' });
  await one.getByRole('button', { name: 'Close' }).click();

} catch (error) {
  // What was on the two phones when it went wrong.
  await Promise.all(pages.map((page, i) => page.screenshot({ path: stage.file(`failed-${i + 1}`), timeout: 10000 }).catch(() => console.error(`phone ${i + 1} is stuck`))));
  throw error;
} finally {
  await Promise.all([android.close(), iphone.close(), stage.close()]);
}
if (problems.length > 0) {
  console.error(`\nProblems:\n${[...new Set(problems)].join('\n')}`);
  process.exit(1);
}
console.log('All good.');
process.exit(0);
