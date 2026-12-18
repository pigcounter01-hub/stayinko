import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {blockedPublicContent} from '../dist/community-layout.js';

test('contact and advance-payment solicitation are blocked with common bypasses', () => {
  const contact = [
    '010-1234-5678', '010 - 1234 - 5678', '０１０-１２３４-５６７８',
    '공일공 일이삼사 오육칠팔', '010_1234_5678', '(010)1234-5678',
    '0 1 0 1 2 3 4 5 6 7 8', '+82 10-1234-5678', '+1 415 555 2671',
    'mail me at a@example.com', 'a at gmail dot com', 'a(at)gmail.com',
    'kakao id: abc', '카톡 아이디 abc', '카톡abc123', '카톡으로 연락주세요',
    'telegram @abc', '텔레그램으로 문의하세요', 'line id abc', '인스타 abc123',
    'https://open.kakao.com/o/abc', 'https://example.com/room',
    'www.example.com', 'example.com/room', 'bit.ly/abc',
  ];
  for (const text of contact) assert.equal(blockedPublicContent(text), 'contact', text);
  const prepayment = [
    '선입금 해주세요', '계약금 먼저 보내주세요', '보증금 먼저 입금해주세요',
    '계좌번호 알려줄게요 입금하세요', 'send the deposit first',
    'pay in advance', 'advance payment required',
  ];
  for (const text of prepayment) assert.equal(blockedPublicContent(text), 'prepayment', text);
});

test('ordinary posts and safety warnings are not blocked', () => {
  const allowed = [
    '월세 500000원 보증금 5000000원', '입주 가능일 2026-12-19',
    '선입금을 요구하는 사람은 신고하세요', '선입금 하지 마세요',
    'Never send a deposit before seeing the room and signing a contract.',
    '카카오톡 사용법을 알려주세요', '인스타그램 맛집 추천해요',
    'deposit is 5000000 won, rent 500000', 'meet at 3.30 pm',
  ];
  for (const text of allowed) assert.equal(blockedPublicContent(text), null, text);
});

test('user text reaches HTML only through escape or textContent', async () => {
  const app = await readFile(new URL('../dist/app.js', import.meta.url), 'utf8');
  // 공용 헬퍼가 인자를 escape한다.
  assert.match(app, /const link = \(href, label, type = ''\) => `<a class="button \$\{escape\(type\)\}" href="\$\{escape\(href\)\}">\$\{escape\(label\)\}<\/a>`;/);
  assert.match(app, /<h2>\$\{escape\(heading\)\}<\/h2>/);
  assert.match(app, />\$\{escape\(label\)\}<\/option>/);
  // 미디어 src는 자산·서명 https·blob만 허용한다.
  assert.match(app, /const safeSrc = typeof file\.src === 'string'/);
  assert.doesNotMatch(app, /file\.src\.startsWith\('\/assets\/'\) \|\| file\.path/);
  // 글 종류는 알려진 값만 편집기에 들어간다.
  assert.match(app, /if \(!Object\.hasOwn\(postTypes,kind\)\) kind = 'general';/);
});

test('migration guards every public text surface and forces the evidence bucket private', async () => {
  const sql = await readFile(
    new URL('../supabase/migrations/20261213039000_security_contact_guard.sql', import.meta.url),
    'utf8',
  );
  for (const table of ['community_replies', 'member_direct_messages', 'listing_messages',
    'help_reviews', 'member_profiles', 'housing_listings']) {
    assert.match(sql, new RegExp(`'${table}'`));
  }
  assert.match(sql, /on conflict \(id\) do update\s+set public = false/);
  assert.match(sql, /drop policy if exists "Owners and operators read housing evidence"/);
  assert.match(sql, /can_read_housing_document\(name\)/);
});
