/** A made-up set of stations around a real map, so the browser test and its pictures never put a pretend price on a real station. */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const SPOT = { latitude: 39.7817, longitude: -89.6501 };
const NAMES = ['Corner Fuel', 'Prairie Gas & Go', 'Fuel Stop', 'Main Street Service', 'Big Oak Truck Stop', 'QuickWay', 'Sunny’s', '', 'Lakeside Gas', 'Fuel Stop', 'Old Road Filling Station', 'Farmers Co-op'];
const STREETS = ['Main St', 'S 6th St', 'E Cook St'];

const rows = NAMES.map((name, i) => {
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
    i % 4 ? 1 : 3,
    i % 4 === 1 ? 'Mo-Su 05:00-23:00' : '',
  ];
});

/** Swaps the real open data in a built site for the made-up town. */
export function moveIn(dist) {
  const data = join(dist, 'data');
  rmSync(data, { recursive: true, force: true });
  const save = (path, value) => writeFileSync(join(data, path), JSON.stringify(value));
  mkdirSync(join(data, 'stations'), { recursive: true });
  mkdirSync(join(data, 'places'), { recursive: true });
  save('stations/79_-180.json', rows);
  save('stations.json', { made: '2026-12-29', count: rows.length, tiles: ['79_-180'] });
  save('places/s.json', [['Springfield', 'MO', 37.195, -93.286], ['Springfield', 'IL', 39.782, -89.65]]);
  save('averages.json', {
    weeks: ['2026-12-14', '2026-12-21'],
    areas: { NUS: { regular: [2.9, 2.87] }, R20: { regular: [2.95, 2.91], midgrade: [3.2, 3.19], premium: [3.6, 3.6], diesel: [3.5, 3.49] } },
  });
}

/** Across the road from one of the made-up stations. */
export function outside(name) {
  const [, latitude, longitude] = rows.find((r) => r[3] === name);
  return { latitude: latitude + 0.0004, longitude, accuracy: 12 };
}

/** A made-up price sign, leaning the way signs do in a picture taken from a car. */
export async function drawSign(browser, name, prices) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 1600 } });
  await page.setContent(`<style>
    body { margin: 0; height: 100vh; background: linear-gradient(#8fb7dc 70%, #6d7d5a 70%); display: grid; place-items: center; font-family: Arial, sans-serif; }
    div.sign { width: 560px; padding: 30px; background: #14427c; color: white; transform: perspective(1400px) rotateY(24deg) rotate(-3deg); border: 14px solid #ddd; }
    h1 { text-align: center; font-size: 62px; margin: 0 0 24px; }
    p { display: flex; justify-content: space-between; align-items: center; margin: 12px 0; font-size: 46px; font-weight: bold; }
    b { background: black; color: #ff4a2e; padding: 6px 16px; font-size: 92px; display: flex; align-items: flex-start; } sup { font-size: 40px; line-height: 1.2; }
  </style><div class="sign"><h1>${name}</h1>${prices.map(([fuel, price]) => `<p>${fuel}<b>${price}<sup>9</sup></b></p>`).join('')}</div>`);
  const picture = await page.screenshot({ type: 'jpeg', quality: 80 });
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
  let asked = 0;
  const draw = () => {
    const pen = canvas.getContext('2d');
    // A hand is never quite still.
    const shake = () => (Math.random() - 0.5) * 6;
    pen.fillStyle = '#8fb7dc';
    pen.fillRect(0, 0, canvas.width, canvas.height);
    if (held) pen.drawImage(held, shake(), shake(), canvas.width, canvas.height);
  };
  setInterval(draw, 60);
  window.holdUp = async (jpeg) => {
    held = jpeg && (await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${jpeg}`)).blob()));
    draw();
  };
  window.cameraAsked = () => asked;
  Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
    configurable: true,
    value: async () => {
      asked++;
      if (!held) throw new DOMException('no', 'NotAllowedError');
      return canvas.captureStream(15);
    },
  });
}
