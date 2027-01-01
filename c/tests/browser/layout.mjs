/**
 * Looks at every screen the way different phones draw it. Android lets people
 * make the text bigger without making anything else bigger, which breaks any
 * box that was measured for smaller text, so that's what this copies: every
 * font size grows and nothing else does.
 *
 *   npm run test:layout           needs: npx playwright install chromium
 *   npm run test:layout 883       only the phones that are 883 wide
 */
import { chromium } from 'playwright';
import { geohash } from '../../src/engine/geo.ts';
import { freeAt, makeChange, makeReport, newKey, nitroAt } from '../../src/engine/post.ts';
import { SITE, openStage, spotProblems } from './stage.mjs';
import { SPOT, baseRow, busyRows, cameraPrices, clubRow, drawSign, fakeCamera, farRows, maverikRow, outside } from './town.mjs';

const everyRow = [...busyRows, maverikRow, clubRow, baseRow, ...farRows];
const stage = await openStage(everyRow);
const { problems, watch, checkAccess, fits } = spotProblems();

// Prices of every kind and age, so there's a list with something to line up.
const now = Math.floor(Date.now() / 1000);
const { secret } = newKey();
const MINUTES = [4, 25, 70, 190, 340, 610, 1300, 1500, 2300, 2900, 5000, 7300];
[...busyRows.slice(0, 26), ...farRows.slice(0, 4)].forEach(([id, lat, lng], i) => {
  const regular = 2809 + ((i * 7) % 26) * 10;
  const event = makeReport(secret, id, geohash({ lat, lng }), { regular, ...(i % 2 ? { diesel: regular + 730 } : { midgrade: regular + 200, premium: regular + 400 }) }, now - MINUTES[i % 12] * 60, undefined, i % 3 ? {} : { regular: regular - 100, diesel: regular + 630 });
  for (const relay of stage.relays) relay.events.set(id, event);
});
// A Maverik with both of its prices, the one with Nitro seen later.
const [maverik, maverikLat, maverikLng] = maverikRow;
for (const [slot, regular, ago] of [[maverik, 2859, 9000], [nitroAt(maverik), 2709, 2000]]) {
  const event = makeReport(secret, slot, geohash({ lat: maverikLat, lng: maverikLng }), { regular, diesel: regular + 1240 }, now - ago);
  for (const relay of stage.relays) relay.events.set(slot, event);
}
// A club and a station on a base, each with a price.
for (const [i, [id, lat, lng]] of [clubRow, baseRow].entries()) {
  const event = makeReport(secret, id, geohash({ lat, lng }), { regular: 2779 + i * 20 }, now - 1500 * (i + 1));
  for (const relay of stage.relays) relay.events.set(id, event);
}
// One with gas without ethanol, which puts a button for it above the list.
{
  const [id, lat, lng] = busyRows[2];
  const event = makeReport(secret, freeAt(id), geohash({ lat, lng }), { ethanolfree: 3659 }, now - 900);
  for (const relay of stage.relays) relay.events.set(freeAt(id), event);
}
// Two stations that one other person added, so there's something to ask.
for (const [i, name] of ['Farmers Co-op', 'Nobody Knows This One'].entries()) {
  const spot = { lat: SPOT.latitude + 0.011 * (i + 1), lng: SPOT.longitude };
  const id = `n8000000000000${i + 1}`;
  const note = makeChange(newKey().secret, id, geohash(spot), { name, spot }, now - 5000);
  for (const relay of stage.relays) relay.events.set(id, note);
}
stage.openPrices = cameraPrices({}, now);
for (const [i, row] of busyRows.slice(26, 29).entries()) stage.openPrices.stations[row[0]] = { source: 'roads', place: 'Main St', prices: { regular: { tenths: 2839 + i * 10, at: now - 1200, until: now + 80000, looks: 3 } } };

stage.openPrices.sources.pike = { kind: 'published', name: 'Garden State Pike Authority', link: 'https://example.gov/prices' };
for (const row of farRows.slice(4)) stage.openPrices.stations[row[0]] = { source: 'pike', place: 'Pike', prices: { regular: { tenths: 3479, at: now - 7000, until: now + 80000 } } };

/** Finds words that stick out of the screen or their box, and words or prices lying on top of each other. */
const untidy = () => {
  const found = [];
  const BOXES = 'button, .sign, .pill, .tabs, .fuel, .card, .entry, .search-box, .toast, .choice, .bar';
  const shown = (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !el.closest('.hidden');
  const name = (text) => JSON.stringify(text.trim().slice(0, 30));
  const top = [...document.querySelectorAll('dialog[open]')].pop() ?? document.body;
  const words = [];
  const walk = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const node = walk.currentNode;
    const el = node.parentElement;
    if (!node.data.trim() || !shown(el) || el.closest('.maplibregl-ctrl, style, script')) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const lines = [...range.getClientRects()].filter((r) => r.width > 1);
    if (lines.length === 0) continue;
    const cut = getComputedStyle(el).textOverflow === 'ellipsis';
    const holder = el.closest('.results') ? null : el.closest(BOXES);
    const box = holder?.getBoundingClientRect();
    // Words a button hides on purpose, whole, are fine. The map's prices may leave the screen like the map itself.
    if (holder?.matches('.bar-snap') && lines.every((r) => r.top >= box.bottom - 1)) continue;
    const onMap = el.closest('.map') !== null;
    for (const r of lines) {
      const right = cut ? Math.min(r.right, el.getBoundingClientRect().right) : r.right;
      if (!onMap && (r.left < -1 || right > innerWidth + 1)) found.push(`${name(node.data)} runs off the screen`);
      // Letters are drawn smaller than their line, so a few pixels up or down are fine.
      if (box && box.width > 0 && getComputedStyle(holder).display !== 'contents' && (r.left < box.left - 1 || right > box.right + 1 || r.top < box.top - 5 || r.bottom > box.bottom + 5)) found.push(`${name(node.data)} sticks out of its box`);
      words.push({ text: node.data, el, layer: el.closest('.bar, .map, .toast') ?? top, left: r.left, right, top: r.top + 3, bottom: r.bottom - 3 });
    }
  }
  const boxes = [...top.querySelectorAll('.pill, .sign, .add, .round')].filter(shown).map((el) => {
    const r = el.getBoundingClientRect();
    return { text: el.getAttribute('aria-label') ?? el.textContent, el, layer: el.closest('.bar, .map, .toast') ?? top, left: r.left + 1, right: r.right - 1, top: r.top + 1, bottom: r.bottom - 1 };
  });
  const all = [...words, ...boxes];
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const [a, b] = [all[i], all[j]];
      if (a.layer !== b.layer || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) found.push(`${name(a.text)} lies on ${name(b.text)}`);
    }
  }
  // Prices on the map are whole, count and all: no edge cuts them and no button or card covers them.
  const map = document.querySelector('.app > .map')?.getBoundingClientRect();
  if (map && top === document.body) {
    const floats = [...document.querySelectorAll('.bar .search-box, .bar .round, .bar-snap, .app-map > .panel')].map((el) => [el.className, el.getBoundingClientRect()]);
    for (const el of [...top.querySelectorAll('.pill')].filter(shown)) {
      const r = el.getBoundingClientRect();
      const count = getComputedStyle(el, '::before');
      const size = (...names) => names.reduce((sum, n) => sum + Number.parseFloat(count[n]), 0);
      const high = el.dataset.more ? size('height') + (count.boxSizing === 'border-box' ? 0 : size('paddingTop', 'paddingBottom')) : 0;
      const countTop = el.dataset.more ? r.bottom - 2 - Number.parseFloat(count.bottom) - high : r.top;
      const digits = document.createRange();
      digits.selectNodeContents(el);
      const label = name(el.getAttribute('aria-label'));
      // A line of text is a little taller than its digits.
      if (el.dataset.more && countTop + high > digits.getBoundingClientRect().top + Number.parseFloat(getComputedStyle(el).fontSize) * 0.2) found.push(`the count on ${label} covers its digits`);
      if (r.left < map.left - 1 || r.right + (el.dataset.more ? 3 : 0) > map.right + 2 || countTop < map.top - 1) found.push(`${label} is cut off at the edge of the map`);
      for (const [what, f] of floats) if (r.left < f.right && r.right > f.left && countTop < f.bottom && r.bottom > f.top) found.push(`${label} lies under ${what}`);
    }
    const dot = [...document.querySelectorAll('.app > .map .me')].find(shown)?.getBoundingClientRect();
    if (dot && dot.top > map.top && !floats.some(([, f]) => dot.left < f.right && dot.right > f.left && dot.top < f.bottom && dot.bottom > f.top)) {
      const above = [...document.querySelectorAll('.app > .map .maplibregl-marker')].filter((el) => !el.matches('.me') && shown(el) && Number(getComputedStyle(el).zIndex) >= 110);
      if (above.length > 0) found.push('a price lies on the dot where the person is');
    }
  }
  return [...new Set(found)];
};

/** Every font size bigger, and nothing else, which is what Android does. */
const grow = (css, scale) =>
  `${css.replace(/font-size:\s*([^;}]+)/g, (all, size) => (/^(inherit|100%|[\d.]+em)$/.test(size.trim()) ? all : `font-size:calc(${scale}*(${size}))`))}\nbody{font-size:calc(${scale}*1rem)}`;

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const signs = await Promise.all([['Corner Fuel', [['Regular', '2.76'], ['Plus', '3.06'], ['Premium', '3.46'], ['Diesel', '3.38']]], ['QuickWay', [['Regular', '2.71', '2.61'], ['Diesel', '3.32', '3.22']]], ...[['CREDIT', '2.86', '4.10'], ['NITRO', '2.71', '3.95'], ['', '2.71', '3.95']].map(([word, regular, diesel]) => ['MAVERIK', [['Unleaded', regular], ['Diesel', diesel]], word])].map((sign) => drawSign(browser, ...sign)));

async function look({ width, height, scale, scheme, all }) {
  const who = `${width}-${scale}-${scheme}`;
  const sideways = width > height;
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: all ? 2.25 : 1.5, hasTouch: true, isMobile: true, reducedMotion: 'reduce', colorScheme: scheme, geolocation: SPOT, permissions: ['geolocation'], locale: 'en-US', serviceWorkers: 'block' });
  await context.addInitScript(fakeCamera);
  const page = await context.newPage();
  watch(page, who);
  await page.route('**/*.css', async (route) => {
    const got = await route.fetch();
    await route.fulfill({ response: got, body: grow(await got.text(), scale) });
  });
  const see = async (what) => {
    await page.waitForTimeout(350);
    await stage.picture(page, `${who}-${what}`);
    for (const p of await page.evaluate(untidy)) problems.push(`${who} ${what}: ${p}`);
    await fits(page, `${who} ${what}`);
    if (all) await checkAccess(page, `${who} ${what}`);
  };
  try {
    await page.goto(SITE);
    await page.locator('.list .sign').nth(20).waitFor({ timeout: 30000 });
    await page.waitForTimeout(3500);
    await see('1-list');
    const first = await page.locator('.list .row').first().boundingBox();
    console.log(`${who}: the first station starts ${Math.round(first.y)} of ${height} down`);
    // The button for gas without ethanol takes a line of its own when letters are big. Sideways, with letters twice as big, only what's above the first one fits.
    if (first.y > height * (sideways ? (scale > 1.6 ? 1.08 : 0.85) : scale > 1.6 || height < 760 ? 0.7 : 0.56)) problems.push(`${who}: the first station starts ${Math.round((first.y / height) * 100)}% down the screen`);
    await page.evaluate(() => scrollTo(0, 420));
    await see('2-scrolled');
    await page.evaluate(() => scrollTo(0, 0));
    // Pulled down, pulled up, and then with the button.
    const pull = async (by) => {
      const edge = await page.locator('.handle').boundingBox();
      const [x, y] = [edge.x + edge.width / 2, edge.y + edge.height / 2];
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let i = 1; i <= 6; i++) await page.mouse.move(x, y + (by * i) / 6);
      await page.mouse.up();
    };
    await pull(120);
    await page.getByRole('button', { name: 'Show list' }).waitFor({ timeout: 5000 });
    await page.waitForTimeout(400);
    await pull(-120);
    await page.getByRole('button', { name: 'Full map' }).click({ timeout: 5000 });
    await page.waitForTimeout(1500);
    await see('3-full-map');
    // Zoomed out, where the prices used to pile up.
    await page.locator('.maplibregl-canvas').focus();
    await page.keyboard.press('-');
    await page.keyboard.press('-');
    await page.waitForTimeout(2500);
    await see('4-zoomed-out');
    // The whole country, where every price there is has to be on the map or counted on another one.
    for (let i = 0; i < 10; i++) await page.keyboard.press('-');
    await page.locator('.pill[aria-label^="Harbor Gas"]:visible').waitFor({ timeout: 15000 });
    await page.waitForTimeout(2000);
    await see('4-whole-country');
    if (sideways) {
      // Between the card on the left and the buttons on the right there's nothing but map.
      const [card, button] = [await page.locator('.app-map > .panel').boundingBox(), await page.locator('.bar-snap').boundingBox()];
      const open = (button.x - card.x - card.width) / width;
      console.log(`${who}: ${Math.round(open * 100)}% of the width is map from top to bottom`);
      if (open < 0.38) problems.push(`${who}: only ${Math.round(open * 100)}% of the width is open map`);
    }
    const counted = await page.locator('.pill:visible').evaluateAll((all) => all.reduce((sum, p) => sum + 1 + Number(p.dataset.more ?? 0), 0));
    const known = 26 + 3 + 3 + farRows.length;
    if (counted !== known) problems.push(`${who}: ${counted} of ${known} prices are on the map of the whole country`);
    // One step closer the coast has its own price, and its stations count there and nowhere else. With huge letters it takes two.
    const steps = scale > 1.6 && !sideways ? 2 : 1;
    for (let i = 0; i < steps; i++) {
      await page.keyboard.press('+');
      await page.waitForTimeout(1500);
    }
    // That close the coast is at the very edge, or past it. On a small phone it is after one step.
    for (let i = 0; i < (steps > 1 ? 2 : width < (sideways ? 700 : 400) ? 1 : 0); i++) await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(2000);
    const coast = await page.locator('.pill[aria-label^="Pike Fuel"]:visible').evaluateAll((all) => all.map((p) => p.dataset.more ?? ''));
    if (coast.join() !== '+6') problems.push(`${who}: the seven stations on the coast show as ${JSON.stringify(coast)}`);
    await see('4-the-coast');
    // Zoomed out from closer in to about the whole country, both coasts are there.
    if (width >= 400 && !sideways && steps === 1) {
      await page.keyboard.press('+');
      await page.waitForTimeout(1500);
      await page.keyboard.press('-');
      await page.waitForTimeout(2000);
      for (const name of ['Harbor Gas', 'Pike Fuel']) if ((await page.locator(`.pill[aria-label^="${name}"]:visible`).count()) === 0) problems.push(`${who}: zoomed out to both coasts, ${name} has no price on the map`);
      await see('4-both-coasts');
    }
    for (let i = 0; i < steps + 1; i++) await page.keyboard.press('-');
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: 'Show list' }).click();
    await page.getByText(`${known} prices on this map`).waitFor();
    await see('4-whole-country-list');
    const unplaced = await page.locator('.row:not(.row-group) .row-line').evaluateAll((all) => all.map((line) => line.textContent).filter((text) => !/, [A-Z]{2}$/.test(text)));
    if (unplaced.length > 0) problems.push(`${who}: the list of the whole country doesn't say where ${JSON.stringify(unplaced[0])} is`);
    const pike = page.getByRole('button', { name: /Pike Fuel, 7 stops/ });
    while (!(await pike.isVisible())) await page.getByRole('button', { name: 'Show more stations' }).click();
    await pike.click();
    await page.getByText('One price at all of them').scrollIntoViewIfNeeded();
    if ((await page.locator('.row-name', { hasText: /^Pike Fuel$/ }).count()) !== 7) problems.push(`${who}: the seven stops didn't open`);
    await see('4-one-owner');
    await page.evaluate(() => scrollTo(0, 0));
    await page.getByRole('button', { name: 'Full map' }).click();
    // A tap on a pile goes closer; a tap on one price opens its station.
    const pile = page.locator('.pill[data-more]:visible').first();
    // Which prices show changes while the map still glides.
    await page.waitForTimeout(1500);
    const before = await page.locator('.pill[data-more]').count();
    await pile.click();
    await page.waitForTimeout(2500);
    if ((await page.locator('dialog').count()) > 0 || before === 0) problems.push(`${who}: a pile of prices opened a station`);
    await see('4-closer');
    await page.getByRole('button', { name: 'Go to my location' }).click();
    await page.waitForTimeout(3000);
    await page.locator('.pill:not([data-more]):visible').first().click();
    await page.locator('dialog').waitFor();
    await see('5-station');
    await page.goBack();
    await page.getByRole('button', { name: 'Show list' }).click();
    await page.locator('.list .sign').first().waitFor();
    if (!all) return;
    await page.locator('.row-main').nth(1).click();
    await page.locator('.fuel').first().click();
    for (const key of '289') await page.locator('.key', { hasText: key }).click();
    await see('6-typing');
    await page.getByRole('button', { name: 'Cash prices too' }).click();
    for (const key of '279') await page.locator('.key', { hasText: key }).click();
    await see('6-typing-cash');
    await page.getByRole('button', { name: 'Close' }).click();
    // Gas without ethanol, as the fuel that's picked, on the station's page and typed.
    await page.evaluate(() => scrollTo(0, 0));
    await page.getByRole('radio', { name: 'Ethanol-free' }).click();
    await page.locator('.row', { hasText: busyRows[2][4] }).locator('.sign[aria-label="$3.65"]').waitFor();
    await page.locator('.row', { hasText: 'Sells ethanol-free gas' }).waitFor();
    await see('6-ethanol-free-list');
    await page.locator('.row-main').first().click();
    await see('6-ethanol-free');
    await page.locator('.fuel', { hasText: 'Ethanol-free' }).click();
    for (const key of '364') await page.locator('.key', { hasText: key }).click();
    await see('6-ethanol-free-typing');
    await page.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('radio', { name: 'Regular' }).click();
    // Two where not everybody can fill up: it says so in the list and on their pages.
    for (const [what, text, note] of [['club', 'Costco', 'You need a Costco membership'], ['base', 'Express', 'unless you can access the base']]) {
      const row = page.locator('.row', { hasText: text }).filter({ has: page.locator('.row-need') });
      await row.scrollIntoViewIfNeeded();
      if (what === 'club') await see('6-notes-in-the-list');
      await row.locator('.row-main').click();
      await page.locator('.need', { hasText: note }).waitFor();
      await see(`6-${what}`);
      await page.getByRole('button', { name: 'Close' }).click();
    }
    // A Maverik: the page with both prices, typing them, a picture of each, and one that doesn't say which it is.
    const atMaverik = page.locator('.row-main', { hasText: 'Maverik' });
    await atMaverik.scrollIntoViewIfNeeded();
    await see('6-maverik-in-the-list');
    await atMaverik.click();
    await see('6-maverik');
    await page.locator('.fuel').first().click();
    for (const key of '286') await page.locator('.key', { hasText: key }).click();
    await page.getByRole('button', { name: 'Nitro prices too' }).click();
    for (const key of '271') await page.locator('.key', { hasText: key }).click();
    await see('6-maverik-typing');
    await page.getByRole('button', { name: 'Close' }).click();
    for (const [what, pictures] of [['both', [signs[2], signs[3]]], ['which', [signs[4]]]]) {
      await atMaverik.click();
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Upload the sign' }).click()]);
      await chooser.setFiles(pictures);
      await page.getByRole('button', { name: 'In the last hour' }).click({ timeout: 90000 });
      await see(`6-maverik-${what}`);
      if (what === 'both' && (await page.locator('.turns .picture').count()) !== 2) problems.push(`${who}: two pictures of a Maverik's sign didn't come out as its two prices`);
      await page.getByRole('button', { name: 'Remove', exact: true }).click();
      await page.locator('dialog').waitFor({ state: 'detached' });
    }
    await page.evaluate(() => scrollTo(0, 0));
    const holdUp = (sign) => page.evaluate((jpeg) => window.holdUp(jpeg), sign.buffer.toString('base64'));
    await context.setGeolocation(outside('Corner Fuel', busyRows));
    await holdUp(signs[0]);
    await page.getByRole('button', { name: 'Snap a sign' }).click();
    await see('7-before-the-camera');
    await page.getByRole('button', { name: 'Open the camera' }).click();
    await page.locator('.shutter:enabled').waitFor();
    await page.waitForTimeout(500);
    await page.locator('.shutter').click();
    await page.getByRole('button', { name: 'Check it' }).waitFor({ timeout: 60000 });
    await see('8-camera');
    await context.setGeolocation(outside('QuickWay', busyRows));
    await holdUp(signs[1]);
    await page.waitForTimeout(3000);
    await page.locator('.shutter:enabled').click();
    await page.getByRole('button', { name: 'Check 2', exact: true }).click({ timeout: 60000 });
    await page.getByRole('button', { name: /^Share/ }).waitFor({ timeout: 60000 });
    await see('9-two-signs');
    await page.locator('.card-open').first().click();
    await see('10-one-sign');
    await page.goBack();
    await page.locator('.card-open').nth(1).click();
    await page.getByRole('button', { name: 'Looks right' }).waitFor({ timeout: 60000 });
    await see('10-one-sign-with-cash');
    await page.goBack();
    await page.getByRole('button', { name: 'Close' }).click();
    await see('11-signs-waiting');
    await page.getByRole('button', { name: 'About Nine Tenths' }).click();
    await see('12-about');
    await page.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('combobox').fill('springfield');
    await page.getByRole('option').first().waitFor();
    await see('13-search');
    await page.getByRole('combobox').fill('');
    await page.getByRole('heading', { name: 'Are these stations there?' }).scrollIntoViewIfNeeded();
    await see('14-are-they-there');
    await page.locator('.list-end').getByRole('button', { name: 'Add it' }).click();
    await page.locator('.pin-map .maplibregl-canvas').waitFor();
    await page.waitForTimeout(3000);
    await see('15-missing-station');
    await page.getByLabel('What does its sign say?').fill('Old Road Filling Station');
    await page.locator('.post .big').scrollIntoViewIfNeeded();
    await see('16-missing-station-named');
    await page.getByRole('button', { name: 'Close' }).click();
    await page.evaluate(() => scrollTo(0, 0));
    await page.locator('.row-main').nth(1).click();
    await page.getByRole('button', { name: 'Wrong name?' }).click();
    await see('17-wrong-name');
    await page.locator('.name .when-choice').first().click();
    await page.getByRole('button', { name: /^Save \w/ }).click();
    await page.getByText('You gave it its new name.').scrollIntoViewIfNeeded();
    await see('18-renamed');
    await page.getByRole('button', { name: 'Close' }).click();
    // A link to a place says nothing about where the person is.
    await page.goto(`${SITE}#at=${SPOT.latitude},${SPOT.longitude}`);
    await page.reload();
    await page.getByText('Miles are from the middle of the map').waitFor({ timeout: 30000 });
    await page.waitForTimeout(1500);
    await see('19-from-the-map');
    await page.locator('.row-main').first().click();
    await see('20-station-from-the-map');
    await page.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: 'Measure from me' }).click();
    await page.getByText('Miles are from the middle of the map').waitFor({ state: 'detached' });
    await page.locator('.row-main').first().click();
    await see('21-station-from-me');
    await page.getByRole('button', { name: 'Close' }).click();
    // A town whose only price is for another fuel.
    const [, lat, lng] = farRows[2];
    await page.goto(`${SITE}#at=${lat},${lng}`);
    await page.reload();
    await page.getByRole('radio', { name: 'Diesel' }).click();
    await page.getByRole('button', { name: 'Show regular' }).waitFor({ timeout: 30000 });
    await page.waitForTimeout(1500);
    await see('22-only-another-fuel');
    await page.getByRole('button', { name: 'Full map' }).click();
    await page.waitForTimeout(1000);
    await see('23-only-another-fuel-full-map');
    // On a network that blocks the prices from cameras and toll roads.
    await page.route('**/open-prices.json', (route) => route.abort());
    await page.reload();
    await page.getByText('This network may be blocking them.').waitFor({ timeout: 30000 });
    await page.waitForTimeout(1000);
    await see('24-blocked');
    await page.getByRole('button', { name: 'Full map' }).click();
    await page.waitForTimeout(1000);
    await see('25-blocked-full-map');
  } catch (error) {
    console.log(`${who}: ${error.stack}`);
    problems.push(`${who}: ${error.message.split('\n')[0]}`);
    await stage.picture(page, `${who}-failed`).catch(() => {});
  } finally {
    await context.close();
  }
}

const PHONES = [
  { width: 427, height: 860, scale: 1.5, scheme: 'dark', all: true },
  { width: 412, height: 860, scale: 1, scheme: 'light', all: true },
  { width: 427, height: 860, scale: 1.3, scheme: 'light' },
  { width: 427, height: 860, scale: 2, scheme: 'dark', all: true },
  // A browser with its tabs and its buttons at the bottom leaves less of the height.
  { width: 426, height: 708, scale: 1, scheme: 'dark' },
  { width: 426, height: 753, scale: 1, scheme: 'light' },
  { width: 340, height: 660, scale: 1, scheme: 'dark' },
  { width: 340, height: 660, scale: 1.5, scheme: 'light', all: true },
  // Held sideways, with what the browser leaves of the height.
  { width: 883, height: 314, scale: 1.5, scheme: 'dark', all: true },
  { width: 883, height: 322, scale: 1, scheme: 'dark' },
  { width: 952, height: 378, scale: 1, scheme: 'light', all: true },
  { width: 883, height: 314, scale: 2, scheme: 'light' },
  { width: 640, height: 290, scale: 1, scheme: 'light' },
  { width: 667, height: 331, scale: 1.3, scheme: 'dark' },
].filter((phone) => process.argv.length < 3 || process.argv.slice(2).includes(String(phone.width)));
try {
  await Promise.all([0, 1].map(async (lane) => {
    for (const [i, phone] of PHONES.entries()) if (i % 2 === lane) await look(phone);
  }));
} finally {
  await browser.close();
  await stage.close();
}
if (problems.length > 0) {
  console.error(`\nProblems:\n${[...new Set(problems)].join('\n')}`);
  process.exit(1);
}
console.log('All good.');
process.exit(0);
