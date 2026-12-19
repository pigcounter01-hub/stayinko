import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {
  DRAFT_STORAGE_KEY, DRAFT_TTL_MS, applyDraftFields, collectDraftFields,
  createDraftStore, draftOwner, draftScope,
} from '../dist/composer-drafts.js';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');

function fakeStorage() {
  const map = new Map();
  return {
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, value),
    removeItem: key => map.delete(key),
    map,
  };
}

const field = (name, type, value, extra = {}) => ({name, type, value, ...extra});

test('drafts collect text fields but never files, consent or contact fields', () => {
  const form = {dataset: {postKind: 'room'}, elements: [
    field('neighborhood', 'text', 'Sinchon'),
    field('rent', 'number', '500000'),
    field('furnished', 'checkbox', 'on', {checked: true}),
    field('roomEvidence', 'file', '', {files: [{name: 'lease.pdf'}]}),
    field('media', 'file', '', {files: [{name: 'room.jpg'}]}),
    field('roomEvidenceConsent', 'checkbox', 'on', {checked: true}),
    field('replaceAttachments', 'checkbox', 'on', {checked: true}),
    field('email', 'email', 'a@example.com'),
    field('password', 'password', 'secret'),
    field('category', 'hidden', 'Places to stay'),
  ]};
  const {fields, hadFiles} = collectDraftFields(form);
  assert.deepEqual(fields, {neighborhood: 'Sinchon', rent: '500000', furnished: true});
  assert.equal(hadFiles, true);
  const stored = JSON.stringify(fields);
  for (const forbidden of ['lease.pdf', 'room.jpg', 'a@example.com', 'secret']) {
    assert.ok(!stored.includes(forbidden), forbidden);
  }
});

test('drafts restore values into matching fields only', () => {
  const elements = [
    field('subject', 'text', ''),
    field('furnished', 'checkbox', 'on', {checked: false}),
    field('roomEvidenceConsent', 'checkbox', 'on', {checked: false}),
    field('roomEvidence', 'file', '', {files: []}),
  ];
  applyDraftFields({elements}, {
    subject: 'Bright studio', furnished: true, roomEvidenceConsent: true,
  });
  assert.equal(elements[0].value, 'Bright studio');
  assert.equal(elements[1].checked, true);
  // 동의는 복원하지 않는다. 증빙을 다시 첨부하며 직접 동의해야 한다.
  assert.equal(elements[2].checked, false);
});

test('drafts are separated by account and guest drafts can be claimed after login', () => {
  const storage = fakeStorage();
  let now = 1_000_000;
  const store = createDraftStore(storage, () => now);
  const scope = draftScope({dataset: {postKind: 'room'}});
  store.save(draftOwner('user-a'), scope, {subject: 'A draft'}, false);
  assert.equal(store.find(draftOwner('user-a'), scope).draft.fields.subject, 'A draft');
  // 다른 계정과 비로그인 상태에서는 보이지 않는다.
  assert.equal(store.find(draftOwner('user-b'), scope), null);
  assert.equal(store.find(draftOwner(null), scope), null);
  // 비로그인 임시저장은 로그인 뒤 이어받을 후보로만 보인다.
  store.save(draftOwner(null), 'request', {subject: 'Guest draft'}, true);
  const claimed = store.find(draftOwner('user-b'), 'request');
  assert.equal(claimed.fromGuest, true);
  assert.equal(claimed.draft.fields.subject, 'Guest draft');
  // 계정 임시저장이 있으면 비로그인 것을 대신 보여주지 않는다.
  store.save(draftOwner('user-b'), 'request', {subject: 'B draft'}, false);
  assert.equal(store.find(draftOwner('user-b'), 'request').fromGuest, false);
  // 버리기·게시 성공 시 지운다.
  store.remove(draftOwner('user-a'), scope);
  assert.equal(store.find(draftOwner('user-a'), scope), null);
});

test('drafts expire after 7 days and edit drafts are scoped per post', () => {
  const storage = fakeStorage();
  let now = 1_000_000;
  const store = createDraftStore(storage, () => now);
  store.save('guest', 'general', {subject: 'Old'}, false);
  now += DRAFT_TTL_MS + 1;
  assert.equal(store.find('guest', 'general'), null);
  assert.equal(storage.map.has(DRAFT_STORAGE_KEY), false);
  assert.equal(draftScope({dataset: {postKind: 'room', id: 'post-1'}}), 'room:edit:post-1');
  assert.equal(draftScope({dataset: {board: 'community', quoteId: 'post-2'}}),
    'community:quote:post-2');
});

test('composer wires draft mount, publish clear and Korean pairs', async () => {
  const app = await read('dist/app.js');
  const language = await read('dist/language.js');
  const css = await read('dist/style.css');
  assert.match(app, /module\.mountComposerDraft\(form,\{owner:module\.draftOwner\(currentUserId\),t,language\}\)/);
  assert.match(app, /currentUserId = data\?\.session\?\.user\?\.id \|\| null/);
  // 종류 선택 후 글쓰기와 수정·인용 자동 열기 모두에서 임시저장을 연결한다.
  assert.equal(app.match(/mountComposerDraftForm\(/g).length, 4);
  // 게시 성공 시에만 지운다 (공유 글·로컬 글 두 경로).
  assert.equal(app.match(/composerDraft\?\.clear\(\)/g).length, 2);
  for (const phrase of [
    'You have an unsaved draft.', 'Restore draft', 'Discard draft',
    'Drafts are saved on this device for 7 days.',
    'Photos and evidence documents are not saved in drafts. Please attach them again.',
    'Draft saved on this device.', 'Draft could not be saved on this device.',
    'Draft restored.', 'Draft discarded.',
  ]) assert.ok(language.includes(`"${phrase}":`), phrase);
  // 블루 전문형 토큰과 모바일 줄바꿈.
  assert.match(css, /\.draft-banner\{[^}]*background:var\(--badge-bg\)[^}]*color:var\(--badge-text\)/);
  assert.match(css, /\.draft-actions\{display:flex;flex-wrap:wrap/);
});
