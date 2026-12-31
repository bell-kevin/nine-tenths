import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Files } from '../src/net/files.ts';

const later = () => new Promise((r) => setTimeout(r, 250));

/** A phone with a copy of a file from last time, and a site that has moved on since. */
function phone({ saved, site }: { saved: string | null; site: string | (() => never) }) {
  const asked: string[] = [];
  const state = { saved, site };
  const ask = ((path: string, init?: RequestInit) => {
    const newest = new Headers(init?.headers).has('x-newest');
    asked.push(`${newest ? 'newest ' : ''}${path}`);
    if (!newest && state.saved !== null) return Promise.resolve(new Response(state.saved, { headers: { 'x-saved': '1' } }));
    try {
      return Promise.resolve(new Response(typeof state.site === 'string' ? state.site : state.site()));
    } catch (error) {
      return Promise.reject(error as Error);
    }
  }) as typeof fetch;
  const files = new Files(ask);
  let told = 0;
  files.subscribe(() => told++);
  return { files, asked, state, told: () => told };
}
const noSignal = () => {
  throw new TypeError('Failed to fetch');
};

test('a saved copy shows first, and the newer one right after it', async () => {
  const { files, told } = phone({ saved: '["old"]', site: '["old","new"]' });
  assert.equal(await files.text('a.json'), '["old"]');
  await later();
  assert.equal(told(), 1);
  assert.equal(files.snapshot(), 1);
  assert.equal(await files.text('a.json'), '["old","new"]');
});

test('nobody hears about a saved copy that is still the newest', async () => {
  const { files, asked, told } = phone({ saved: '["same"]', site: '["same"]' });
  await files.text('a.json');
  await later();
  assert.deepEqual(asked, ['./data/a.json', 'newest ./data/a.json']);
  assert.equal(told(), 0);
});

test('a copy that came from the site itself is not asked for twice', async () => {
  const { files, asked } = phone({ saved: null, site: '[1]' });
  await Promise.all([files.text('a.json'), files.text('a.json')]);
  await later();
  assert.deepEqual(asked, ['./data/a.json']);
});

test('without a signal the saved copy stays', async () => {
  const { files, told } = phone({ saved: '["old"]', site: noSignal });
  assert.equal(await files.text('a.json'), '["old"]');
  await later();
  assert.equal(await files.text('a.json'), '["old"]');
  assert.equal(told(), 0);
});

test('a sign-in page in place of the file changes nothing', async () => {
  const { files, told } = phone({ saved: '["old"]', site: '<html>Sign in to this network</html>' });
  await files.text('a.json');
  await later();
  assert.equal(await files.text('a.json'), '["old"]');
  assert.equal(told(), 0);
});

test('a file that never came can be tried again', async () => {
  const { files, state } = phone({ saved: null, site: noSignal });
  await assert.rejects(files.text('a.json'));
  state.site = '[2]';
  assert.equal(await files.text('a.json'), '[2]');
});

test('several files that changed together are one piece of news', async () => {
  const { files, state, told } = phone({ saved: null, site: '[1]' });
  await Promise.all(['a.json', 'b.json', 'c.json'].map((path) => files.text(path)));
  state.site = '[1,2]';
  assert.deepEqual(await files.recheckAll(), [true, true, true]);
  await later();
  assert.equal(told(), 1);
  assert.equal(await files.text('c.json'), '[1,2]');
  assert.deepEqual(await files.recheckAll(), [false, false, false]);
});
