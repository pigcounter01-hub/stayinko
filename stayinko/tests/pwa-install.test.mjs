import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');

test('manifest is installable and blue professional themed', async () => {
  const manifest = JSON.parse(await read('dist/manifest.webmanifest'));
  assert.equal(manifest.short_name, 'StayInKo');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.background_color, '#eef4ff');
  assert.equal(manifest.theme_color, '#1d4ed8');
  const sizes = manifest.icons.map(icon => icon.sizes);
  assert.ok(sizes.includes('192x192'));
  assert.ok(sizes.includes('512x512'));
  assert.ok(manifest.icons.some(icon => icon.purpose === 'maskable'));
  for (const icon of manifest.icons) {
    const svg = await read('dist'+icon.src);
    assert.match(svg, /StayInKo/);
    assert.match(svg, /#1d4ed8|#2563eb/);
  }
});

test('index links manifest and icons that exist', async () => {
  const html = await read('dist/index.html');
  assert.match(html, /rel="manifest" href="\/manifest\.webmanifest"/);
  assert.match(html, /apple-touch-icon" href="\/assets\/app-icon\.svg"/);
  assert.match(html, /name="theme-color"/);
  assert.doesNotMatch(html, /app-icon-192\.png/);
});

test('service worker caches shell only and versions caches', async () => {
  const sw = await read('dist/service-worker.js');
  assert.match(sw, /CACHE_VERSION/);
  assert.match(sw, /offline\.html/);
  assert.match(sw, /auth-config\.json/);
  assert.match(sw, /NEVER_CACHE/);
  assert.match(sw, /url\.origin !== self\.location\.origin/);
  assert.match(sw, /caches\.delete/);
  const headers = await read('dist/_headers');
  assert.match(headers, /\/service-worker\.js\n {2}Cache-Control: no-cache/);
  assert.match(headers, /\/auth-config\.json\n {2}Cache-Control: no-store/);
});

test('install page hides when installed and guides iOS', async () => {
  const app = await read('dist/app.js');
  const install = await read('dist/pwa-install.js');
  const language = await read('dist/language.js');
  assert.match(app, /data-pwa-install/);
  assert.match(app, /Add to Home Screen/);
  assert.match(install, /display-mode: standalone/);
  assert.match(install, /beforeinstallprompt/);
  for (const phrase of ['Install StayInKo','StayInKo is installed.','Installation was cancelled.']) {
    assert.ok(language.includes('"'+phrase+'"'), phrase);
  }
});
