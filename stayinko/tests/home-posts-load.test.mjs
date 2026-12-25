import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {enrichSharedPosts} from '../dist/community-data.js';

// Supabase 쿼리 빌더는 then만 있고 catch가 없다. 홈 보드 enrich가 빌더에
// .catch를 붙이면 TypeError로 홈 글 조회 전체가 "Could not load posts"가 된다.
test('home board enrich works with a then-only Supabase builder', async () => {
  const builder = {
    abortSignal() { return this; },
    then(resolve) { resolve({data:[{post_id:'p1',likes:3,liked:false}],error:null}); },
  };
  assert.equal(typeof builder.catch, 'undefined');
  const remote = {user:null, client:{rpc:() => builder}};
  const rows = [{id:'p1',media:[]}];
  await enrichSharedPosts(remote, rows, null, true);
  assert.equal(rows[0].likes, 3);
});

test('home board enrich survives a reactions failure', async () => {
  const builder = {
    abortSignal() { return this; },
    then(_resolve, reject) { reject(new Error('network')); },
  };
  const remote = {user:null, client:{rpc:() => builder}};
  const rows = [{id:'p1',media:[]}];
  await enrichSharedPosts(remote, rows, null, true);
  assert.equal(rows[0].id, 'p1');
});

test('community-data never calls .catch on a query builder', () => {
  const source = readFileSync(new URL('../dist/community-data.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /abortSignal\([^)]*\)\.catch/);
});

// 배포한 수정이 캐시에 막혀 안 닿으면 고친 버그가 그대로 보인다.
// 코드·스타일은 네트워크 먼저, 프리캐시는 HTTP 캐시를 건너뛴다.
test('service worker serves code network-first and precaches past HTTP cache', () => {
  const sw = readFileSync(new URL('../dist/service-worker.js', import.meta.url), 'utf8');
  assert.match(sw, /CACHE_VERSION = 'stayinko-v54'/);
  assert.match(sw, /new Request\(scoped\(url\),\{cache:'reload'\}\)/);
  assert.match(sw, /fetch\(request,\{cache:'no-cache'\}\)/);
  const app = readFileSync(new URL('../dist/app.js', import.meta.url), 'utf8');
  assert.match(app, /updateViaCache:'none'/);
  assert.match(app, /console\.error\('Could not load posts\.',error\)/);
  const home = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  assert.ok(home.includes('app.js?v=43'));
});
