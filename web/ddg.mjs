// Shows the built site in the real DuckDuckGo app on a test phone, driven only by taps and drags, and takes pictures of the whole screen.
import { execFileSync } from 'node:child_process'; import { readFileSync, writeFileSync } from 'node:fs'; import { pathToFileURL } from 'node:url'; import { resolve } from 'node:path'
const site = resolve('..', process.env.WHICH); const load = (f) => import(pathToFileURL(resolve(site, f)).href)
const { openStage, SITE } = await load('tests/browser/stage.mjs'); const { baseRow, busyRows, cameraPrices, clubRow } = await load('tests/browser/town.mjs'); const { freeAt, makeReport, newKey } = await load('src/engine/post.ts'); const { geohash } = await load('src/engine/geo.ts')
const stage = await openStage([...busyRows.slice(0, 4), clubRow, baseRow]); const now = Math.floor(Date.now() / 1000); const { secret } = newKey()
for (const [row, slot, prices] of [[clubRow, clubRow[0], { regular: 2599, premium: 3199 }], [baseRow, baseRow[0], { regular: 2719, diesel: 3399 }], [busyRows[2], busyRows[2][0], { regular: 2859, diesel: 3459 }], [busyRows[2], freeAt(busyRows[2][0]), { ethanolfree: 3559 }]]) { const e = makeReport(secret, slot, geohash({ lat: row[1], lng: row[2] }), prices, now - 900); for (const r of stage.relays) r.events.set(slot, e) }
stage.openPrices = cameraPrices({}, now)
// What the page knows, written small on the page itself, because nothing else can look inside this app.
writeFileSync(resolve(site, 'dist-test/facts.js'), `addEventListener('DOMContentLoaded', () => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;right:2px;top:45%;z-index:99;font:7px monospace;white-space:pre;background:#fffc;color:#000;pointer-events:none'; const p = document.createElement('div'); p.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);width:0;border-left:0;height:var(--low)'; const log = []; addEventListener('touchstart', e => { log.push('top ' + Math.round(e.touches[0].screenY - e.touches[0].clientY)); if (log.length > 3) log.shift() }, { capture: true, passive: true }); const say = () => { document.body.append(p); const c = getComputedStyle(p); const card = document.querySelector('.app-map > .panel')?.getBoundingClientRect(); d.textContent = [...log, 'inner ' + innerWidth + 'x' + innerHeight, 'screen ' + screen.width + 'x' + screen.height, document.documentElement.className || 'no class', 'env ' + c.padding, 'low ' + getComputedStyle(document.documentElement).getPropertyValue('--spare') + ' h ' + p.offsetHeight, card ? 'card ends ' + Math.round(innerHeight - card.bottom) + ' above' : 'no card'].join('\\n'); (document.querySelector('dialog[open]') ?? document.body).append(d) }; setInterval(say, 250) })`)
const index = resolve(site, 'dist-test/index.html'); writeFileSync(index, readFileSync(index, 'utf8').replace('<head>', '<head><script src="./facts.js"></script>'))
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', timeout: 60000, maxBuffer: 1 << 26 }); const wait = (ms) => new Promise(r => setTimeout(r, ms))
let k = 0; const shot = (n) => writeFileSync(`out/${process.env.TRY}-${String(++k).padStart(2, '0')}-${n}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 26 }))
const nodes = () => { for (let i = 0; i < 4; i++) { try { const x = adb('exec-out', 'uiautomator', 'dump', '/dev/tty'); if (x.includes('<node')) return [...x.matchAll(/<node [^>]*>/g)].map(([m]) => { const a = (n) => (m.match(new RegExp(` ${n}="([^"]*)"`)) ?? [])[1] ?? ''; const b = a('bounds').match(/\d+/g)?.map(Number) ?? [0, 0, 0, 0]; return { text: a('text') || a('content-desc'), cls: a('class'), id: a('resource-id'), b } }).filter(n => n.b[2] > n.b[0] && n.b[3] > n.b[1]) } catch { /* once more */ } } return [] }
const press = ({ b }) => adb('shell', `input tap ${(b[0] + b[2]) >> 1} ${(b[1] + b[3]) >> 1}`)
const tap = async (what) => { for (let i = 0; i < 5; i++) { const n = nodes().find(n => what.test(n.text)); if (n) { press(n); await wait(1500); return true } await wait(1200) } console.log('no', String(what)); return false }
const drag = async (y1, y2, ms = 350, x = 480) => { adb('shell', `input swipe ${x} ${y1} ${x} ${y2} ${ms}`); await wait(1300) }
const PKG = 'com.duckduckgo.mobile.android'; const open = () => adb('shell', `am start -a android.intent.action.VIEW -d '${SITE}#at=39.7817,-89.6501' ${PKG}`)
try {
  adb('shell', `monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`); await wait(9000); shot('first')
  for (let i = 0; i < 10; i++) { const all = nodes(); const n = [/been here before/i, /^start browsing/i, /^(skip|not now|no thanks|maybe later|cancel|got it|dismiss)/i, /^(let.s do it|next|continue|i.m new here)/i].map(w => all.find(n => w.test(n.text))).find(Boolean); console.log(i, n?.text, JSON.stringify(all.map(n => n.text).filter(Boolean).slice(0, 14))); if (!n) break; press(n); await wait(3500) }
  shot('after-welcome'); open(); await wait(15000); shot('page')
  const scale = process.env.SCALE
  adb('shell', `settings put system accelerometer_rotation 0`); adb('shell', `settings put system font_scale ${scale}`); await wait(2500); adb('shell', `am force-stop ${PKG}`); await wait(800); open(); await wait(14000)
  const say = (n) => shot(`${scale}-${n}`)
  const swipe = async (x1, y1, x2, y2) => { adb('shell', `input swipe ${x1} ${y1} ${x2} ${y2} 700`); await wait(2200) }
  const turn = async (to) => { adb('shell', `settings put system user_rotation ${to}`); await wait(5000) }
  say('list'); await drag(1700, 700); say('list-below'); await drag(500, 2000)
  await tap(/Costco/); say('club'); await turn(1); say('club-sideways'); await turn(0); await tap(/^Close$/); await tap(/^Express/); say('base'); await turn(1); say('base-sideways'); await turn(0); await tap(/^Close$/)
  await tap(/^Ethanol-free$/); say('by-ethanol-free'); await tap(/Smitherson/); say('station'); await tap(/^Ethanol-free .*change the price/); for (const d of '364') { await tap(new RegExp('^' + d + '$')) } say('typed'); await drag(1500, 900); say('typed-below')
  await turn(1); say('typed-sideways'); await turn(0); await drag(1100, 1500); await drag(1500, 900); await tap(/^Share price$/); await wait(6000); say('shared')
  console.log('finished')
} catch (e) { console.log('failed', e.message); try { shot('failed') } catch { /* nothing to see */ } }
await stage.close(); process.exit(0)
