// Dev tool: writes VERSION (a fingerprint of every app file) and PRECACHE (the list of app
// files) into sw.js. Run it after changing any app file:  node tools/update-sw.mjs
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const include = ['index.html', 'app.css', 'manifest.webmanifest', 'js', 'vendor', 'fonts', 'prompts', 'samples', 'icons'];
const skip = name => (/\.(md|txt)$/i.test(name) && /LICENSE|OFL|VERSIONS/i.test(name));

function walk(path) {
  const full = join(root, path);
  if (statSync(full).isDirectory()) return readdirSync(full).sort().flatMap(n => walk(join(path, n)));
  return skip(path) ? [] : [path];
}

export function appFiles() {
  return include.flatMap(walk).map(p => relative(root, join(root, p)).split('\\').join('/'));
}

const files = appFiles();
const hash = createHash('sha256');
for (const f of files) { hash.update(f); hash.update(readFileSync(join(root, f))); }
const version = hash.digest('hex').slice(0, 10);
const list = ['./', ...files];
const swPath = join(root, 'sw.js');
const sw = readFileSync(swPath, 'utf8');
const block = `// PRECACHE-START (written by tools/update-sw.mjs; do not edit by hand)\nconst VERSION = '${version}';\nconst PRECACHE = [\n${list.map(f => `  ${JSON.stringify(f)},`).join('\n')}\n];\n// PRECACHE-END`;
const next = sw.replace(/\/\/ PRECACHE-START[\s\S]*?\/\/ PRECACHE-END/, block);
writeFileSync(swPath, next);
console.log(`sw.js: version ${version}, ${list.length} files`);
