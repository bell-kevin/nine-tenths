// Looks at the islands with the real station data, stand-in relays only.
import assert from 'node:assert/strict';
import { cpSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { SITE, openStage, spotProblems } from './tests/browser/stage.mjs';
import { geohash } from './src/engine/geo.ts';
import { makeReport, newKey } from './src/engine/post.ts';
const stage = await openStage();
const { problems, watch, checkAccess, fits } = spotProblems();
for (const part of ['stations', 'places']) { rmSync(`dist-test/data/${part}`, { recursive: true }); cpSync(`public/data/${part}`, `dist-test/data/${part}`, { recursive: true }); }
for (const f of ['stations.json', 'averages.json']) cpSync(`public/data/${f}`, `dist-test/data/${f}`);
writeFileSync('dist-test/data/open-stations.json', '{}');
const all = readdirSync('public/data/stations').flatMap((f) => JSON.parse(readFileSync(`public/data/stations/${f}`, 'utf8')));
const grow = (css, scale) => `${css.replace(/font-size:\s*([^;}]+)/g, (x, size) => (/^(inherit|100%|[\d.]+em)$/.test(size.trim()) ? x : `font-size:calc(${scale}*(${size}))`))}\nbody{font-size:calc(${scale}*1rem)}`;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const now = Math.floor(Date.now() / 1000);
const put = (row, prices, key = newKey().secret) => { const e = makeReport(key, row[0], geohash({ lat: row[1], lng: row[2] }), prices, now - 600); for (const r of stage.relays) r.events.set(row[0], e); };
const open = async (scale, dark = false) => {
  const context = await browser.newContext({ viewport: { width: 427, height: 860 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce', locale: 'en-US', serviceWorkers: 'block' });
  if (scale !== 1) await context.route('**/*.css', async (route) => { const got = await route.fetch(); await route.fulfill({ response: got, body: grow(await got.text(), scale) }); });
  const page = await context.newPage(); page.setDefaultTimeout(8000); watch(page, `x${scale}`); return page;
};
const find = async (page, text, label) => {
  const box = page.getByRole('combobox'); await box.fill(text);
  await page.getByRole('option', { name: label, exact: true }).first().click(); await page.waitForTimeout(1500);
};
const listed = (page) => page.getByRole('button', { name: /^Add a price at/ }).count();
try {
  const page = await open(1);
  await page.goto(SITE);
  for (const [text, label] of [['guam', 'Guam'], ['Tamuning', 'Tamuning, GU'], ['saipan', 'Saipan, CNMI'], ['rota', 'Rota, CNMI'], ['pago pago', 'Pago Pago, AS'], ['96799', '96799'], ['st croix', 'St. Croix, USVI'], ['charlotte amalie', 'Charlotte Amalie, USVI'], ['us virgin islands', 'US Virgin Islands'], ['road town bvi', 'Road Town, BVI'], ['virgin gorda', 'Virgin Gorda, BVI'], ['providenciales', 'Providenciales, Turks and Caicos'], ['grand turk', 'Grand Turk, Turks and Caicos'], ['koror', 'Koror, Palau'], ['majuro', 'Majuro, Marshall Islands'], ['ebeye', 'Ebeye, Marshall Islands'], ['kolonia', 'Kolonia, Micronesia'], ['chuuk', 'Chuuk, Micronesia'], ['yap', 'Yap, Micronesia'], ['kosrae', 'Kosrae, Micronesia'], ['96950', '96950']]) {
    try { await find(page, text, label); console.log(`${label}: ${await listed(page)} listed; average shown: ${await page.getByText(/average/i).count()}`); } catch (e) { problems.push(`search ${text}: ${String(e.message).split('\n')[0]}`); }
  }
  await find(page, 'st croix', 'St. Croix, USVI'); await page.waitForTimeout(3000); await stage.picture(page, '9-st-croix');
  await page.getByRole('combobox').fill('st'); await page.waitForTimeout(500); await page.getByRole('combobox').fill('saint'); await page.waitForTimeout(800); await stage.picture(page, '10-search-saint');
  await find(page, 'guam', 'Guam'); await page.waitForTimeout(3500); await stage.picture(page, '1-guam');
  // A station's page with no price yet.
  await page.locator('.list button:not(.add)').first().click(); await page.waitForTimeout(1200);
  await stage.picture(page, '8-no-price-guam'); console.log('no price page:', (await page.locator('dialog[open], [role=dialog]').first().innerText().catch(() => 'no dialog')).replace(/\n+/g, ' | ').slice(0, 400)); await checkAccess(page, 'no price guam');
  await page.keyboard.press('Escape'); await page.waitForTimeout(600);
  // Whole cents in Turks and Caicos, by typing.
  await find(page, 'providenciales', 'Providenciales, Turks and Caicos');
  await page.getByRole('button', { name: /^Add a price at/ }).first().click();
  for (const d of '770') await page.locator('.key', { hasText: d }).click();
  await stage.picture(page, '2-typing-tc');
  assert.equal(await page.locator('.entry .sign-nine').count(), 0);
  await page.getByRole('button', { name: 'Share price' }).click();
  await page.getByText('Shared. Thank you!').waitFor({ timeout: 30000 });
  const sent = [...stage.relays[0].events.values()].at(-1).content; console.log('sent', sent); assert.equal(sent, '{"regular":7.7}');
  await stage.picture(page, '3-station-tc'); await checkAccess(page, 'station tc');
  await page.getByRole('button', { name: /close/i }).first().click().catch(() => page.keyboard.press('Escape'));
  await page.waitForTimeout(3000); await stage.picture(page, '4-list-tc');
  // Nine tenths on Guam, large text, dark.
  const big = await open(1.5, true); await big.goto(SITE); await find(big, 'guam', 'Guam');
  await big.getByRole('button', { name: /^Add a price at/ }).first().click();
  for (const d of '519') await big.locator('.key', { hasText: d }).click();
  assert.ok((await big.locator('.entry .sign-nine').count()) > 0); await fits(big, 'typing big');
  await stage.picture(big, '5-typing-guam-big');
  await big.getByRole('button', { name: 'Share price' }).click(); await big.getByText('Shared. Thank you!').waitFor({ timeout: 30000 });
  assert.equal([...stage.relays[0].events.values()].at(-1).content, '{"regular":5.199}');
  // Across the 180th meridian.
  const at = (state, town) => all.find((r) => r[6] === state && (!town || (r[5] ?? '').includes(town)));
  put(at('GU'), { regular: 5199 }); put(at('HI', 'Honolulu'), { regular: 4459 }); put(at('AS'), { regular: 4800 }); put(at('MP'), { regular: 5059 });
  const far = await open(1); await far.goto(`${SITE}#at=13.48,144.8`); await far.waitForTimeout(3500);
  await far.getByRole('button', { name: /full map/i }).first().click().catch(() => {});
  await far.waitForTimeout(800);
  const far0 = await far.locator('.pill').count(); console.log('pills on Guam', far0);
  const canvas = far.locator('canvas').first(); await canvas.focus().catch(() => {});
  for (let i = 0; i < 10; i++) { await far.keyboard.press('Minus'); await far.waitForTimeout(500); }
  await far.waitForTimeout(2500);
  for (let i = 0; i < 1; i++) { await far.keyboard.press('ArrowRight'); await far.waitForTimeout(500); }
  await far.waitForTimeout(3000); await stage.picture(far, '6-pacific');
  console.log('pills', await far.locator('.pill').evaluateAll((p) => p.map((x) => `${x.getAttribute('aria-label')} ${x.style.visibility}`)));
  // The states are as they were.
  const us = await open(1); await us.goto(SITE); await find(us, 'denver co', 'Denver, CO'); await us.waitForTimeout(3000);
  console.log('Denver', await listed(us), 'average', await us.getByText(/average/i).count()); await stage.picture(us, '7-denver');
} catch (e) { problems.push(String(e.stack)); }
console.log(problems.length ? `PROBLEMS\n${problems.join('\n')}` : 'All good');
await browser.close(); await stage.close(); process.exit(problems.length ? 1 : 0);
