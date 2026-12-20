import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');

test('interactive touch targets are at least 44px', async () => {
  const css = await read('dist/style.css');
  for (const pattern of [
    /\.button\.small\{[^}]*min-height:44px/,
    /button\.chip,a\.chip,label\.chip\{min-height:44px/,
    /\.post-more summary\{[^}]*height:44px/,
    /\.post-more-menu a,\.post-more-menu button\{[^}]*min-height:44px/,
    /\.quiet-link\{[^}]*min-height:44px/,
    /\.home-page \.home-auth-link\{[^}]*min-height:44px/,
    /\.password-toggle\{[^}]*min-height:44px/,
    /\.post-translation button\{[^}]*min-height:44px/,
    /\[data-profile-interests\] label \{[^}]*min-height: 44px/,
    /\.account-links a,\.auth-reset-link a\{[^}]*min-height:44px/,
    /\.header-icon\{[^}]*width:44px;height:44px/,
    /\.post-actions \.post-icon\{[^}]*min-width:44px;min-height:44px/,
  ]) assert.match(css, pattern);
  // 옛 웜 색 포커스 윤곽이 남아 있지 않다.
  assert.ok(!css.includes('#8a4b27'));
  assert.match(css, /:focus-visible\{outline:2px solid var\(--primary\)/);
});

test('post media has meaningful alternative text with Korean pairs', async () => {
  const app = await read('dist/app.js');
  const language = await read('dist/language.js');
  assert.match(app, /alt="\$\{t\('Post photo'\)\} \$\{index\+1\}"/);
  assert.match(app, /aria-label="\$\{t\('Post video'\)\} \$\{index\+1\}"/);
  assert.ok(!app.includes('alt="${escape(file.name)}"'));
  for (const phrase of ['Post photo', 'Post video', 'Close composer']) {
    assert.ok(language.includes(`"${phrase}":`), phrase);
  }
});

test('dialogs move focus in and return it to the opener', async () => {
  const app = await read('dist/app.js');
  const reports = await read('dist/content-reports.js');
  assert.match(app, /function openDialog\(dialog, opener\)/);
  assert.match(app, /dialogOpeners\.set\(dialog, opener \|\| document\.activeElement\)/);
  assert.match(app, /content\.addEventListener\('close'/);
  assert.match(app, /opener\?\.isConnected\) opener\.focus\(\)/);
  // 종류 선택에서 글쓰기로 넘어갈 때도 포커스 복귀 대상이 남는다.
  assert.match(app, /openDialog\(holder\.querySelector\('dialog'\), content\.querySelector\('\[data-open-composer\]'\)\)/);
  assert.match(reports, /const opener = document\.activeElement/);
  assert.match(reports, /opener\?\.isConnected\) opener\.focus\(\)/);
  assert.match(reports, /reason\.focus\(\)/);
});

test('header popover buttons announce a popup', async () => {
  for (const page of ['dist/index.html', 'dist/meetups/index.html']) {
    const html = await read(page);
    assert.match(html, /popovertarget="notifications-panel" aria-haspopup="true" aria-label="Notifications"/);
    assert.match(html, /popovertarget="menu-panel" aria-haspopup="true" aria-label="Open menu"/);
    assert.match(html, /class="skip-link" href="#content"/);
  }
});

test('form control borders and placeholder meet contrast floors', async () => {
  const css = await read('dist/style.css');
  // --control-border #7A6A56: 흰 배경 5.22:1, 아이보리 배경 4.92:1 (비텍스트 3:1 이상)
  assert.match(css, /--control-border:#7A6A56/);
  assert.match(css, /\.form input,\.form select,\.form textarea[^{]*\{[^}]*border:1px solid var\(--control-border\)/);
  assert.match(css, /::placeholder\{color:var\(--muted\);opacity:1\}/);
  assert.match(css, /\.operator-top \.button\{min-height:44px/);
  assert.match(css, /\.community-photo-card \.post-icon\{width:44px;height:44px;min-width:44px;min-height:44px/);
  assert.ok(!/font-size:\.5[0-9]rem|font-size:\.6[0-4]rem/.test(css));
});

test('route titles and load-more focus are announced', async () => {
  const app = await read('dist/app.js');
  const language = await read('dist/language.js');
  assert.match(app, /const routeTitles = \{/);
  assert.match(app, /document\.title = routeTitle \? `\$\{t\(routeTitle\)\} · StayInKo`/);
  assert.match(app, /function restoreLoadMoreFocus\(kind\)/);
  assert.match(app, /status\.setAttribute\('role','status'\)/);
  assert.ok((app.match(/restoreLoadMoreFocus\(kind\)/g) || []).length >= 5);
  for (const phrase of ['No more posts to load.', 'Operator dashboard', 'Room details']) {
    assert.ok(language.includes(`'${phrase}':`), phrase);
  }
});
