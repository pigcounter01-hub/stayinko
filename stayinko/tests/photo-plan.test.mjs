import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = name => readFileSync(new URL('../dist/'+name,import.meta.url),'utf8');
test('home board enrich loads author nickname and reply count safely',()=>{
  const data = read('community-data.js');
  assert.match(data,/member_profiles.*nickname,city/s);
  assert.match(data,/community_replies.*post_id/s);
  assert.match(data,/row\.replyCount/);
  assert.doesNotMatch(data,/pathname\.replace.*'\/community'/);
});
test('home load retries with a simple query instead of failing',()=>{
  assert.match(read('community-data.js'),/가장 단순한/);
});
test('board row is a feed card with kind, author, place and actions',()=>{
  const app = read('app.js');
  assert.match(app,/board-row-head/);
  assert.ok(app.includes('escape(t(badge))'));
  assert.match(app,/board-row-place/);
  assert.match(app,/data-post-action="share" data-id="\$\{id\}"[^>]*>.*t\('Share'\)/s);
  assert.match(app,/create-plus-label/);
});
