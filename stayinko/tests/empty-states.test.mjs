import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');

test('home, boards and My empty states guide to a next action', async () => {
  const app = await read('dist/app.js');
  // 로그인 여부로 다음 행동이 갈린다: 비로그인은 가입·로그인, 로그인은 글쓰기.
  assert.match(app, /signedIn === false[\s\S]*?\/signup\/[\s\S]*?\/login\//);
  assert.match(app, /checkSignedIn/);
  for (const text of [
    'No public posts yet.', 'No rooms here yet.', 'No room requests yet.',
    'No questions yet.', 'No memories yet.', 'No free talk yet.', 'No results for this search.',
    'No room posts yet.', 'No community posts yet.', 'No saved posts yet.',
    'Post a room', 'Ask for help', 'Share a memory', 'Clear search',
  ]) assert.ok(app.includes(text), text);
  // 방 글 빈 상태에는 증빙 확인 안내가 한 줄 들어간다.
  assert.match(app, /evidenceNote = 'Room posts are checked against private evidence/);
  assert.ok((app.match(/evidenceNote/g) || []).length >= 3);
  // 불러오기 실패는 빈 상태와 구분해 다시 시도를 보여준다.
  assert.match(app, /communityLoadFailure[\s\S]*?data-retry-load/);
});

test('search, messages, alerts and reviews empty states guide onwards', async () => {
  const search = await read('dist/explore-search.js');
  const messages = await read('dist/direct-messages.js');
  const alerts = await read('dist/member-alerts.js');
  const reviews = await read('dist/help-reviews.js');
  assert.match(search, /No results for this search\./);
  assert.match(search, /Results unavailable\./);
  assert.match(search, /No members found\./);
  assert.match(messages, /No conversations yet\./);
  assert.match(messages, /never pay in advance/);
  assert.match(messages, /location\.replace\(withBase\('\/login\/\?next='\)\+encodeURIComponent\(location\.pathname/);
  assert.match(alerts, /No notifications yet\./);
  assert.match(alerts, /location\.replace\(withBase\('\/login\/\?next='\)\+encodeURIComponent\(location\.pathname/);
  // 알림 불러오기 실패 문구는 빈 상태와 다르다.
  assert.match(alerts, /Could not load your notifications/);
  assert.match(reviews, /No reviews yet\./);
  assert.match(reviews, /Offer help/);
});

test('new empty-state strings have Korean pairs and mobile-safe styles', async () => {
  const language = await read('dist/language.js');
  const css = await read('dist/style.css');
  for (const phrase of [
    'No rooms here yet.', 'Post a room', 'Browse rooms', 'Clear search',
    'No conversations yet.', 'No notifications yet.', 'No members found.',
    'Room posts are checked against private evidence documents before they go public.',
    'Log in to see your messages.', 'Log in to see your notifications.',
  ]) assert.ok(language.includes(`"${phrase}":`), phrase);
  assert.match(css, /\.empty-state\{[^}]*background:var\(--surface\)/);
  assert.match(css, /\.empty-actions\{[^}]*flex-wrap:wrap/);
  assert.match(css, /\.empty-actions \.button\{[^}]*max-width:100%/);
});
