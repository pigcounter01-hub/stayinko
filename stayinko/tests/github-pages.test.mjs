import assert from 'node:assert/strict';
import {access, readFile} from 'node:fs/promises';
import test from 'node:test';
import {detectBasePath, stripBase, withBase} from '../dist/base-path.js';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');
const exists = async path => {
  try { await access(new URL('../'+path, import.meta.url)); return true; }
  catch { return false; }
};

test('base path is the repo segment on GitHub Pages and empty at root', () => {
  assert.equal(detectBasePath('pigcounter01-hub.github.io', '/stayinko/'), '/stayinko');
  assert.equal(detectBasePath('pigcounter01-hub.github.io', '/stayinko/community/'), '/stayinko');
  assert.equal(detectBasePath('pigcounter01-hub.github.io', '/'), '');
  assert.equal(detectBasePath('stayinko.example.com', '/community/'), '');
  assert.equal(detectBasePath('127.0.0.1', '/stayinko/my/'), '/stayinko');
  assert.equal(detectBasePath('127.0.0.1', '/my/'), '');
});

test('withBase prefixes app paths once and leaves external urls alone', () => {
  assert.equal(withBase('/community/', '/stayinko'), '/stayinko/community/');
  assert.equal(withBase('/auth-config.json', '/stayinko'), '/stayinko/auth-config.json');
  assert.equal(withBase('/stayinko/community/', '/stayinko'), '/stayinko/community/');
  assert.equal(withBase('/', '/stayinko'), '/stayinko/');
  assert.equal(withBase('https://example.com/x', '/stayinko'), 'https://example.com/x');
  assert.equal(withBase('//example.com/x', '/stayinko'), '//example.com/x');
  assert.equal(withBase('/community/', ''), '/community/');
  assert.equal(stripBase('/stayinko/community/', '/stayinko'), '/community/');
  assert.equal(stripBase('/stayinko', '/stayinko'), '/');
  assert.equal(stripBase('/community/', ''), '/community/');
});

test('pages workflow deploys dist with an SPA 404 shell', async () => {
  const workflow = await readFile(new URL('../../.github/workflows/pages.yml', import.meta.url), 'utf8');
  assert.match(workflow, /branches: \[main\]/);
  assert.match(workflow, /pages: write/);
  assert.match(workflow, /id-token: write/);
  assert.match(workflow, /actions\/configure-pages@/);
  assert.match(workflow, /actions\/upload-pages-artifact@/);
  assert.match(workflow, /actions\/deploy-pages@/);
  assert.match(workflow, /cp -R stayinko\/dist\/\. _site\//);
  assert.match(workflow, /cp _site\/index\.html _site\/404\.html/);
  // 저장소에는 404.html을 두지 않아 Cloudflare Pages 폴백도 유지한다.
  assert.equal(await exists('dist/404.html'), false);
});

test('shell, manifest and service worker resolve under a subpath', async () => {
  for (const page of ['dist/index.html', 'dist/meetups/index.html']) {
    const html = await read(page);
    assert.match(html, /__STAYINKO_BASE__/, page);
    assert.match(html, /href="manifest\.webmanifest"/, page);
    assert.doesNotMatch(html, /(?:href|src)="\/(?:assets|community|my|style\.css|app\.js)/, page);
  }
  for (const name of ['dist/manifest.webmanifest', 'dist/manifest.ko.webmanifest']) {
    const manifest = JSON.parse(await read(name));
    assert.equal(manifest.start_url, '.');
    assert.equal(manifest.scope, '.');
    for (const icon of manifest.icons) assert.match(icon.src, /^assets\//);
    for (const shortcut of manifest.shortcuts) assert.doesNotMatch(shortcut.url, /^\//);
  }
  const sw = await read('dist/service-worker.js');
  assert.match(sw, /stayinko-v19/);
  assert.match(sw, /registration\?\.scope/);
  assert.match(sw, /'\/base-path\.js'/);
  assert.match(sw, /scoped\('\/offline\.html'\)/);
  const css = await read('dist/style.css');
  assert.doesNotMatch(css, /url\('\/assets\//);
  const auth = await read('dist/auth.js');
  assert.match(auth, /fetch\(withBase\('\/auth-config\.json'\)/);
});
