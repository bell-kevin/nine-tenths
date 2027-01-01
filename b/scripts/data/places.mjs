// Turns the Census Bureau's Gazetteer into the small files behind the search box.
//
//   node scripts/data/places.mjs <folder with the unzipped .txt files> <results of fetch-stations.sh> <towns.json> <public/data>
//
// Towns are split by first letter and ZIP codes by first digit, so a search
// loads one small file and is finished on the phone. towns.json is only for
// stations.mjs, which uses it to name the nearest town.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ZIPS, islandTowns } from './islands.mjs';
import { plain, round, writeRows } from './lib.mjs';

// States where towns and townships are often what people call the place they live in.
const TOWNSHIP_STATES = new Set('CT MA ME NH NJ NY PA RI VT MI WI MN'.split(' '));
const STATES = new Set(
  'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' '),
);
const KIND = new RegExp(
  '\\s+(city and borough|metropolitan government|consolidated government|metro government|unified government|' +
    'urban county|metro township|charter township|municipality|borough|township|village|town|city|corporation|plantation|CDP|gore|grant)$',
);
const SHORTER = {
  'Nashville-Davidson': 'Nashville',
  'Louisville/Jefferson County': 'Louisville',
  'Lexington-Fayette': 'Lexington',
  'Augusta-Richmond County': 'Augusta',
  'Athens-Clarke County': 'Athens',
  'Urban Honolulu': 'Honolulu',
  'Boise City': 'Boise',
};

export function readTable(text) {
  const lines = text.replace(/^\ufeff/, '').split(/\r?\n/).filter((l) => l.trim());
  const split = lines[0].includes('|') ? '|' : '\t';
  const head = lines[0].split(split).map((h) => h.trim());
  return lines.slice(1).map((l) => Object.fromEntries(l.split(split).map((v, i) => [head[i], v.trim()])));
}

/** "Springfield city" is Springfield; "Nashville-Davidson metropolitan government (balance)" is Nashville. */
export function townName(raw) {
  const name = raw.replace(/\s*\(balance\)$/, '').replace(KIND, '');
  return SHORTER[name] ?? name;
}

function main(inDir, islandsDir, townsFile, outDir) {
  const find = (part) => readTable(readFileSync(join(inDir, readdirSync(inDir).find((f) => f.includes(part) && f.endsWith('.txt'))), 'utf8'));
  const towns = new Map();
  const add = (row) => {
    const name = townName(row.NAME);
    const key = `${plain(name)}|${row.USPS}`;
    if (!STATES.has(row.USPS) || !plain(name) || towns.has(key)) return;
    towns.set(key, { name, state: row.USPS, lat: round(Number(row.INTPTLAT), 3), lng: round(Number(row.INTPTLONG), 3), area: Number(row.ALAND_SQMI) });
  };
  find('place_national').forEach(add);
  find('cousubs_national').filter((row) => TOWNSHIP_STATES.has(row.USPS) && /\b(town|township)$/.test(row.NAME)).forEach(add);

  // Bigger towns first, so the likelier Springfield is on top.
  const all = [...towns.values()].sort((a, b) => b.area - a.area || (a.name < b.name ? -1 : 1));
  const byKey = new Map();
  const push = (key, row) => {
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(row);
  };
  for (const t of all) push(plain(t.name)[0], [t.name, t.state, t.lat, t.lng]);
  const islands = islandTowns(islandsDir);
  for (const t of islands) push(plain(t.name)[0], [t.name, t.state, t.lat, t.lng]);
  let zips = 0;
  for (const row of find('zcta_national')) {
    push(row.GEOID[0], [row.GEOID, round(Number(row.INTPTLAT), 3), round(Number(row.INTPTLONG), 3)]);
    zips++;
  }
  for (const [zip, lat, lng] of ZIPS) if (!byKey.get(zip[0])?.some(([known]) => known === zip)) push(zip[0], [zip, lat, lng]);
  if (all.length < 20000 || zips < 30000) throw new Error(`Only ${all.length} towns and ${zips} ZIP codes came in; keeping the old files.`);
  writeRows(join(outDir, 'places'), byKey);
  writeFileSync(townsFile, JSON.stringify([...all, ...islands.filter((t) => !t.whole)]));
  console.log(`${all.length} towns, ${zips} ZIP codes, ${islands.length} islands and their towns`);
}

if (process.argv[1]?.endsWith('places.mjs')) main(...process.argv.slice(2, 6));
