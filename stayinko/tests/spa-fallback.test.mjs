import assert from 'node:assert/strict';
import {access, readFile} from 'node:fs/promises';
import test from 'node:test';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');
const exists = async path => {
  try { await access(new URL('../'+path, import.meta.url)); return true; }
  catch { return false; }
};

// Mirror of Cloudflare Pages serving order (developers.cloudflare.com/pages/
// configuration/serving-pages): a matching static asset is served as itself;
// otherwise the nearest 404.html up the directory tree is served with 404;
// with no custom 404.html at all, Pages falls back to the root index.html so
// the SPA router can render the route.
function servePages(files, requestPath) {
  const path = requestPath.replace(/\/$/, '') || '/';
  const candidates = path === '/'
    ? ['index.html']
    : [path.slice(1), path.slice(1)+'.html', path.slice(1)+'/index.html'];
  for (const candidate of candidates) {
    if (files.has(candidate)) return {status: 200, file: candidate};
  }
  const segments = path.split('/').filter(Boolean);
  for (let depth = segments.length - 1; depth >= 0; depth--) {
    const notFound = [...segments.slice(0, depth), '404.html'].join('/');
    if (files.has(notFound)) return {status: 404, file: notFound};
  }
  return {status: 200, file: 'index.html'};
}

test('no top-level 404.html, so Pages SPA fallback stays enabled', async () => {
  assert.equal(await exists('dist/404.html'), false);
  assert.equal(await exists('dist/index.html'), true);
});

test('asset subdirectories return a real 404 for missing files', async () => {
  assert.match(await read('dist/assets/404.html'), /Not found/);
  assert.match(await read('dist/vendor/404.html'), /Not found/);
});

test('_redirects has no catch-all that would intercept real assets', async () => {
  const redirects = await read('dist/_redirects');
  const rules = redirects.split('\n')
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#'));
  assert.deepEqual(rules, []);
});

test('auth-config.json keeps its no-store header', async () => {
  assert.match(await read('dist/_headers'), /\/auth-config\.json\s*\n\s*Cache-Control: no-store/);
});

test('Pages serving simulation: entries, assets, fallback, missing assets', () => {
  const files = new Set([
    'index.html', 'app.js', 'style.css', 'auth-config.json',
    'community/index.html', 'my/index.html', 'mypage/index.html',
    'host/properties/new/index.html', 'operator/login/index.html',
    'assets/hero.jpg', 'assets/404.html', 'vendor/supabase.js', 'vendor/404.html',
  ]);
  // Existing entry pages serve themselves, with or without trailing slash.
  assert.deepEqual(servePages(files, '/community/'), {status: 200, file: 'community/index.html'});
  assert.deepEqual(servePages(files, '/my'), {status: 200, file: 'my/index.html'});
  assert.deepEqual(servePages(files, '/host/properties/new/'),
    {status: 200, file: 'host/properties/new/index.html'});
  // Static assets serve themselves.
  assert.deepEqual(servePages(files, '/app.js'), {status: 200, file: 'app.js'});
  assert.deepEqual(servePages(files, '/auth-config.json'), {status: 200, file: 'auth-config.json'});
  assert.deepEqual(servePages(files, '/assets/hero.jpg'), {status: 200, file: 'assets/hero.jpg'});
  // Unknown app routes fall back to the root entry point for the SPA router.
  assert.deepEqual(servePages(files, '/some/deep/route'), {status: 200, file: 'index.html'});
  // Missing files under asset subdirectories are a real 404, not HTML 200.
  assert.deepEqual(servePages(files, '/assets/missing.png'), {status: 404, file: 'assets/404.html'});
  assert.deepEqual(servePages(files, '/vendor/missing.js'), {status: 404, file: 'vendor/404.html'});
});
