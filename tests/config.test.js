import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { REPO, PREFIX } from '../js/config.js';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('manifest id is "/<repo>/" and start_url/scope stay in the app folder', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.equal(m.id, `/${REPO}/`);
  assert.equal(m.start_url, './');
  assert.equal(m.scope, './');
  for (const icon of m.icons) assert.ok(existsSync(new URL(`../${icon.src}`, import.meta.url)), icon.src);
});

test('the service worker uses only its own cache prefix', () => {
  const sw = read('sw.js');
  assert.ok(sw.includes(`const PREFIX = '${PREFIX}-';`));
  assert.match(sw, /name\.startsWith\(PREFIX\) && name !== CACHE/);
  assert.doesNotMatch(sw, /caches\.match\(/);
  assert.doesNotMatch(sw, /skipWaiting/);
});

test('every precached file exists and every app file is precached', () => {
  const sw = read('sw.js');
  const list = JSON.parse(sw.match(/const PRECACHE = (\[[\s\S]*?\]);/)[1].replace(/,\s*\]/, ']'));
  for (const f of list) if (f !== './') assert.ok(existsSync(new URL(`../${f}`, import.meta.url)), f);
  for (const f of ['index.html', 'app.css', 'js/app.js', 'js/layout.js', 'fonts/Caveat.ttf', 'prompts/common.txt', 'samples/demo.txt', 'vendor/pdf-lib.esm.min.js']) assert.ok(list.includes(f), f);
});

test('storage keys start with the prefix; no innerHTML; nothing loaded from other sites', () => {
  assert.ok(read('js/store.js').includes('${PREFIX}.state'));
  for (const f of ['js/app.js', 'js/store.js', 'js/paint.js']) assert.doesNotMatch(read(f), /innerHTML|localStorage\.clear/, f);
  for (const f of ['index.html', 'js/app.js', 'js/fonts.js', 'sw.js']) assert.doesNotMatch(read(f), /https?:\/\/(?!johnbui765)/, f);
});
