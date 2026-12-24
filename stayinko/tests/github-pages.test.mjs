import assert from 'node:assert/strict';
import {access, readFile, readdir} from 'node:fs/promises';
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
    // base는 파서 단계에서 확정돼야 뒤의 상대 자산 경로가 하위 경로로 풀린다.
    assert.match(html, /document\.write\('<base href=/, page);
    assert.match(html, /href="style\.css\?v=26"/, page);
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
  assert.match(sw, /stayinko-v27/);
  assert.match(sw, /registration\?\.scope/);
  assert.match(sw, /'\/base-path\.js'/);
  assert.match(sw, /scoped\('\/offline\.html'\)/);
  const css = await read('dist/style.css');
  assert.doesNotMatch(css, /url\('\/assets\//);
  const auth = await read('dist/auth.js');
  assert.match(auth, /fetch\(withBase\('\/auth-config\.json'\)/);
  // SDK 스크립트는 MutationObserver 재작성 대상이 아니라 직접 기준 경로를 붙여야 한다.
  // 빠뜨리면 하위 경로 배포에서 404가 나 홈 최신 글이 불러와지지 않는다.
  assert.match(auth, /script\.src = withBase\('\/vendor\/supabase-[^']+\.js'\)/);
  assert.doesNotMatch(auth, /script\.src = '\//);
  const profile = await read('dist/member-profile.js');
  assert.match(profile, /new URL\(withBase\('\/profile\//);
});

test('every static page resolves assets under a subpath', async () => {
  // 홈·meetups만 고치고 하위 페이지(/community/, /login/ 등)를 빠뜨리면
  // 그 페이지들이 절대 경로(/style.css, /app.js)로 404가 나 빈 화면이 된다.
  const dist = new URL('../dist/', import.meta.url);
  const pages = [];
  const walk = async dir => {
    for (const entry of await readdir(dir, {withFileTypes: true})) {
      const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
      if (entry.isDirectory()) await walk(url);
      else if (entry.name.endsWith('.html')) pages.push(url);
    }
  };
  await walk(dist);
  assert.ok(pages.length > 20, `expected static pages, got ${pages.length}`);
  for (const page of pages) {
    const html = await readFile(page, 'utf8');
    const name = page.pathname.split('/dist/')[1];
    assert.doesNotMatch(html, /(?:href|src|action)="\/[^"]*"/, name);
    if (/(?:href|src)="(?:style\.css|app\.js|community-redirect\.js)/.test(html)) {
      assert.match(html, /__STAYINKO_BASE__/, name);
      assert.match(html, /document\.write\('<base href=/, name);
    }
  }
  const redirect = await read('dist/community-redirect.js');
  assert.match(redirect, /github\\\.io/);
  assert.match(redirect, /base \+ '\/community\/\?'/);
});
