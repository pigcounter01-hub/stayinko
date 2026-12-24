import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');

// 2026-12-18 전수 점검에서 찾은 죽은 진입점·미선언 참조가 다시 생기지 않게 막는다.
test('app.js has no undeclared reservations mount', async () => {
  const app = await read('dist/app.js');
  assert.equal(app.includes('if (reservations)'), false);
  assert.equal(app.includes('listing-reservations.js'), false);
});

test('dead module entry points stay removed', async () => {
  const app = await read('dist/app.js');
  const operator = await read('dist/help-operator.js');
  for (const dead of ['friend-invites.js', 'operator-demo.js', 'demo=1', "href=\"/invite/\""]) {
    assert.equal(app.includes(dead), false, dead);
  }
  assert.match(app, /'\/invite': comingSoon/);
  for (const dead of ['operator-members.js', 'brand-partnerships.js', 'operator-activity.js', 'operator-errors.js', '브랜드 협업', 'demo=1']) {
    assert.equal(operator.includes(dead), false, dead);
  }
});

test('legacy aliases redirect to the community board', async () => {
  const app = await read('dist/app.js');
  for (const alias of ["'/help':'/community/?cat=question'", "'/housing':'/community/?cat=housing'", "'/write':'/community/?cat=question&compose=1'", "'/search':'/community/?cat=housing'"]) {
    assert.equal(app.includes(alias), true, alias);
  }
});

test('alerts do not link into excluded meetups or reservations', async () => {
  const alerts = await read('dist/member-alerts.js');
  assert.equal(alerts.includes('/meetups/'), false);
  assert.equal(alerts.includes('/reservations/'), false);
  const index = await read('dist/index.html');
  assert.equal(index.includes('href="/meetups/"'), false);
  assert.equal(index.includes('reservation updates'), false);
});
