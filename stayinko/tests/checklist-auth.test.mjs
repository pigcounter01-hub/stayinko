import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const read = name => readFile(new URL('../dist/'+name,import.meta.url),'utf8');

test('가입·인증 체크리스트 문구와 약한 비밀번호 차단', async () => {
  const auth = await read('auth.js');
  assert.match(auth,/already have an account with this email, log in or reset/);
  assert.match(auth,/spam folder/);
  assert.match(auth,/password\.length < 8.*A-Za-z.*0-9/s);
  assert.match(auth,/Please accept the terms and privacy policy/);
  assert.match(auth,/Resend confirmation email/);
  assert.match(auth,/Confirm your email before signing in/);
  assert.match(auth,/over_request_rate_limit/);
  assert.match(auth,/persistSession:true/);
});

test('로그아웃 후 보호 화면은 로그인으로 이동', async () => {
  for (const name of ['member-alerts.js','direct-messages.js','listing-messages.js']) {
    assert.match(await read(name),/location\.replace\(withBase\('\/login\/\?next='\)\+encodeURIComponent\(location\.pathname/,name);
  }
  assert.match(await read('app.js'),/pageshow[\s\S]*event\.persisted[\s\S]*location\.reload/);
});

test('알림 클릭 시 읽음 처리 후 이동, 권한 거부 안내', async () => {
  const alerts = await read('member-alerts.js');
  assert.match(alerts,/update\(\{read_at:new Date\(\)\.toISOString\(\)\}\)/);
  assert.match(alerts,/\.is\('read_at',null\)/);
  assert.match(alerts,/Notification\.permission === 'denied'/);
  assert.match(alerts,/Browser notifications are off/);
});

test('프로필 사진 오류와 오프라인 저장 안내', async () => {
  const profile = await read('member-profile.js');
  assert.match(profile,/photo format is not supported/);
  assert.match(profile,/photo is too large/);
  assert.match(profile,/current photo was kept/);
  assert.match(profile,/You are offline\. Nothing was saved/);
  assert.match(profile,/This nickname is already taken/);
});
