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

  step('phone one shares two prices in seven taps');
  const add = one.getByRole('button', { name: /^Add a price at/ }).first();
  const label = (await add.getAttribute('aria-label')).replace('Add a price at ', '');
  await add.click();
  const type = async (page, digits) => {
    for (const d of digits) await page.locator('.key', { hasText: d }).click();
  };
  await type(one, '289');
  await type(one, '309');
  await picture(one, '3-typing');
  await checkAccess(one, 'typing');
  await one.getByRole('button', { name: 'Share 2 prices' }).click();
  await one.getByText('Shared. Thank you!').waitFor({ timeout: 30000 });
  await picture(one, '4-shared');
  assert.equal(relays[0].events.size, 1);
  assert.equal(relays[1].events.size, 1);
  const [sent] = relays[0].events.values();
  assert.equal(sent.content, '{"regular":2.899,"midgrade":3.099}');
  assert.deepEqual(sent.tags.map((t) => t[0]), ['d', 'g', 'alt', 'expiration', 'nonce']);

  step('phone two sees it without touching anything');
  await two.getByRole('heading', { name: 'Last 24 hours' }).waitFor();
  await two.getByRole('img', { name: '$2.89' }).first().waitFor();
  await mapIsIn(two);
  await picture(two, '5-seen-on-the-other-phone-dark');
  await checkAccess(two, 'list with a price, dark');

  step('phone two says it is still right, and phone one hears two reports agree');
  await two.locator('.row-main').first().click();
  await checkAccess(two, 'station, dark');
  await picture(two, '6-station-dark');
  await two.getByRole('button', { name: 'Still right' }).click();
  await two.getByText('Shared. Thank you!').waitFor({ timeout: 40000 });
  await two.getByRole('button', { name: 'Close' }).click();
  await one.getByText('2 reports agree').first().waitFor();
  await one.goBack();
  await one.locator('dialog').waitFor({ state: 'detached' });
  assert.ok(one.url().startsWith(SITE), 'Back closes the sheet and stays on the page');

  step('a prank price is questioned, then kept out of the running');
  await one.getByRole('button', { name: /^Add a price at/ }).first().click();
  await type(one, '099');
  await one.getByText('Is that what the sign says?').waitFor();
  await picture(one, '7-prank');
  await one.getByRole('button', { name: 'Yes, share it' }).click();
  await one.getByText('Shared. Thank you!').waitFor({ timeout: 30000 });
  await two.getByRole('heading', { name: 'Not sure about these' }).waitFor();
  assert.equal(await two.locator('.list .sign').first().getAttribute('aria-label'), '$2.89', 'the prank is not the cheapest');

  step('Undo takes it back on both phones');
  await one.getByRole('button', { name: 'Undo' }).click();
  await two.getByRole('heading', { name: 'Not sure about these' }).waitFor({ state: 'detached' });
  await one.getByRole('button', { name: 'Close' }).click();

  step('a few more prices, to see the list and map with some life in them');
  for (const digits of ['285', '299', '315']) {
    await one.getByRole('button', { name: /^Add a price at/ }).first().click();
    await type(one, digits);
    await one.getByRole('button', { name: 'Share price' }).click();
    await one.getByText('Shared. Thank you!').waitFor({ timeout: 30000 });
    await one.getByRole('button', { name: 'Close' }).click();
    await one.locator('.toast').waitFor({ state: 'detached', timeout: 15000 });
  }
  await picture(one, '8-with-prices');
  const order = await one.locator('.list .sign').evaluateAll((s) => s.map((x) => x.getAttribute('aria-label')));
  assert.deepEqual(order.slice(0, 4), ['$2.85', '$2.89', '$2.99', '$3.15']);

  await one.evaluate(() => scrollTo(0, 420));
  await one.locator('.bar-solid').waitFor();
  await one.evaluate(() => scrollTo(0, 0));

  step('no signal: the page still opens, and a price waits its turn');
  await one.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await one.reload();
  await one.locator('.list .sign').first().waitFor();
  await oneContext.setOffline(true);
  relays.forEach((r) => r.hangUp());
  await one.reload();
  await one.getByRole('heading', { name: 'No price yet' }).waitFor({ timeout: 20000 });
  assert.equal(await one.locator('.list .sign').count(), 4, "this phone's own prices are still there");
  await one.getByRole('button', { name: /^Add a price at/ }).first().click();
  await type(one, '305');
  await one.getByRole('button', { name: 'Share price' }).click();
  await one.getByText("No signal right now. It's saved and goes out by itself.").waitFor({ timeout: 30000 });
  await one.getByRole('button', { name: 'Close' }).click();
  // And one that the relays do have is taken back while there's no signal.
  await one.locator('.row-main', { hasText: 'Prairie Gas & Go' }).click();
  await one.getByRole('button', { name: 'Take them back' }).click();
  await one.getByRole('button', { name: 'Close' }).click();
  assert.ok(![...relays[0].events.values()].some((e) => e.content.includes('3.059')));
  await oneContext.setOffline(false);
  await one.getByText("Can’t reach the shared prices").waitFor({ state: 'detached', timeout: 60000 });
  await two.locator('.list .sign[aria-label="$3.05"]').waitFor({ timeout: 60000 });
  await two.locator('.list .sign[aria-label="$3.15"]').waitFor({ state: 'detached', timeout: 60000 });

  step('relays that say yes and forget it: the page says so, keeps trying, and the price gets out in the end');
  await one.getByRole('button', { name: 'Close' }).waitFor({ state: 'detached' });
  relays.forEach((r) => (r.mood.forgetful = true));
  await one.getByRole('button', { name: /^Add a price at/ }).first().click();
  await type(one, '301');
  await one.getByRole('button', { name: 'Share price' }).click();
  await one.getByText('No answer from the price relays yet.').waitFor({ timeout: 30000 });
  await one.getByText('are still on their way, so nobody else sees them yet').waitFor();
  await one.getByRole('button', { name: 'Close' }).click();
  await one.getByText('A price you shared isn’t out yet').waitFor({ timeout: 60000 });
  await picture(one, '34-not-out-yet');
  await checkAccess(one, 'not out yet');
  // Closing the page doesn't lose it either.
  await one.reload();
  await one.getByText('A price you shared isn’t out yet').waitFor({ timeout: 60000 });
  relays.forEach((r) => (r.mood.forgetful = false));
  await two.locator('.list .sign[aria-label="$3.01"]').waitFor({ timeout: 120000 });
  await one.getByText('A price you shared isn’t out yet').waitFor({ state: 'detached', timeout: 60000 });

  step('prices from an older copy of the page that never got out: they wait for the person’s word');
  const lost = (id, digits, sent, event) => ({ [id]: { secret: lostKey.secret, key: lostKey.key, cell: geohash({ lat: SPOT.latitude, lng: SPOT.longitude }), prices: { regular: digits }, at: Math.floor(Date.now() / 1000) - 3600, event, sent } });
  const lostKey = newKey();
  const never = makeReport(lostKey.secret, 'n1007', geohash({ lat: SPOT.latitude, lng: SPOT.longitude }), { regular: 2939 }, Math.floor(Date.now() / 1000) - 3600);
  const oldOnes = { ...lost('n1007', 2939, true, never), ...lost('n1009', 2949, false, null) };
  await one.evaluate((more) => localStorage.setItem('nine-tenths:mine', JSON.stringify({ ...JSON.parse(localStorage.getItem('nine-tenths:mine')), ...more })), oldOnes);
  await one.reload();
  await one.getByRole('heading', { name: 'Prices at 2 stations never got out' }).waitFor({ timeout: 30000 });
  await one.waitForTimeout(3000);
  assert.ok(![...relays[0].events.values()].some((e) => /2\.9[34]9/.test(e.content)), 'nothing goes out unasked');
  await picture(one, '39-never-got-out');
  await checkAccess(one, 'never got out');
  await fits(one, 'never got out');
  await one.getByRole('button', { name: 'Remove the price at Fuel Stop' }).click();
  await one.getByRole('heading', { name: 'A price of yours never got out' }).waitFor();
  await one.getByRole('button', { name: 'Share the price at Gas station' }).click();
  await two.locator('.list .sign[aria-label="$2.93"]').waitFor({ timeout: 60000 });
  await one.locator('.forgotten').waitFor({ state: 'detached' });
  assert.ok(![...relays[0].events.values()].some((e) => e.content.includes('2.949')));
  await one.locator('.toast').waitFor({ state: 'detached', timeout: 15000 });

  step('a picture of a sign: the station and the prices fill themselves in, and one tap shares them');
  const snap = async (page, button, file) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
    await chooser.setFiles(file);
  };
  /** Puts a sign in front of phone one's camera. */
  const holdUp = async (name, prices) => one.evaluate((jpeg) => window.holdUp(jpeg), (await drawSign(android, name, prices)).buffer.toString('base64'));
  const shutter = one.locator('.shutter');
  const loads = [];
  one.on('request', (r) => r.url().includes('/reader/') && loads.push(r.url()));
  await oneContext.setGeolocation(outside('Lakeside Gas'));
  await holdUp('Lakeside Gas', [['Regular', '2.76'], ['Plus', '3.06'], ['Premium', '3.46'], ['Diesel', '3.38']]);
  await one.getByRole('button', { name: 'Snap a sign' }).click();
  await one.getByText('The pictures stay on your phone.').waitFor();
  await checkAccess(one, 'before the first picture');
  await picture(one, '14-first-picture');
  assert.equal(loads.length, 0, 'the reader waits until the camera is used');
  await one.getByRole('button', { name: 'Open the camera' }).click();
  await one.locator('.shutter:enabled').waitFor();
  await one.waitForTimeout(300);
  await one.getByRole('button', { name: 'Upload pictures' }).waitFor();
  await checkAccess(one, 'camera');
  await fits(one, 'camera');
  await picture(one, '20-camera');
  await shutter.click();
  await one.getByText('Sign 1: 4 prices at Lakeside Gas').waitFor({ timeout: 60000 });
  await picture(one, '21-camera-one-sign');
  await one.getByRole('button', { name: 'Check it' }).click();
  await one.getByRole('button', { name: 'Share 4 prices' }).waitFor({ timeout: 60000 });
  await one.getByRole('heading', { name: 'Lakeside Gas' }).waitFor();
  await one.waitForTimeout(400);
  await picture(one, '15-read-from-a-picture');
  await checkAccess(one, 'read from a picture');
  await fits(one, 'read from a picture');
  assert.equal(loads.length, 3);
  const before = relays[0].events.size;
  await one.getByRole('button', { name: 'Share 4 prices' }).click();
  await one.getByText('Shared. Thank you!').waitFor({ timeout: 30000 });
  assert.equal(relays[0].events.size, before + 1);
  assert.ok([...relays[0].events.values()].some((e) => e.content === '{"regular":2.769,"midgrade":3.069,"premium":3.469,"diesel":3.389}'));
  await one.getByRole('button', { name: 'Close' }).click();
  await one.getByRole('button', { name: 'Snap a sign' }).waitFor();

  step('a drive past three stations: one press each, the first one twice, and all shared at the end');
  const drive = [
    ['Corner Fuel', [['Regular', '2.71'], ['Diesel', '3.32']]],
    ['QuickWay', [['Regular', '2.71'], ['Plus', '3.01'], ['Diesel', '3.32']]],
    ['Big Oak Truck Stop', [['Regular', '2.84'], ['Diesel', '3.27']]],
  ];
  await oneContext.setGeolocation(outside('Corner Fuel'));
  await holdUp(...drive[0]);
  await one.getByRole('button', { name: 'Snap a sign' }).click();
  const times = [];
  for (const [i, [name, prices]] of drive.entries()) {
    await oneContext.setGeolocation(outside(name));
    await holdUp(name, prices);
    await one.waitForTimeout(2500);
    times.push(Math.floor(Date.now() / 1000));
    await shutter.click();
    await one.locator('.shutter:enabled').waitFor();
    if (i === 0) {
      await one.getByRole('button', { name: 'Same sign again' }).click();
      await one.locator('.shutter:enabled').waitFor();
    }
    // Long enough for the phone to hear where it is before the car moves on.
    await one.waitForTimeout(1800);
  }
  await one.getByRole('button', { name: 'Check 3', exact: true }).click();
  await one.getByRole('button', { name: 'Share all 3' }).waitFor({ timeout: 90000 });
  assert.deepEqual(await one.locator('.card-name').allTextContents(), drive.map(([name]) => name));
  await one.waitForTimeout(400);
  await picture(one, '22-three-signs');
  await checkAccess(one, 'three signs');
  await fits(one, 'three signs');

  step('one of them is wrong: it is fixed by hand, and Back goes to the list, not off the page');
  await one.locator('.card-open').nth(2).click();
  await one.locator('.entry', { hasText: 'Regular' }).click();
  await type(one, '286');
  await picture(one, '23-one-of-three');
  await checkAccess(one, 'one of three signs');
  await one.getByRole('button', { name: 'Looks right' }).click();
  await one.locator('.card', { hasText: '$2.86' }).waitFor();
  await one.locator('.card-open').first().click();
  await one.getByRole('button', { name: 'Same sign again' }).waitFor();
  await one.goBack();
  await one.getByRole('button', { name: 'Share all 3' }).waitFor();

  step('closed by accident, page and all: the signs are still there');
  await one.getByRole('button', { name: 'Close' }).click();
  await one.getByRole('button', { name: 'Check 3 signs' }).waitFor();
  await one.waitForTimeout(300);
  assert.ok((await one.getByRole('button', { name: 'Check 3 signs' }).boundingBox()).y > 0, 'the waiting signs are in view');
  await picture(one, '24-signs-waiting');
  await one.reload();
  await one.getByRole('button', { name: 'Check 3 signs' }).click();
  const already = new Set([...relays[0].events.values()].map((e) => e.id));
  await one.getByRole('button', { name: 'Share all 3' }).click({ timeout: 90000 });
  await one.getByText('Shared 3 stations. Thank you!').waitFor({ timeout: 60000 });
  await picture(one, '25-shared-three');
  const fresh = [...relays[0].events.values()].filter((e) => !already.has(e.id));
  const near = (event) => times.findIndex((t) => Math.abs(event.created_at - t) <= 1);
  assert.deepEqual(fresh.sort((a, b) => a.created_at - b.created_at).map((e) => e.content), ['{"regular":2.719,"diesel":3.329}', '{"regular":2.719,"midgrade":3.019,"diesel":3.329}', '{"regular":2.869,"diesel":3.279}']);
  assert.deepEqual(fresh.map(near), [0, 1, 2], 'each price carries the time of its own picture');
  await one.getByRole('button', { name: /^Check \d/ }).waitFor({ state: 'detached' });

  step('an iPhone that keeps its location to itself: the person picks the station');
  await two.getByRole('button', { name: 'Snap a sign' }).click();
  // This stand-in iPhone has no camera of its own, so the page falls back to the phone's camera app.
  const itsApp = two.waitForEvent('filechooser');
  await two.getByRole('button', { name: 'Open the camera' }).click();
  const instead = two.getByRole('button', { name: 'Open the camera app' });
  await Promise.race([itsApp, instead.click().catch(() => {})]);
  await (await itsApp).setFiles(await drawSign(android, 'Corner Fuel', [['Unleaded', '2.81'], ['Diesel', '3.42']]));
  await two.getByRole('heading', { name: 'Which station is this?' }).waitFor({ timeout: 60000 });
  await two.waitForTimeout(400);
  await picture(two, '16-which-station-dark');
  await checkAccess(two, 'which station, dark');
  await two.locator('.choice', { hasText: 'Corner Fuel' }).click();
  await two.getByRole('button', { name: 'Share 2 prices' }).waitFor();
  await picture(two, '17-read-on-an-iphone-dark');

  step('and with its own camera app: the next sign joins the list');
  await snap(two, two.getByRole('button', { name: 'Next sign' }), await drawSign(android, 'QuickWay', [['Unleaded', '2.79'], ['Diesel', '3.40']]));
  await two.getByRole('heading', { name: '2 signs' }).waitFor();
  await two.locator('.card-note', { hasText: 'Which station is it?' }).waitFor({ timeout: 60000 });
  await two.getByRole('button', { name: 'Share 1 station' }).waitFor();
  await two.waitForTimeout(400);
  await picture(two, '26-two-signs-dark');
  await checkAccess(two, 'two signs, dark');
  await two.locator('.card-remove').first().click();
  // Back to one sign, which needs no list.
  await two.getByRole('button', { name: 'Remove', exact: true }).click();
  await two.locator('dialog').waitFor({ state: 'detached' });

  step('home again: pictures from earlier, one with its place, one whose place the phone took out, one too old');
  const stamp = (ms) => new Date(ms).toISOString().slice(0, 19).replaceAll('-', ':').replace('T', ' ');
  const hours = (n) => Math.floor(Date.now() / 1000) * 1000 - n * 3600_000;
  const earlier = async (name, prices, tags, word = null) => {
    const drawn = await drawSign(android, name, prices, word);
    return { ...drawn, name: `${name}.jpg`, buffer: Buffer.from(tagged(drawn.buffer, { zone: '+00:00', ...tags })) };
  };
  const at = (name) => ({ lat: outside(name).latitude, lng: outside(name).longitude });
  const [first, second] = [hours(5), hours(4)];
  const gallery = [
    await earlier('Fuel Stop', [['Regular', '2.75'], ['Diesel', '3.35']], { taken: stamp(first), place: at('Fuel Stop') }),
    await earlier('Lakeside Gas', [['Regular', '2.66'], ['Diesel', '3.29']], { taken: stamp(second), place: at('Lakeside Gas'), blanked: true }),
    await earlier('Corner Fuel', [['Regular', '2.59']], { taken: stamp(hours(100)), place: at('Corner Fuel') }),
  ];
  await oneContext.setGeolocation(outside('Corner Fuel'));
  await holdUp('Corner Fuel', [['Regular', '2.71']]);
  await one.getByRole('button', { name: 'Snap a sign' }).click();
  await one.locator('.shutter:enabled').waitFor();
  await picture(one, '27-camera-with-earlier');
  await snap(one, one.getByRole('button', { name: 'Upload pictures' }), gallery);
  await one.getByRole('button', { name: 'Share 1 station' }).waitFor({ timeout: 90000 });
  await one.getByText('Too old to share').waitFor();
  await picture(one, '28-from-earlier');
  await checkAccess(one, 'pictures from earlier');
  await fits(one, 'pictures from earlier');
  await one.locator('.card', { hasText: 'Which station is it?' }).locator('.card-open').click();
  await one.getByText('Your phone took the place out of this picture').waitFor();
  assert.equal(await one.locator('.choice .row-name').first().textContent(), 'Lakeside Gas', 'the station named on the sign comes first');
  await picture(one, '29-which-station');
  await one.getByRole('button', { name: 'Pick on the map' }).click();
  await one.locator('.which-map .maplibregl-canvas').waitFor();
  await mapIsIn(one);
  await picture(one, '30-which-station-map');
  await checkAccess(one, 'station on the map');
  await one.getByRole('button', { name: 'Pick from a list' }).click();
  await one.locator('.choice').first().click();
  await one.getByText(/^Taken /).waitFor();
  await picture(one, '31-earlier-and-ready');
  await one.getByRole('button', { name: 'Looks right' }).click();
  const had = new Set([...relays[0].events.values()].map((e) => e.id));
  await one.getByRole('button', { name: 'Share 2 stations' }).click();
  await one.getByText('Shared').first().waitFor({ timeout: 60000 });
  await one.waitForTimeout(3000);
  const went = [...relays[0].events.values()].filter((e) => !had.has(e.id)).sort((a, b) => a.created_at - b.created_at);
  // This phone's own newer price at Lakeside Gas stays, so only the other one goes out, with the time of its picture.
  assert.deepEqual(went.map((e) => [e.content, e.created_at * 1000]), [['{"regular":2.759,"diesel":3.359}', first]]);
  // What's left is the one that's too old, and it says so by itself.
  await one.getByText('That one is too old').waitFor();
  await picture(one, '32-too-old');
  await one.getByRole('button', { name: 'Remove' }).click();
  await one.locator('dialog').waitFor({ state: 'detached' });

  step('from a station’s Add button: a saved picture instead of typing, and one tap says when');
  await one.getByRole('button', { name: 'Close' }).waitFor({ state: 'detached' });
  await one.evaluate(() => (location.hash = ''));
  const adds = one.getByRole('button', { name: /^Add a price at Sunny/ });
  await adds.click();
  await one.getByText('or type the prices').waitFor();
  await picture(one, '35-add-two-ways');
  await checkAccess(one, 'add, two ways');
  await fits(one, 'add, two ways');
  await snap(one, one.getByRole('button', { name: 'Upload the sign' }), [await drawSign(android, 'Sunny’s', [['Unleaded', '2.77'], ['Diesel', '3.37']])]);
  await one.getByText('When was it taken?').waitFor({ timeout: 60000 });
  await one.getByRole('heading', { name: 'Sunny’s' }).waitFor();
  await picture(one, '36-one-tap-says-when');
  await checkAccess(one, 'one tap says when');
  await one.getByRole('button', { name: 'In the last hour' }).click();
  await one.getByRole('button', { name: 'Share 2 prices' }).click();
  await one.getByText('Shared. Thank you!').waitFor({ timeout: 30000 });
  const sunny = [...relays[0].events.values()].find((e) => e.content === '{"regular":2.779,"diesel":3.379}');
  assert.ok(sunny && Math.abs(Date.now() / 1000 - 3600 - sunny.created_at) < 60, 'it goes out as an hour old');
  await one.locator('.toast').waitFor({ state: 'detached', timeout: 15000 });
  await picture(one, '37-station-with-saved-picture');
  await checkAccess(one, 'station with an upload button');
  // The same button on the station's page, with a picture from across town.
  await snap(one, one.getByRole('button', { name: 'Upload the sign' }), [await earlier('Sunny’s', [['Regular', '2.71']], { taken: stamp(hours(0)), place: at('Lakeside Gas') })]);
  await one.getByText(/^This picture was taken .* from this station/).waitFor({ timeout: 60000 });
  await picture(one, '38-taken-somewhere-else');
  await one.getByRole('button', { name: 'Remove' }).click();
  await one.locator('dialog').waitFor({ state: 'detached' });

  step('an iPhone picture that says nothing about itself: the person says when');
  await two.getByRole('button', { name: 'Snap a sign' }).click();
  await snap(two, two.getByRole('button', { name: 'Upload pictures from earlier' }), await drawSign(android, 'Sunny’s', [['Unleaded', '2.77']]));
  await two.getByLabel('When was it taken?').waitFor({ timeout: 60000 });
  await picture(two, '33-when-dark');
  await checkAccess(two, 'when was it taken, dark');
  await two.getByRole('button', { name: 'Remove' }).click();
  await two.locator('dialog').waitFor({ state: 'detached' });

  step('the whole map: a drag still moves it when the browser changes the page’s height under the finger');
  await one.getByRole('button', { name: 'Full map' }).click();
  await one.waitForTimeout(1500);
  const finger = await oneContext.newCDPSession(one);
  const tallest = one.viewportSize();
  for (const height of [tallest.height - 64, tallest.height]) {
    const pill = await one.locator('.pill-best').first().elementHandle();
    const from = (await pill.boundingBox()).x;
    await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 400 }] });
    await one.setViewportSize({ width: tallest.width, height });
    await one.waitForTimeout(300);
    for (const x of [190, 170, 150, 130, 110]) {
      await finger.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: 400 }] });
      await one.waitForTimeout(60);
    }
    await one.waitForTimeout(300);
    await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await one.waitForTimeout(700);
    const moved = from - (await pill.boundingBox()).x;
    assert.ok(moved > 60, `moved ${moved}`);
    const [map, sheet] = [await one.locator('.map canvas').boundingBox(), one.viewportSize()];
    assert.ok(Math.abs(map.height - sheet.height) < 2, `the map is ${map.height} high on a page of ${sheet.height}`);
  }
  await one.getByRole('button', { name: 'Show list' }).click();

  step('a sign far down the road: one tap or two fingers bring it closer, and it stays that close for the next one');
  await oneContext.setGeolocation(outside('Big Oak Truck Stop'));
  await holdUp('Big Oak Truck Stop', [['Regular', '2.88'], ['Diesel', '3.31']]);
  await one.evaluate(() => (window.away = 6));
  await one.getByRole('button', { name: 'Snap a sign' }).click();
  await one.getByRole('button', { name: 'Zoom 4 times' }).click();
  await one.waitForFunction(() => window.cameraZoom() === 4);
  await one.waitForTimeout(400);
  await picture(one, '40-zoomed-in');
  await checkAccess(one, 'zoomed in');
  // Two fingers, moving together until the sign is half that size.
  const touch = await oneContext.newCDPSession(one);
  const at2 = (gap) => [{ x: 200 - gap, y: 300, id: 1 }, { x: 200 + gap, y: 300, id: 2 }];
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at2(120) });
  for (const gap of [110, 95, 80, 70, 60]) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at2(gap) });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await one.waitForFunction(() => Math.abs(window.cameraZoom() - 2) < 0.15);
  await one.getByRole('button', { name: 'Zoom 4 times' }).click();
  await shutter.click();
  await one.getByText(/^Sign 1: 2 prices/).waitFor({ timeout: 90000 });
  await one.getByRole('button', { name: 'Close the camera' }).click();
  const remove = async () => {
    await one.getByRole('button', { name: 'Remove', exact: true }).click();
    await one.locator('dialog').waitFor({ state: 'detached' });
  };
  await one.getByRole('button', { name: 'Check 1 sign' }).click();
  await remove();
  // A browser that keeps the camera's own zoom from pages: the middle of the picture is cut out instead.
  await one.evaluate(() => (window.zoomsTo = 1));
  await one.evaluate(() => (window.away = 2));
  await one.getByRole('button', { name: 'Snap a sign' }).click();
  await one.getByRole('button', { name: 'Zoom 2 times', pressed: true }).waitFor();
  assert.equal(await one.getByRole('button', { name: /^Zoom/ }).count(), 2, 'no closer than the picture has detail for');
  await one.getByText('Far sign?').waitFor();
  await picture(one, '41-zoomed-in-without-the-camera');
  await shutter.click();
  await one.getByRole('button', { name: 'Check it' }).click();
  await one.getByRole('button', { name: 'Share 2 prices' }).waitFor({ timeout: 90000 });
  await one.waitForTimeout(400);
  await picture(one, '42-read-from-far-away');
  await remove();
  await one.evaluate(() => Object.assign(window, { away: 1, zoomsTo: 5 }));

  step('a picture with no sign in it');
  await oneContext.setGeolocation(outside('Lakeside Gas'));
  await holdUp('Lakeside Gas', []);
  await one.getByRole('button', { name: 'Snap a sign' }).click();
  await shutter.click();
  await one.getByText('Sign 1: no prices in that one').waitFor({ timeout: 60000 });
  await one.getByRole('button', { name: 'Check it' }).click();
  await one.getByText('No prices could be read from that one').waitFor({ timeout: 60000 });
  await picture(one, '18-nothing-to-read');
  await checkAccess(one, 'nothing to read');
  await one.getByRole('button', { name: 'Look closer at the sign you tap' }).click();
  await one.getByText('No prices could be read there either').waitFor({ timeout: 60000 });
  await one.getByRole('button', { name: 'Close' }).click();
  await one.getByRole('button', { name: 'Snap a sign' }).waitFor();

  step('cash and card prices: typed, shared together, and seen on the other phone');
  await oneContext.setGeolocation(SPOT);
  await one.locator('.row-main', { hasText: 'Corner Fuel' }).first().click();
  await one.locator('.fuel', { hasText: 'Regular' }).click();
  await type(one, '272');
  await one.getByRole('button', { name: 'Cash prices too' }).click();
  await one.getByText('Now the cash price of regular.').waitFor();
  await type(one, '282');
  await one.getByText('has to be a little under the card price').waitFor();
  await one.getByRole('radio', { name: /^Regular with cash/ }).click();
  await type(one, '262');
  await picture(one, '43-cash-typed');
  await checkAccess(one, 'cash typed');
  await fits(one, 'cash typed');
  await one.getByRole('button', { name: 'Share 2 prices' }).click();
  await one.getByText('Shared. Thank you!').waitFor({ timeout: 30000 });
  await one.locator('.fuel', { hasText: '$2.62 with cash' }).waitFor();
  await one.locator('.toast').waitFor({ state: 'detached', timeout: 15000 });
  await picture(one, '44-station-with-cash');
  await checkAccess(one, 'station with cash');
  await one.getByRole('button', { name: 'Close' }).click();
  const cashOf = (content) => [...relays[0].events.values()].find((e) => e.content === content)?.tags.filter((t) => t[0] === 'cash');
  assert.deepEqual(cashOf('{"regular":2.729}'), [['cash', 'regular', '2.629']], 'the card price is the price, and cash goes beside it');
  await two.locator('.row', { hasText: '$2.62 with cash' }).locator('.sign[aria-label="$2.72"]').waitFor({ timeout: 30000 });

  step('and read off a sign with both');
  await oneContext.setGeolocation(outside('QuickWay'));
  await holdUp('QuickWay', [['Regular', '2.73', '2.63'], ['Diesel', '3.34', '3.24']]);
  await one.getByRole('button', { name: 'Snap a sign' }).click();
  await one.getByRole('button', { name: 'Zoom 1 times' }).click();
  await one.waitForTimeout(400);
  await shutter.click();
  await one.getByRole('button', { name: 'Check it' }).click();
  await one.getByRole('button', { name: 'Share 4 prices' }).waitFor({ timeout: 60000 });
  await one.waitForTimeout(400);
  await picture(one, '45-cash-read');
  await checkAccess(one, 'cash read');
  await one.getByRole('button', { name: 'Share 4 prices' }).click();
  await one.getByText('Shared. Thank you!').waitFor({ timeout: 30000 });
  assert.deepEqual(cashOf('{"regular":2.739,"diesel":3.349}'), [['cash', 'regular', '2.639'], ['cash', 'diesel', '3.249']]);
  await one.getByRole('button', { name: 'Close' }).click();
  await one.locator('.toast').waitFor({ state: 'detached', timeout: 15000 });

  step('a club and a station on a base: the list and their pages say who can fill up there');
  for (const [name, short, whole] of [['Farmers Co-op', 'Membership needed', 'You need a membership to buy gas here.'], ['Old Road Filling Station', 'Only if you can access the base', 'This gas station is on a military base. You cannot use it unless you can access the base.']]) {
    const row = one.locator('.row', { hasText: name });
    assert.equal(await row.locator('.row-need').textContent(), short);
    await row.locator('.row-main').click();
    assert.equal(await one.locator('dialog .need').textContent(), whole);
    await one.waitForTimeout(400);
    await picture(one, name === 'Farmers Co-op' ? '55-members-only' : '56-on-a-base');
    await checkAccess(one, name);
    await one.getByRole('button', { name: 'Close' }).click();
  }
  assert.equal(await one.locator('.row-need').count(), 2, 'nobody else has such a note');

  step('a Maverik, whose sign takes turns: both prices typed, and the normal one is the one that counts');
  const atMaverik = one.locator('.row-main', { hasText: 'Maverik' });
  /** What the relays have for it, by what each report is for. */
  const maverikHas = (relay = relays[0]) => Object.fromEntries([...relay.events.values()].map((e) => [e.tags.find((t) => t[0] === 'd')?.[1], e]).filter(([slot]) => /^(nitro:)?(ethanolfree:)?n1012$/.test(slot)).map(([slot, e]) => [slot, JSON.parse(e.content)]));
  await oneContext.setGeolocation(SPOT);
  await atMaverik.click();
  await one.locator('.fuel', { hasText: 'Regular' }).click();
  await one.getByText('Type the three big digits under CREDIT.').waitFor();
  await type(one, '288');
  await one.getByRole('button', { name: 'Nitro prices too' }).click();
  await one.getByText('Now the Nitro price of regular.').waitFor();
  await type(one, '298');
  await one.getByText('has to be a little under the normal price').waitFor();
  await one.getByRole('radio', { name: /^Regular with Nitro/ }).click();
  await type(one, '273');
  await picture(one, '57-nitro-typed');
  await checkAccess(one, 'Nitro typed');
  await fits(one, 'Nitro typed');
  await one.getByRole('button', { name: 'Share 2 prices' }).click();
  await one.getByText('Shared. Thank you!').waitFor({ timeout: 30000 });
  await one.locator('.fuel', { hasText: '$2.73 with Nitro card' }).waitFor();
  await one.getByText('Without it you pay the normal price.').waitFor();
  await one.locator('.toast').waitFor({ state: 'detached', timeout: 15000 });
  await picture(one, '58-station-with-nitro');
  await checkAccess(one, 'station with Nitro');
  await one.getByRole('button', { name: 'Close' }).click();
  assert.deepEqual(maverikHas(), { n1012: { regular: 2.889 }, 'nitro:n1012': { regular: 2.739 } });
  const seenBy = two.locator('.row', { hasText: '$2.73 with Nitro card' });
  await seenBy.locator('.sign[aria-label="$2.88"]').waitFor({ timeout: 30000 });
  const inOrder = (await two.locator('.list .sign').evaluateAll((all) => all.map((s) => Number(s.getAttribute('aria-label').slice(1))))).slice(0, 6);
  assert.deepEqual(inOrder, [...inOrder].sort((a, b) => a - b), 'the order goes by the normal prices');

  step('two saved pictures of its sign, one under each word: one sign with both prices');
  const turning = (word, regular, diesel) => earlier('MAVERIK', [['Unleaded', regular], ['Diesel', diesel]], { taken: stamp(hours(0)) }, word);
  await atMaverik.click();
  await snap(one, one.getByRole('button', { name: 'Upload the sign' }), [await turning('CREDIT', '2.89', '3.49'), await turning('NITRO', '2.74', '3.34')]);
  await one.getByRole('button', { name: 'Share 4 prices' }).waitFor({ timeout: 60000 });
  assert.equal(await one.locator('.turns .picture').count(), 2, 'a picture to compare each of them with');
  await one.waitForTimeout(400);
  await picture(one, '59-nitro-read');
  await checkAccess(one, 'Nitro read');
  await fits(one, 'Nitro read');
  await one.getByRole('button', { name: 'Share 4 prices' }).click();
  await one.getByText('Shared. Thank you!').waitFor({ timeout: 30000 });
  assert.deepEqual(maverikHas(), { n1012: { regular: 2.899, diesel: 3.499 }, 'nitro:n1012': { regular: 2.749, diesel: 3.349 } });
  await one.locator('.toast').waitFor({ state: 'detached', timeout: 15000 });

  step('a picture in which neither word can be read: the person says which, and the normal prices stay as they were');
  await snap(one, one.getByRole('button', { name: 'Upload the sign' }), [await turning('', '2.72', '3.32')]);
  await one.getByText('Does the sign say CREDIT or NITRO?').waitFor({ timeout: 60000 });
  assert.ok(await one.getByRole('button', { name: 'Say which price it is first' }).isDisabled());
  await picture(one, '60-credit-or-nitro');
  await checkAccess(one, 'CREDIT or NITRO');
  await fits(one, 'CREDIT or NITRO');
  await one.getByRole('button', { name: 'Nitro', exact: true }).click();
  await one.getByRole('button', { name: 'Share 2 prices' }).click();
  await one.getByText('Shared. Thank you!').waitFor({ timeout: 30000 });
  assert.deepEqual(maverikHas(), { n1012: { regular: 2.899, diesel: 3.499 }, 'nitro:n1012': { regular: 2.729, diesel: 3.329 } });
  await two.locator('.row', { hasText: '$2.72 with Nitro card' }).locator('.sign[aria-label="$2.89"]').waitFor({ timeout: 30000 });

  step('Undo takes back what just went out, and "Take them back" the rest');
  await one.getByRole('button', { name: 'Undo' }).click();
  await two.locator('.row', { hasText: 'with Nitro card' }).waitFor({ state: 'detached', timeout: 30000 });
  await two.locator('.row', { hasText: 'Maverik' }).locator('.sign[aria-label="$2.89"]').waitFor();
  await one.getByRole('button', { name: 'Take them back' }).click();
  await two.locator('.row', { hasText: 'Maverik' }).locator('.add').waitFor({ timeout: 30000 });
  await one.getByRole('button', { name: 'Close' }).click();
  await one.locator('.toast').waitFor({ state: 'detached', timeout: 15000 });

  step('gas without ethanol: typed in a place of its own, beside the normal price and never instead of it');
  const atOak = one.locator('.row-main', { hasText: 'Big Oak Truck Stop' });
  const oakHas = () => Object.fromEntries([...relays[0].events.values()].map((e) => [e.tags.find((t) => t[0] === 'd')?.[1], e]).filter(([slot]) => /^(ethanolfree:)?n1004$/.test(slot)).map(([slot, e]) => [slot, JSON.parse(e.content)]));
  const oak = { sign: await two.locator('.row', { hasText: 'Big Oak Truck Stop' }).locator('.sign').getAttribute('aria-label'), has: oakHas() };
  const freeTab = (page) => page.getByRole('radio', { name: 'Ethanol-free' });
  assert.equal(await freeTab(one).count(), 0, 'no button for it while nobody here has any');
  await atOak.click();
  await one.getByRole('button', { name: 'Add an ethanol-free price' }).click();
  await one.locator('.entry[aria-checked="true"]', { hasText: 'Ethanol-free' }).waitFor();
  await type(one, '356');
  await picture(one, '61-ethanol-free-typed');
  await checkAccess(one, 'ethanol-free typed');
  await fits(one, 'ethanol-free typed');
  await one.getByRole('button', { name: 'Share price' }).click();
  await one.getByText('Shared. Thank you!').waitFor({ timeout: 30000 });
  await one.locator('.fuel', { hasText: 'Ethanol-free' }).locator('.sign[aria-label="$3.56"]').waitFor();
  await one.locator('.toast').waitFor({ state: 'detached', timeout: 15000 });
  await picture(one, '62-station-with-ethanol-free');
  await checkAccess(one, 'station with ethanol-free');
  await one.getByRole('button', { name: 'Close' }).click();
  assert.deepEqual(oakHas(), { ...oak.has, 'ethanolfree:n1004': { ethanolfree: 3.569 } });
  await two.locator('.row', { hasText: '$3.56 ethanol-free' }).locator(`.sign[aria-label="${oak.sign}"]`).waitFor({ timeout: 30000 });
  await freeTab(one).click();
  await one.locator('.row', { hasText: 'Big Oak Truck Stop' }).locator('.sign[aria-label="$3.56"]').waitFor();
  assert.equal(await one.locator('.list .sign').count(), 1, 'the only one around');
  await picture(one, '63-by-ethanol-free');
  await checkAccess(one, 'list by ethanol-free');
  await one.getByRole('radio', { name: 'Regular' }).click();

  step('and read off a sign that names it');
  await atOak.click();
  await snap(one, one.getByRole('button', { name: 'Upload the sign' }), [await earlier('Big Oak', [['Regular', '2.85'], ['Ethanol Free', '3.55'], ['Diesel', '3.45']], { taken: stamp(hours(0)) })]);
  await one.getByRole('button', { name: 'Share 3 prices' }).waitFor({ timeout: 60000 });
  await one.waitForTimeout(400);
  await picture(one, '64-ethanol-free-read');
  await checkAccess(one, 'ethanol-free read');
  await fits(one, 'ethanol-free read');
  await one.getByRole('button', { name: 'Share 3 prices' }).click();
  await one.getByText('Shared. Thank you!').waitFor({ timeout: 30000 });
  assert.deepEqual(oakHas()['ethanolfree:n1004'], { ethanolfree: 3.559 });
  assert.deepEqual(Object.values(oakHas()).filter((prices) => prices.regular === 2.859), [{ regular: 2.859, diesel: 3.459 }]);
  await two.locator('.row', { hasText: '$3.55 ethanol-free' }).waitFor({ timeout: 30000 });
  await one.getByRole('button', { name: 'Take them back' }).click();
  await two.locator('.row', { hasText: 'ethanol-free' }).waitFor({ state: 'detached', timeout: 30000 });
  await one.getByRole('button', { name: 'Close' }).click();
  await one.locator('.toast').waitFor({ state: 'detached', timeout: 15000 });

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

  step('a price read by a road camera shows up, says so, and gives way to a person');
  const seenAt = Math.floor(Date.now() / 1000) - 600;
  stage.openPrices = cameraPrices({ 'Main Street Service': { regular: 2799 }, 'Lakeside Gas': { regular: 2999 } }, seenAt);
  await one.reload();
  const seen = one.locator('.row', { hasText: 'Main Street Service' });
  await seen.getByText('Traffic camera').waitFor({ timeout: 30000 });
  assert.equal(await seen.locator('.sign').getAttribute('aria-label'), '$2.79');
  assert.equal(await one.locator('.row', { hasText: 'Lakeside Gas' }).locator('.sign').getAttribute('aria-label'), '$2.76', "a person's newer price wins");
  await seen.locator('.row-main').click();
  await one.getByText('A computer read this off a picture').waitFor();
  await picture(one, '19-from-a-road-camera');
  await checkAccess(one, 'from a road camera');
  await one.getByRole('button', { name: 'Close' }).click();

  step('about, large text and a small screen');
  await one.getByRole('button', { name: 'About Nine Tenths' }).click();
  await one.getByText('2 of 2 answering now').waitFor({ timeout: 60000 });
  await checkAccess(one, 'about');
  await picture(one, '9-about');
  await one.getByRole('button', { name: 'Close' }).click();
  await one.setViewportSize({ width: 340, height: 700 });
  await one.addStyleTag({ content: ':root { font-size: 150% !important }' });
  await one.waitForTimeout(500);
  await fits(one, 'large text');
  await one.evaluate(() => scrollTo(0, 260));
  await one.waitForTimeout(300);
  await picture(one, '10-large-text');
  await one.locator('.row-main').first().click();
  await picture(one, '11-large-text-station');
  await one.getByRole('button', { name: /^Midgrade/ }).click();
  await picture(one, '12-large-text-typing');
  await fits(one, 'large text, typing');

  step('a computer');
  const wide = await android.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce', locale: 'en-US' });
  watch(wide, 'computer');
  await wide.goto(`${SITE}#at=39.78,-89.65`);
  await wide.locator('.list .sign').first().waitFor({ timeout: 60000 });
  await mapIsIn(wide);
  await wide.locator('.row-main').first().click();
  await picture(wide, '13-computer');
  await wide.getByRole('button', { name: 'Close' }).click();
  // One more than the map has: the station that phone one added and phone two agreed to. Big Oak's price was taken back.
  assert.equal(await wide.locator('.pill').count(), 11);

  step('miles are from the middle of the map, and it says so, until the person says where they are');
  const note = wide.getByText('Miles are from the middle of the map');
  await note.waitFor();
  const [nearRow, nearSheet] = [wide.locator('.row', { hasText: 'Lakeside Gas' }).first(), wide.locator('.station-head p').first()];
  const milesIn = async (place) => Number(/([\d.]+) mi\b/.exec(await place.innerText())?.[1]);
  const fromMap = await milesIn(nearRow);
  await nearRow.locator('.row-main').click();
  assert.match(await nearSheet.innerText(), /mi from the middle of the map/);
  await wide.getByRole('button', { name: 'Close' }).click();
  assert.equal(await wide.getByText('right here').count(), 0);
  const lakeside = outside('Lakeside Gas');
  await wide.context().grantPermissions(['geolocation']);
  await wide.context().setGeolocation({ latitude: lakeside.latitude + 0.0434, longitude: lakeside.longitude, accuracy: 10 });
  const pinned = await wide.locator('.pill').first().boundingBox();
  await wide.getByRole('button', { name: 'Measure from me' }).click();
  await note.waitFor({ state: 'detached' });
  assert.deepEqual(await wide.locator('.pill').first().boundingBox(), pinned, 'the map stays where it was');
  assert.equal(await milesIn(nearRow), 3, `it was ${fromMap} from the map`);
  await nearRow.locator('.row-main').click();
  assert.match(await nearSheet.innerText(), /^3\.0 mi from you/);
  await wide.getByRole('button', { name: 'Close' }).click();
  // Three minutes later the person is at the pump.
  await wide.waitForTimeout(5500);
  await wide.context().setGeolocation({ ...lakeside, accuracy: 10 });
  await wide.evaluate(() => {
    const now = Date.now.bind(Date);
    Date.now = () => now() + 180_000;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await nearRow.getByText('right here').waitFor({ timeout: 15000 });

  step('the only price around is for premium: under Regular it says so, marks the station, and one tap shows it');
  for (const relay of relays) relay.events.clear();
  stage.openPrices = cameraPrices({}, 0);
  const lakesideRow = rows.find((r) => r[3] === 'Lakeside Gas');
  const premium = makeReport(newKey().secret, lakesideRow[0], geohash({ lat: lakesideRow[1], lng: lakesideRow[2] }), { premium: 4649 }, Math.floor(Date.now() / 1000) - 3600);
  for (const relay of relays) relay.events.set('premium', premium);
  const visitor = await android.newPage({ viewport: { width: 412, height: 860 }, reducedMotion: 'reduce', locale: 'en-US' });
  pages.push(visitor);
  watch(visitor, 'visitor');
  await visitor.goto(`${SITE}#at=${lakesideRow[1]},${lakesideRow[2]}`);
  await visitor.getByText('There’s one premium price here, but none for regular yet.').waitFor({ timeout: 30000 });
  assert.equal(await visitor.getByText('Nobody has shared a price').count(), 0);
  await visitor.locator('.row', { hasText: 'Lakeside Gas' }).getByText('Premium $4.64').waitFor();
  await mapIsIn(visitor);
  await visitor.getByRole('button', { name: 'Full map' }).click();
  await visitor.waitForTimeout(1500);
  await picture(visitor, '48-only-premium');
  await checkAccess(visitor, 'only premium');
  await fits(visitor, 'only premium');
  /** How much of the map's yellow is around a point. */
  const yellowAt = async ({ x, y }) => {
    const shot = await visitor.screenshot({ clip: { x: x - 12, y: y - 12, width: 24, height: 24 } });
    return visitor.evaluate(async (png) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
      const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d');
      canvas.drawImage(image, 0, 0);
      const { data } = canvas.getImageData(0, 0, image.width, image.height);
      let count = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] > 230 && data[i + 1] > 170 && data[i + 1] < 220 && data[i + 2] < 100) count++;
      return count;
    }, shot.toString('base64'));
  };
  await visitor.getByRole('button', { name: 'Show premium' }).click();
  const shownPill = visitor.locator('.pill', { hasText: '4.64' });
  await shownPill.waitFor();
  assert.equal(await visitor.getByRole('radio', { name: 'Premium' }).getAttribute('aria-checked'), 'true');
  assert.equal(await visitor.getByText('but none for').count(), 0);
  await picture(visitor, '49-premium-shown');
  const pillBox = await shownPill.boundingBox();
  await visitor.getByRole('radio', { name: 'Regular' }).click();
  await shownPill.waitFor({ state: 'detached' });
  await visitor.waitForTimeout(1200);
  const yellow = await yellowAt({ x: pillBox.x + pillBox.width / 2, y: pillBox.y + pillBox.height + 6 });
  assert.ok(yellow > 20, `${yellow} yellow dots of the screen where the station is`);

  step('a network that blocks the prices from cameras and toll roads: the page says so, and stops once they come');
  stage.openPrices = cameraPrices({ 'Lakeside Gas': { regular: 2999 } }, Math.floor(Date.now() / 1000) - 240);
  let blocked = true;
  const walled = await android.newPage({ viewport: { width: 412, height: 860 }, reducedMotion: 'reduce', locale: 'en-US', serviceWorkers: 'block' });
  pages.push(walled);
  watch(walled, 'walled');
  await walled.route('**/open-prices.json', (route) => (blocked ? route.abort() : route.fallback()));
  await walled.goto(`${SITE}#at=${lakesideRow[1]},${lakesideRow[2]}`);
  const blockedNote = walled.getByText('Prices from traffic cameras and toll roads can’t load right now. This network may be blocking them.');
  await blockedNote.waitFor({ timeout: 30000 });
  await walled.locator('.row', { hasText: 'Lakeside Gas' }).waitFor();
  await mapIsIn(walled);
  await walled.getByRole('button', { name: 'Full map' }).click();
  await walled.waitForTimeout(1200);
  assert.ok(await blockedNote.isVisible(), 'on the full map too');
  await picture(walled, '50-blocked-full-map');
  await checkAccess(walled, 'blocked');
  await fits(walled, 'blocked');
  blocked = false;
  await walled.evaluate(() => dispatchEvent(new Event('online')));
  await walled.locator('.pill', { hasText: '2.99' }).waitFor({ timeout: 15000 });
  assert.equal(await blockedNote.count(), 0);

  step('a network that blocks everything but the site itself');
  const shut = await android.newPage({ viewport: { width: 412, height: 860 }, reducedMotion: 'reduce', locale: 'en-US', serviceWorkers: 'block' });
  pages.push(shut);
  watch(shut, 'shut');
  await shut.addInitScript(() => {
    const Real = WebSocket;
    window.WebSocket = class extends Real {
      constructor() {
        super('ws://127.0.0.1:7809');
      }
    };
  });
  await shut.route('**/open-prices.json', (route) => route.abort());
  await shut.goto(`${SITE}#at=${lakesideRow[1]},${lakesideRow[2]}`);
  await shut.getByText('Prices can’t load right now. This network may be blocking them. Stations and averages still work.').waitFor({ timeout: 40000 });
  assert.equal(await shut.getByText('Can’t reach the shared prices').count(), 0, 'one note is enough');
  assert.equal(await shut.getByText('Nobody has shared a price').count(), 0);
  await picture(shut, '51-all-blocked');

  step('a new station with a camera: someone who has been here before sees it the first time they open the page again');
  for (const relay of relays) relay.events.clear();
  const seenLately = Math.floor(Date.now() / 1000) - 240;
  const read = (tenths) => ({ source: 'roads', place: 'Main St', prices: { regular: { tenths, at: seenLately, until: seenLately + 86400, looks: 3 } } });
  stage.openPrices = cameraPrices({ 'Lakeside Gas': { regular: 2999 } }, seenLately);
  const regularContext = await android.newContext({ viewport: { width: 412, height: 860 }, reducedMotion: 'reduce', locale: 'en-US' });
  const regular = await regularContext.newPage();
  pages.push(regular);
  watch(regular, 'regular');
  const zoomOut = async (page) => {
    await page.locator('.row', { hasText: 'Lakeside Gas' }).waitFor();
    await mapIsIn(page);
    await page.locator('.maplibregl-canvas').focus();
    for (let i = 0; i < 5; i++) await page.keyboard.press('-');
  };
  const pricesOnMap = (page, count) => page.getByText(count === 1 ? '1 price on this map' : `${count} prices on this map`).waitFor({ timeout: 15000 });
  await regular.goto(`${SITE}#at=${lakesideRow[1]},${lakesideRow[2]}`);
  await regular.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await regular.reload();
  await zoomOut(regular);
  await pricesOnMap(regular, 1);
  // One in a square of the map that had no stations at all, and one in a square that's already on the phone.
  const riverFuel = ['n9001', 40.69, -89.59, 'River Fuel', '12 Main St', 'Peoria', 'IL', 1, ''];
  const bluffFuel = ['n9002', 39.95, -89.95, 'Bluff Fuel', '3 Bluff Rd', 'Springfield', 'IL', 1, ''];
  stage.moveIn([...rows, riverFuel, bluffFuel]);
  Object.assign(stage.openPrices.stations, { n9001: read(3059), n9002: read(3099) });
  await regular.close();
  const back = await regularContext.newPage();
  pages.push(back);
  watch(back, 'back');
  await back.clock.install();
  await back.goto(`${SITE}#at=${lakesideRow[1]},${lakesideRow[2]}`);
  assert.ok(await back.evaluate(() => navigator.serviceWorker.controller !== null), 'the phone uses its saved copies');
  await zoomOut(back);
  await pricesOnMap(back, 3);
  await back.getByRole('button', { name: 'Full map' }).click();
  await back.locator('.pill[aria-label^="River Fuel"]:visible').waitFor();
  await picture(back, '52-new-stations');
  await back.getByRole('button', { name: 'Show list' }).click();

  step('and on a page that was left open, with the next prices');
  const hilltop = ['n9003', 40.6, -89.7, 'Hilltop Gas', '480 Hill Rd', 'Peoria', 'IL', 1, ''];
  const upriver = ['n9004', 40.55, -89.95, 'Upriver Gas', '9 Dock St', 'Peoria', 'IL', 1, ''];
  stage.moveIn([...rows, riverFuel, bluffFuel, hilltop, upriver]);
  Object.assign(stage.openPrices.stations, { n9003: read(3139), n9004: read(3179) });
  await back.clock.fastForward(10 * 60 * 1000 + 5000);
  await pricesOnMap(back, 5);
  await picture(back, '53-left-open');

  step('a slow site and no signal: the stations on the phone show without waiting');
  stage.slowMs = 15000;
  const slow = await regularContext.newPage();
  pages.push(slow);
  watch(slow, 'slow');
  await slow.goto(`${SITE}#at=${lakesideRow[1]},${lakesideRow[2]}`);
  await slow.locator('.row', { hasText: 'Lakeside Gas' }).waitFor({ timeout: 8000 });
  stage.slowMs = 0;
  await regularContext.setOffline(true);
  await slow.reload();
  await slow.locator('.row', { hasText: 'Lakeside Gas' }).waitFor({ timeout: 20000 });
  assert.equal(await slow.getByText('didn’t load').count(), 0);
  await regularContext.setOffline(false);

  step('a phone that only shares a rough location: a soft circle and no dot, what to do about it, and then the exact spot');
  stage.openPrices = cameraPrices({ 'Corner Fuel': { regular: 2809 }, 'Lakeside Gas': { regular: 2999 } }, Math.floor(Date.now() / 1000) - 240);
  const roughly = { latitude: SPOT.latitude + 0.011, longitude: SPOT.longitude, accuracy: 1900 };
  const roughContext = await android.newContext({
    viewport: { width: 412, height: 860 },
    hasTouch: true,
    isMobile: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Mobile Safari/537.36',
    reducedMotion: 'reduce',
    geolocation: roughly,
    permissions: ['geolocation'],
    locale: 'en-US',
  });
  const rough = await roughContext.newPage();
  pages.push(rough);
  watch(rough, 'rough');
  await rough.goto(SITE);
  await rough.locator('.row', { hasText: 'Lakeside Gas' }).waitFor({ timeout: 30000 });
  const sorry = rough.getByText('Your location here is rough, and can be off by 1.2 mi.');
  assert.equal(await sorry.count(), 0, 'it listens a little longer first');
  await sorry.waitFor({ timeout: 20000 });
  await rough.getByText('tap App info, Permissions, Location, Use precise location').waitFor();
  assert.equal(await rough.locator('.me:visible').count(), 0);
  assert.equal(await rough.getByText('right here').count(), 0);
  await checkAccess(rough, 'a rough location');
  await rough.getByRole('button', { name: 'Full map' }).click();
  await rough.waitForTimeout(1500);
  await picture(rough, '54-rough-location');
  await rough.getByRole('button', { name: 'Got it' }).click();
  await sorry.waitFor({ state: 'detached' });
  // The phone gets better at it while the page listens. The map has been moved by then, so it stays where it is.
  await rough.getByRole('button', { name: 'Go to my location' }).click();
  await rough.waitForTimeout(1500);
  await rough.mouse.click(60, 560);
  const unmoved = await rough.locator('.pill:visible').first().boundingBox();
  await roughContext.setGeolocation({ ...SPOT, accuracy: 12 });
  await rough.locator('.me:visible').waitFor({ timeout: 9000 });
  await rough.waitForTimeout(1000);
  assert.deepEqual(await rough.locator('.pill:visible').first().boundingBox(), unmoved, 'the map stays where it was');
  await picture(rough, '55-exact-location');

  step('zoomed out from a corner of it, the whole country comes to the middle, and from there the map goes anywhere');
  await rough.goto(`${SITE}#at=47.61,-122.33`);
  await rough.reload();
  await rough.getByRole('button', { name: 'Full map' }).click();
  await mapIsIn(rough);
  await rough.locator('.maplibregl-canvas').focus();
  for (let i = 0; i < 12; i++) {
    await rough.keyboard.press('-');
    await rough.waitForTimeout(150);
  }
  const town = rough.locator('.pill:visible').first();
  await town.waitFor({ timeout: 15000 });
  await rough.waitForTimeout(1500);
  const middleOf = async () => {
    const at = await town.boundingBox();
    return Math.round(at.x + at.width / 2);
  };
  const where = await middleOf();
  assert.ok(Math.abs(where - 230) < 30, `Illinois is at ${where} of 412`);
  await picture(rough, '56-whole-country');
  await rough.mouse.move(200, 500);
  await rough.mouse.down();
  for (const x of [180, 150, 120, 100]) await rough.mouse.move(x, 500);
  await rough.mouse.up();
  await rough.waitForTimeout(1500);
  assert.ok((await middleOf()) < where - 60, 'a drag moves it, and it stays there');

  step('a map that breaks takes nothing else with it');
  const mapless = await android.newPage({ viewport: { width: 412, height: 860 }, geolocation: SPOT, permissions: ['geolocation'], reducedMotion: 'reduce', locale: 'en-US', serviceWorkers: 'block' });
  pages.push(mapless);
  await mapless.route('**/MapView-*.js', (route) => route.abort());
  await mapless.goto(SITE);
  await mapless.locator('.row', { hasText: 'Lakeside Gas' }).waitFor({ timeout: 30000 });
  await mapless.locator('.panel-alone').waitFor();
  assert.equal(await mapless.getByText('Something went wrong').count(), 0);

  console.log(`shared from: ${label}`);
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
