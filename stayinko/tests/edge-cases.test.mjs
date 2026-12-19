import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {suggestEmailCorrection,passwordInputHint,safeReturnPath} from '../dist/auth.js';

const read = name => readFile(new URL('../dist/'+name,import.meta.url),'utf8');

test('이메일 오타 제안', () => {
  assert.equal(suggestEmailCorrection('a@gmial.com'),'a@gmail.com');
  assert.equal(suggestEmailCorrection('a@naver.con'),'a@naver.com');
  assert.equal(suggestEmailCorrection('a@gmal.com'),'a@gmail.com');
  assert.equal(suggestEmailCorrection('a@gmail.com'),null);
  assert.equal(suggestEmailCorrection('a@example.org'),null);
  assert.equal(suggestEmailCorrection('not-an-email'),null);
});

test('비밀번호 캡스락·한글 안내', () => {
  assert.match(passwordInputHint('abc',true),/Caps Lock/);
  assert.match(passwordInputHint('비밀번호1',false),/Korean characters/);
  assert.equal(passwordInputHint('abc123',false),null);
});

test('세션 만료 후 복귀 경로는 내부 경로만 허용', () => {
  assert.equal(safeReturnPath('/community/?cat=room'),'/community/?cat=room');
  assert.equal(safeReturnPath('//evil.example'),null);
  assert.equal(safeReturnPath('https://evil.example'),null);
  assert.equal(safeReturnPath('/login/?next=/my/'),null);
});

test('중복 제출 가드와 동시 수정 충돌', async () => {
  const app = await read('app.js');
  assert.match(app,/guardSubmit\(event\.target/);
  assert.match(app,/Your draft is saved on this device\. Log in to continue/);
  assert.match(app,/login\/\?next=/);
  const data = await read('community-data.js');
  assert.match(data,/request\.eq\('edited_at',existing\.edited_at\)/);
  assert.match(data,/changed on another device/);
  for (const name of ['direct-messages.js','listing-messages.js','help-reviews.js','content-reports.js']) {
    assert.match(await read(name),/disabled = true/,name);
  }
  const migration = await readFile(new URL(
    '../supabase/migrations/20261213050000_post_edit_conflict_guard.sql',import.meta.url),'utf8');
  assert.match(migration,/touch_community_post_edited_at/);
  assert.match(migration,/add column if not exists edited_at/);
});
