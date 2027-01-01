/**
 * Runs the site's own sign reader on the real photos listed in photos.json and
 * counts how many signs come out right. The photos aren't in the repository;
 * they're fetched from the pages of the people who took them.
 *
 *   npm install --no-save onnxruntime-node sharp
 *   node scripts/reader/score.mjs [folder to keep the photos in]
 *
 * "right": every price on the sign, under the right fuel. "asks": some right and
 * the rest left for the person. "nothing": no price at all. "wrong": at least
 * one price it was sure of and shouldn't have been.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import * as ort from 'onnxruntime-node';
import sharp from 'sharp';
import { readPicture } from '../../src/reader/picture.ts';
import { readSign } from '../../src/reader/signs.ts';

const here = import.meta.dirname;
const root = join(here, '../..');
const folder = process.argv[2] ?? join(root, 'test-results/photos');
mkdirSync(folder, { recursive: true });

const model = async (name) => {
  const session = await ort.InferenceSession.create(gunzipSync(readFileSync(join(root, 'public/reader', name))));
  return async (input, shape) => {
    const out = (await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, shape) }))[session.outputNames[0]];
    return { data: out.data, shape: out.dims };
  };
};
const models = { find: await model('find.onnx.gz'), read: await model('read.onnx.gz'), letters: JSON.parse(readFileSync(join(root, 'src/reader/letters.json'), 'utf8')) };

async function photo({ id, picture }) {
  const path = join(folder, `${id}.jpg`);
  if (!existsSync(path)) {
    const res = await fetch(picture, { headers: { 'user-agent': 'price-sign-reading-test/1.0' } });
    if (!res.ok) throw new Error(`${id}: ${res.status}`);
    writeFileSync(path, await sharp(Buffer.from(await res.arrayBuffer())).rotate().resize(2000, 2000, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer());
    await new Promise((r) => setTimeout(r, 2000));
  }
  const { data, info } = await sharp(path).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

const counts = {};
for (const entry of JSON.parse(readFileSync(join(here, 'photos.json'), 'utf8'))) {
  let picture;
  try {
    picture = await photo(entry);
  } catch (error) {
    console.log(`skipped  ${error.message}`);
    continue;
  }
  const got = Object.fromEntries(readSign(await readPicture(models, picture)).prices.map((p) => [p.fuel, p.digits]));
  const wanted = Object.entries(entry.prices);
  const right = wanted.filter(([fuel, digits]) => got[fuel] === digits).length;
  const wrong = Object.entries(got).some(([fuel, digits]) => !digits.includes('?') && digits !== entry.prices[fuel]);
  const verdict = wrong ? 'wrong' : right === wanted.length ? 'right' : Object.keys(got).length > 0 ? 'asks' : 'nothing';
  const group = `${entry.fresh ? 'fresh' : 'used while building'}, ${entry.night ? 'night' : 'day'}`;
  counts[group] ??= { right: 0, asks: 0, nothing: 0, wrong: 0 };
  counts[group][verdict]++;
  if (verdict !== 'right') console.log(`${verdict.padEnd(8)} ${entry.id} sign ${JSON.stringify(entry.prices)} read ${JSON.stringify(got)}`);
}
console.table(counts);
