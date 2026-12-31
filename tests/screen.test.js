// The screen can't run here without a browser (npm run smoke needs jsdom), so this checks the
// wiring between js/app.js and index.html: every element the script looks up is in the page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
// …or made by the script itself with h('p', { id: … }).
const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g), ...app.matchAll(/\{ id: '([a-z0-9-]+)'/g)].map(m => m[1]));

test('every $(id) in app.js is in index.html', () => {
  const used = new Set([...app.matchAll(/\$\('([a-z0-9-]+)'\)/g)].map(m => m[1]));
  for (const id of [...app.matchAll(/\$\(`panel-\$\{id\}`\)/g)].length ? ['vocab', 'pick', 'ask', 'check', 'print'].map(p => `panel-${p}`) : []) used.add(id);
  const missing = [...used].filter(id => !ids.has(id));
  assert.deepEqual(missing, []);
});

test('ids are not used twice', () => {
  const all = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(all.filter((id, i) => all.indexOf(id) !== i), []);
});

test('the four tabs and the Grammar steps', () => {
  const tabs = [...html.matchAll(/data-tab="([a-z]+)"/g)].map(m => m[1]);
  assert.deepEqual(tabs, ['vocab', 'grammar', 'check', 'print']);
  assert.equal([...html.matchAll(/data-step="pick"/g)].length, 2);
  assert.equal([...html.matchAll(/data-step="ask"/g)].length, 2);
});
