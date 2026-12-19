import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {enrichSharedPosts} from '../dist/community-data.js';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');

test('home board loads a trimmed post list', async () => {
  const app = await read('dist/app.js');
  const data = await read('dist/community-data.js');
  // 홈 기본 화면은 최근 50건, 보드 컬럼만 받는다.
  assert.match(app, /homeBoard \? \{limit:50,board:true\}/);
  assert.match(data, /select\(board \? boardColumns : '\*'\)/);
  const boardColumns = data.match(/const boardColumns = '([^']+)'/)[1].split(',');
  for (const column of ['id','subject','body','region','area','media','post_details','review_status','created_at'])
    assert.ok(boardColumns.includes(column), column);
  // 상세 전용 컬럼은 홈에서 받지 않는다.
  for (const column of ['recommendation','quote_id','moderation_hidden','edited_at','reviewed_at','room_reconfirmed_at'])
    assert.ok(!boardColumns.includes(column), column);
});

test('board enrichment signs only the cover image and skips other queries', async () => {
  const signedPaths = [];
  const remote = {
    user: {id: 'member-1'},
    bucket: {
      createSignedUrls: async paths => {
        signedPaths.push(...paths);
        return {data: paths.map(path => ({path, signedUrl: 'https://example.test/'+path}))};
      },
    },
    client: {rpc: () => { throw new Error('board mode must not call rpc'); },
             from: () => { throw new Error('board mode must not query tables'); }},
  };
  const rows = [
    {id: 'p1', media: [
      {type: 'video/mp4', path: 'a/v.mp4'},
      {type: 'image/jpeg', path: 'a/cover.jpg'},
      {type: 'image/jpeg', path: 'a/extra.jpg'},
    ]},
    {id: 'p2', media: [{type: 'image/png', path: 'b/cover.png'}]},
    {id: 'p3', media: []},
  ];
  await enrichSharedPosts(remote, rows, null, true);
  assert.deepEqual(signedPaths.sort(), ['a/cover.jpg', 'b/cover.png']);
  assert.equal(rows[0].media[1].src, 'https://example.test/a/cover.jpg');
  assert.equal(rows[0].media[2].src, undefined);
  // 비로그인 홈은 서명 요청 자체를 하지 않는다.
  signedPaths.length = 0;
  await enrichSharedPosts({...remote, user: null}, rows, null, true);
  assert.deepEqual(signedPaths, []);
});

test('listings load only for categories that show them', async () => {
  const app = await read('dist/app.js');
  assert.match(app, /!\['all','housing'\]\.includes\(normalizeCommunityCategory\(params\.get\('cat'\)\)\)\) return;/);
  // 카테고리를 전체·방으로 바꾸면 뒤늦게 불러온다.
  assert.match(app, /const needListings = \['all','housing'\]\.includes\(category\) && !listingsLoaded;/);
  assert.match(app, /needListings \? loadListings\(\)/);
});

test('badges and alert preview wait for idle, panel open loads at once', async () => {
  const app = await read('dist/app.js');
  const alerts = await read('dist/member-alerts.js');
  assert.match(app, /requestIdleCallback\(callback,\{timeout:2000\}\)/);
  assert.match(app, /whenIdle\(\(\) => import\('\.\/unread-badges\.js'\)/);
  assert.match(app, /alertPreview\.addEventListener\('toggle',loadAlerts,\{once:true\}\)/);
  assert.match(app, /if \(alertPage\) loadAlerts\(\);/);
  // 늦게 붙은 미리보기도 이미 열린 패널을 바로 채운다.
  assert.match(alerts, /if \(panel\.matches\(':popover-open'\)\) void loadPreview\(\);/);
});

test('static cache covers font and gif, headers cache assets and sdk', async () => {
  const sw = await read('dist/service-worker.js');
  const headers = await read('dist/_headers');
  assert.match(sw, /CACHE_VERSION = 'stayinko-v21'/);
  assert.match(sw, /webp\|gif\|woff2\?\|ttf/);
  assert.match(headers, /\/assets\/\*\n {2}Cache-Control: public, max-age=86400/);
  assert.match(headers, /\/vendor\/supabase-2\.119\.2\.js\n {2}Cache-Control: public, max-age=31536000, immutable/);
  // 인증 설정과 서비스워커는 계속 캐시하지 않는다.
  assert.match(headers, /\/auth-config\.json\n {2}Cache-Control: no-store/);
  assert.match(headers, /\/service-worker\.js\n {2}Cache-Control: no-cache/);
});

test('header and rail images decode off the critical path', async () => {
  for (const path of ['dist/index.html', 'dist/meetups/index.html']) {
    const html = await read(path);
    assert.match(html, /stayinko-wordmark\.jpg"[^>]*decoding="async"/, path);
    assert.match(html, /generated-stay\.webp"[^>]*loading="lazy" decoding="async"/, path);
  }
});
