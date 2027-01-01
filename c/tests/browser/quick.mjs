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

  const snap = async (page, button, file) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
    await chooser.setFiles(file);
  };
  /** Puts a sign in front of phone one's camera. */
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
  assert.deepEqual(Object.values(maverikHas()).filter((prices) => Object.keys(prices).length > 0), []);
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
