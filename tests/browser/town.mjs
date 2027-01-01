/** A made-up set of stations around a real map, so the browser test and its pictures never put a pretend price on a real station. */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const SPOT = { latitude: 39.7817, longitude: -89.6501 };
const NAMES = ['Corner Fuel', 'Prairie Gas & Go', 'Fuel Stop', 'Main Street Service', 'Big Oak Truck Stop', 'QuickWay', 'Sunny’s', '', 'Lakeside Gas', 'Fuel Stop', 'Old Road Filling Station', 'Farmers Co-op', 'Maverik'];
const STREETS = ['Main St', 'S 6th St', 'E Cook St'];

export const rows = NAMES.map((name, i) => {
  const ring = ((i % 5) + 1) * 0.0075;
  const known = i % 3 > 0;
  return [
    `n${1000 + i}`,
    Number((SPOT.latitude + Math.sin(i * 2.4) * ring).toFixed(5)),
    Number((SPOT.longitude + Math.cos(i * 2.4) * ring * 1.2).toFixed(5)),
    name,
    known ? `${100 + i * 37} ${STREETS[i % 3]}` : '',
    known ? 'Springfield' : '~Springfield',
    'IL',
    (i % 4 ? 1 : 3) + (name === 'Farmers Co-op' ? 8 : name === 'Old Road Filling Station' ? 16 : 0),
    i % 4 === 1 ? 'Mo-Su 05:00-23:00' : '',
  ];
});

/** The same town with a station on every corner and the longest names and addresses, for looking at the layout. */
export const busyRows = Array.from({ length: 44 }, (_, i) => {
  const names = ['Corner Fuel', 'Prairie Gas & Go', "Smitherson's Fuel Center", 'QuickWay', 'Big Oak Truck Stop', 'Lakeside', 'Old Road Filling Station', 'Farmers Co-op'];
  const streets = ['W Meadowlark Way', 'N Martin Luther King Jr Dr', 'S 6th St', 'County Road 12', 'E Cook St & S Main St'];
  const ring = 0.004 + (i % 11) * 0.0045;
  return [`n${2000 + i}`, Number((SPOT.latitude + Math.sin(i * 2.4) * ring).toFixed(5)), Number((SPOT.longitude + Math.cos(i * 2.4) * ring * 1.3).toFixed(5)), names[i % 8], i % 7 === 6 ? '' : `${i % 5 === 4 ? '' : `${1200 + i * 37} `}${streets[i % 5]}`, i % 7 === 6 ? '~Springfield' : 'Springfield', 'IL', i === 31 ? 33 : 1, ''];
});

/** And a Maverik, whose sign takes turns between two prices. There's none in the real town. */
export const maverikRow = ['n2100', Number((SPOT.latitude - 0.0101).toFixed(5)), Number((SPOT.longitude + 0.0152).toFixed(5)), 'Maverik Adventure’s First Stop', '4410 N Martin Luther King Jr Dr', 'Springfield', 'IL', 1, ''];

/** A warehouse club, and a station behind the gate of a base. */
export const clubRow = ['n2101', Number((SPOT.latitude + 0.0093).toFixed(5)), Number((SPOT.longitude + 0.0121).toFixed(5)), 'Costco Gasoline', '2300 County Road 12', 'Springfield', 'IL', 8, 'Mo-Fr 06:00-21:30; Sa-Su 06:00-20:00'];
export const baseRow = ['n2102', Number((SPOT.latitude - 0.0067).toFixed(5)), Number((SPOT.longitude - 0.0144).toFixed(5)), 'Express', '', '~Springfield', 'IL', 19, ''];

/** Stations far from it: in the next city over, across the country, and a toll road whose owner sets one price for all of its stops. */
export const farRows = [
  ['n3001', 40.69, -89.59, 'River Fuel', '12 Main St', 'Peoria', 'IL', 1, ''],
  ['n3002', 40.71, -89.61, 'Hilltop Gas', '480 Hill Rd', 'Peoria', 'IL', 1, ''],
  ['n3003', 36.16, -86.78, 'Banjo Fuel', '77 Broad St', 'Nashville', 'TN', 1, ''],
  ['n3004', 47.6, -122.33, 'Harbor Gas', '9 Pier Ave', 'Seattle', 'WA', 1, ''],
  ...Array.from({ length: 7 }, (_, i) => [`w${4001 + i}`, 40.1 + i * 0.11, -74.9 + i * 0.13, 'Pike Fuel', '', '~Trenton', 'NJ', 1, '']),
];

/** The Monday that began this week, or an earlier one. */
const monday = (weeks) => new Date(Date.now() - (((new Date().getUTCDay() + 6) % 7) + weeks * 7) * 86400_000).toISOString().slice(0, 10);

/** Swaps the real open data in a built site for the made-up town. */
export function moveIn(dist, stations = rows) {
  const data = join(dist, 'data');
  rmSync(data, { recursive: true, force: true });
  const save = (path, value) => writeFileSync(join(data, path), JSON.stringify(value));
  mkdirSync(join(data, 'stations'), { recursive: true });
  mkdirSync(join(data, 'places'), { recursive: true });
  const files = Map.groupBy(stations, ([, lat, lng]) => `${Math.floor(lat * 2)}_${Math.floor(lng * 2)}`);
  for (const [name, list] of files) save(`stations/${name}.json`, list);
  save('open-stations.json', Object.fromEntries([...files].flatMap(([name, list]) => list.map(([id]) => [id, name]))));
  save('names.json', ['Shell', 'Lakeside Gas', 'Corner Fuel', 'QuickWay', 'Farmers Co-op', 'Big Oak', 'Prairie Star']);
  save('stations.json', { made: '2026-12-29', count: stations.length, tiles: [...files.keys()] });
  save('places/s.json', [['Springfield', 'MO', 37.195, -93.286], ['Springfield', 'IL', 39.782, -89.65]]);
  save('averages.json', {
    weeks: [monday(1), monday(0)],
    areas: { NUS: { regular: [2.9, 2.87] }, R20: { regular: [2.95, 2.91], midgrade: [3.2, 3.19], premium: [3.6, 3.6], diesel: [3.5, 3.49] } },
  });
}

/** Across the road from one of the made-up stations. */
export function outside(name, stations = rows) {
  const [, latitude, longitude] = stations.find((r) => r[3] === name);
  return { latitude: latitude + 0.0004, longitude, accuracy: 12 };
}

/** A made-up price sign, leaning the way signs do in a picture taken from a car. "word" is for a Maverik's, which has its fuels side by side: what's lit between their names, or nothing. */
export async function drawSign(browser, name, prices, word = null) {
  const cashToo = prices.some(([, , cash]) => cash);
  const digits = (price) => `<b>${price}<sup>9</sup></b>`;
  const page = await browser.newPage({ viewport: { width: 1200, height: 1600 } });
  await page.setContent(`<style>
    body { margin: 0; height: 100vh; background: linear-gradient(#8fb7dc 70%, #6d7d5a 70%); display: grid; place-items: center; font-family: Arial, sans-serif; }
    div.sign { width: 560px; padding: 30px; background: #14427c; color: white; transform: perspective(1400px) rotateY(24deg) rotate(-3deg); border: 14px solid #ddd; }
    h1 { text-align: center; font-size: 62px; margin: 0 0 24px; }
    p { display: flex; justify-content: space-between; align-items: center; margin: 12px 0; font-size: 46px; font-weight: bold; }
    b { background: black; color: #ff4a2e; padding: 6px 16px; font-size: 92px; display: flex; align-items: flex-start; } sup { font-size: 40px; line-height: 1.2; }
    .two { width: 800px; } .two p { display: grid; grid-template-columns: 1fr 260px 260px; justify-items: center; } .two p :first-child { justify-self: start; }
    div.turns { width: 660px; } .turns p { font-size: 40px; gap: 16px; } em { padding: 2px 14px; background: black; color: #ffd23e; font-style: normal; }
  </style>${word !== null && prices.length === 2 ? `<div class="sign turns"><h1>${name}</h1><p><span>${prices[0][0]}</span>${word && `<em>${word}</em>`}<span>${prices[1][0]}</span></p><p>${prices.map(([, price]) => digits(price)).join('')}</p></div>` : `<div class="sign${cashToo ? ' two' : ''}"><h1>${name}</h1>${word ? `<p><i></i><em>${word}</em><i></i></p>` : ''}${cashToo ? '<p><i></i><span>CASH</span><span>CREDIT</span></p>' : ''}${prices.map(([fuel, price, cash]) => `<p><span>${fuel}</span>${cash ? digits(cash) : ''}${digits(price)}</p>`).join('')}</div>`}`);
  // A busy computer can fail to take a picture, and that says nothing about the app.
  const take = () => page.screenshot({ type: 'jpeg', quality: 80 });
  const picture = await take().catch(() => page.waitForTimeout(1000).then(take));
  await page.close();
  return { name: 'sign.jpg', mimeType: 'image/jpeg', buffer: picture };
}

/** The file a road camera workflow would publish, for stations picked by name. */
export function cameraPrices(byName, at) {
  const stations = {};
  for (const [name, prices] of Object.entries(byName)) {
    const [id] = rows.find((r) => r[3] === name);
    stations[id] = { source: 'roads', place: 'Main St', prices: Object.fromEntries(Object.entries(prices).map(([fuel, tenths]) => [fuel, { tenths, at, until: at + 86400, looks: 3 }])) };
  }
  return { v: 1, made: at, sources: { roads: { kind: 'camera', name: 'Springfield Road Department', link: 'https://example.gov/cameras' } }, stations };
}

/**
 * A stand-in for the camera on the back of a phone: whatever picture the test holds up in front of it, as live video.
 * Holding up null is a phone whose owner doesn't let the site use the camera.
 */
export function fakeCamera() {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 1600;
  let held = null;
  let zoom = 1;
  /** How many times farther away the sign is, and how far this camera zooms in by itself. */
  window.away = 1;
  window.zoomsTo = 5;
  let asked = 0;
  const draw = () => {
    const pen = canvas.getContext('2d');
    // A hand is never quite still.
    const shake = () => (Math.random() - 0.5) * 6;
    pen.fillStyle = '#8fb7dc';
    pen.fillRect(0, 0, canvas.width, canvas.height);
    const size = zoom / window.away;
    if (held) pen.drawImage(held, (canvas.width * (1 - size)) / 2 + shake(), (canvas.height * (1 - size)) / 2 + shake(), canvas.width * size, canvas.height * size);
  };
  setInterval(draw, 60);
  window.holdUp = async (jpeg) => {
    held = jpeg && (await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${jpeg}`)).blob()));
    draw();
  };
  window.cameraAsked = () => asked;
  window.cameraZoom = () => zoom;
  Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
    configurable: true,
    value: async () => {
      asked++;
      if (!held) throw new DOMException('no', 'NotAllowedError');
      const stream = canvas.captureStream(15);
      const [track] = stream.getVideoTracks();
      track.getCapabilities = () => (window.zoomsTo > 1 ? { zoom: { min: 1, max: window.zoomsTo, step: 0.1 } } : {});
      track.applyConstraints = async ({ advanced: [set] }) => {
        await new Promise((done) => setTimeout(done, 40));
        zoom = set.zoom;
        draw();
      };
      zoom = 1;
      return stream;
    },
  });
}
