// The live page where not everybody can fill up. It only looks.
import { chromium } from 'playwright';
const SITE = 'https://bell-kevin.github.io/nine-tenths/';
const OUT = 'out';

const grow = (css, scale) =>
  `${css.replace(/font-size:\s*([^;}]+)/g, (all, size) => (/^(inherit|100%|[\d.]+em)$/.test(size.trim()) ? all : `font-size:calc(${scale}*(${size}))`))}\nbody{font-size:calc(${scale}*1rem)}`;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
async function look(name, { width, height, scale = 1, scheme = 'light', at, stations }) {
  const context = await browser.newContext({
    viewport: { width, height }, screen: { width, height }, deviceScaleFactor: 2.25, isMobile: true, hasTouch: true, locale: 'en-US', colorScheme: scheme, reducedMotion: 'reduce', serviceWorkers: 'block',
    userAgent: 'Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Mobile Safari/537.36',
  });
  context.setDefaultTimeout(40000);
  await context.addInitScript(() => {
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) { if (!String(data).startsWith('["EVENT"')) send.call(this, data); };
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log(`${name}: ERROR ${e.message}`));
  if (scale !== 1) await page.route('**/*.css', async (route) => { const got = await route.fetch(); await route.fulfill({ response: got, body: grow(await got.text(), scale) }); });
  const see = (what) => page.screenshot({ path: `${OUT}/${name}-${what}.jpg`, type: 'jpeg', quality: 75 });
  try {
    await page.goto(`${SITE}#at=${at}`);
    await page.locator('.row').first().waitFor(); await page.waitForTimeout(5000);
    console.log(`${name} rows: ${JSON.stringify((await page.locator('.row').evaluateAll((rows) => rows.slice(0, 5).map((r) => r.innerText.replace(/\s+/g, ' ')))))}`);
    await see('list');
    for (const [n, one] of stations.entries()) {
      await page.locator('.row-main', { hasText: one }).first().click(); await page.waitForTimeout(800);
      console.log(`${name} ${one}: ${JSON.stringify((await page.locator('dialog').innerText()).replace(/\s+/g, ' ').slice(0, 330))}`);
      await see(`station-${n + 1}`);
      await page.getByRole('button', { name: 'Close' }).click(); await page.waitForTimeout(400);
    }
  } catch (e) { console.log(`${name}: FAILED ${e.message.split('\n')[0]}`); await page.screenshot({ path: `${OUT}/${name}-failed.jpg` }).catch(() => {}); }
  await context.close();
}
const version = /nine-tenths-' \+ ["']([0-9a-f]+)|PREFIX \+ "([0-9a-f]+)"/.exec(await (await fetch(`${SITE}sw.js`, { cache: 'no-store' })).text())?.slice(1).find(Boolean);
console.log(`version ${version}`);
const both = { at: '34.0204,-80.9457', stations: [/Sam's Club/, /Fort Jackson/] };
await Promise.all([look('up', { width: 427, height: 795, ...both }), look('up-large', { width: 427, height: 795, scale: 1.5, scheme: 'dark', ...both }), look('side', { width: 883, height: 322, ...both })]);
await look('exchange', { width: 427, height: 795, at: '36.9422,-76.3117', stations: [/Navy Exchange/] });
await look('everyone', { width: 427, height: 795, at: '39.9727,-74.9074', stations: [/Costco/] });
await look('carolina', { width: 427, height: 795, at: '35.3692,-77.9477', stations: [/Sam's Club/, /Amoco/] });
await browser.close();
