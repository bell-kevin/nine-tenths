// One-off, not in the repository's main branch: a phone with the last version of the page, a price and a sign on it, gets the new one.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, renameSync, rmSync } from 'node:fs'
import { chromium } from 'playwright'
import { SITE, openStage, spotProblems } from './stage.mjs'
import { tagged } from '../tags.ts'
import { SPOT, drawSign, fakeCamera, moveIn, rows } from './town.mjs'
const stage = await openStage(); const { relays, picture } = stage
const { problems, watch } = spotProblems()
const built = spawnSync('npx', ['vite', 'build', '--outDir', 'dist-test', '--emptyOutDir', '--logLevel', 'warn'], { cwd: '../old', stdio: 'inherit', env: { ...process.env, VITE_RELAYS: relays.map(r => r.url).join(' '), VITE_OPEN_PRICES: './open-prices.json' } })
assert.equal(built.status, 0)
renameSync('dist-test', 'dist-new'); cpSync('../old/dist-test', 'dist-test', { recursive: true }); moveIn('dist-test', rows)
const step = t => console.log('-', t)
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const phone = async who => { const context = await browser.newContext({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce', geolocation: SPOT, permissions: ['geolocation'], locale: 'en-US' }); await context.addInitScript(fakeCamera); const page = await context.newPage(); watch(page, who); return page }
const type = async (page, digits) => { for (const d of digits) await page.locator('.key', { hasText: d }).click() }
const OAK = 'Big Oak Truck Stop'
try {
  const a = await phone('a'), b = await phone('b')
  for (const p of [a, b]) { await p.goto(SITE); await p.getByRole('heading', { name: 'No price yet' }).waitFor(); await p.waitForFunction(() => navigator.serviceWorker.controller !== null) }
  step('the last version: a price shared, and a picture of a sign with ethanol-free gas left for later')
  await a.locator('.row-main', { hasText: OAK }).click()
  await a.locator('.fuel', { hasText: 'Regular' }).click()
  await type(a, '298'); await a.getByRole('button', { name: 'Share price' }).click(); await a.getByText('Shared. Thank you!').waitFor({ timeout: 30000 })
  await a.getByRole('button', { name: 'Close' }).click()
  await b.locator('.row', { hasText: OAK }).locator('.sign[aria-label="$2.98"]').waitFor({ timeout: 30000 })
  const drawn = await drawSign(browser, 'Big Oak', [['Regular', '2.85'], ['Ethanol Free', '3.55'], ['Diesel', '3.45']])
  const now = new Date(Date.now() - 1000).toISOString().slice(0, 19).replaceAll('-', ':').replace('T', ' ')
  const file = { ...drawn, buffer: Buffer.from(tagged(drawn.buffer, { zone: '+00:00', taken: now })) }
  await a.locator('.row-main', { hasText: OAK }).click()
  const [chooser] = await Promise.all([a.waitForEvent('filechooser'), a.getByRole('button', { name: 'Upload the sign' }).click()]); await chooser.setFiles([file])
  await a.getByRole('button', { name: /^Share \d prices?$/ }).waitFor({ timeout: 90000 })
  await picture(a, 'u1-last-version-reads-it')
  await a.getByRole('button', { name: 'Close' }).click(); await a.getByRole('button', { name: /^Check/ }).waitFor()
  step('the new version comes in, with everything still there')
  rmSync('dist-test', { recursive: true }); renameSync('dist-new', 'dist-test')
  await a.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update() }); await a.waitForTimeout(8000)
  for (let i = 0; i < 2; i++) { await a.reload(); await a.locator('.list .sign').first().waitFor({ timeout: 30000 }); await a.waitForTimeout(3000) }
  await a.locator('.row', { hasText: OAK }).locator('.sign[aria-label="$2.98"]').waitFor()
  await a.getByRole('button', { name: /^Check/ }).click({ timeout: 30000 })
  await a.getByRole('button', { name: 'Share 3 prices' }).waitFor({ timeout: 90000 })
  assert.match(await a.getByRole('radio', { name: /^Ethanol-free/ }).getAttribute('aria-label'), /3\.55/)
  await picture(a, 'u5-the-waiting-sign')
  await a.getByRole('button', { name: 'Share 3 prices' }).click(); await a.getByText('Shared. Thank you!').waitFor({ timeout: 30000 })
  await picture(a, 'u6-all-three')
  await a.getByRole('button', { name: 'Close' }).click()
  step('the other phone still has the last version: the normal prices are right there, and nothing else')
  const row = b.locator('.row', { hasText: OAK })
  await row.locator('.sign[aria-label="$2.85"]').waitFor({ timeout: 30000 }); await b.waitForTimeout(4000)
  assert.equal(await row.getByText('thanol').count(), 0)
  await row.locator('.row-main').click(); assert.equal(await b.locator('.fuels .sign').count(), 2); await picture(b, 'u7-last-version-sees-the-normal-prices')
  await b.getByRole('button', { name: 'Close' }).click()
  const slots = [...relays[0].events.values()].map(e => e.tags.find(t => t[0] === 'd')[1] + ' ' + e.content).sort(); console.log(slots)
  assert.deepEqual(slots, ['ethanolfree:n1004 {"ethanolfree":3.559}', 'n1004 {"regular":2.859,"diesel":3.459}'])
  step('a new normal price from the last version lands beside it')
  await row.locator('.row-main').click(); await b.locator('.fuel', { hasText: 'Regular' }).click(); await type(b, '299'); await b.getByRole('button', { name: 'Share price' }).click(); await b.getByText('Shared. Thank you!').waitFor({ timeout: 30000 })
  await a.locator('.row', { hasText: '$3.55 ethanol-free' }).locator('.sign[aria-label="$2.99"]').waitFor({ timeout: 30000 })
} catch (e) { console.log(e.stack); problems.push(e.message.split('\n')[0]) }
await browser.close(); await stage.close()
if (problems.length) { console.log('PROBLEMS\n' + problems.join('\n')); process.exitCode = 1 } else console.log('All good.')
