import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');
const migration = 'supabase/migrations/20261213034000_operator_queue_summary.sql';

test('operator dashboard shows queue cards with links and distinct states', async () => {
  const dashboard = await read('dist/operator-dashboard.js');
  const language = await read('dist/language.js');
  const css = await read('dist/style.css');
  assert.match(dashboard, /rpc\('operator_queue_summary'\)/);
  for (const href of ['room-reviews','reports','reviews','deletions']) {
    assert.ok(dashboard.includes(`/operator/?queue=${href}`), href);
  }
  // 대기 0건과 불러오기 실패를 구분한다.
  assert.match(dashboard, /count > 0 \? queue\.waiting : queue\.empty/);
  assert.match(dashboard, /Could not load work queues/);
  assert.match(dashboard, /priority_reports/);
  // 새 문구는 영어·한국어 쌍으로 있다.
  for (const phrase of ['Work queues','Room evidence reviews','Priority reports',
    'No reports are waiting.','Could not load work queues. Please try again.']) {
    assert.ok(language.includes(`"${phrase}":`), phrase);
  }
  // 블루 테마 토큰과 모바일 2열 가드.
  assert.match(css, /\.operator-stat-label span[^{]*\{[^}]*var\(--badge-bg\)/);
  assert.match(css, /@media\(max-width:760px\)\{[\s\S]*?\.operator-stat-grid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}/);
});

async function baseDb() {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key,email text);
    create function auth.uid() returns uuid language sql stable
    as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
    grant usage on schema auth to authenticated,anon;
  `);
  return db;
}

test('queue summary counts match each queue and rejects non-operators', async () => {
  const db = await baseDb();
  const operator = '11111111-1111-4111-8111-111111111111';
  const member = '22222222-2222-4222-8222-222222222222';
  try {
    await db.exec(`
      create schema stayinko_private;
      create table stayinko_private.help_operators(
        user_id uuid primary key references auth.users(id));
      create table public.community_posts(
        id uuid primary key default gen_random_uuid(),
        review_status text not null default 'approved');
      create table stayinko_private.room_post_review_documents(
        post_id uuid primary key,path text,deleted_at timestamptz);
      create table stayinko_private.content_reports(
        id uuid primary key default gen_random_uuid(),
        reason text not null,decision text not null default 'pending',
        original jsonb not null default '{}');
      create table public.housing_listings(
        id uuid primary key default gen_random_uuid(),
        reviewed_at timestamptz,moderation_hidden boolean not null default false);
      create table stayinko_private.listing_review_documents(
        listing_id uuid primary key,path text,review_note text);
      create table stayinko_private.account_deletion_requests(
        member_id uuid primary key,requested_at timestamptz not null default now());
      insert into auth.users(id) values ('${operator}'),('${member}');
      insert into stayinko_private.help_operators values ('${operator}');
      -- 방 글: 대기 2건(삭제된 증빙 1건과 승인 1건은 제외)
      insert into public.community_posts(id,review_status) values
        ('a0000000-0000-4000-8000-000000000001','pending'),
        ('a0000000-0000-4000-8000-000000000002','pending'),
        ('a0000000-0000-4000-8000-000000000003','pending'),
        ('a0000000-0000-4000-8000-000000000004','approved');
      insert into stayinko_private.room_post_review_documents(post_id,path,deleted_at) values
        ('a0000000-0000-4000-8000-000000000001','u/a.pdf',null),
        ('a0000000-0000-4000-8000-000000000002','u/b.pdf',null),
        ('a0000000-0000-4000-8000-000000000003',null,now()),
        ('a0000000-0000-4000-8000-000000000004','u/d.pdf',null);
      -- 신고: 대기 3건 중 우선 2건(허위 방 글, 방 글 허위 정보), 처리 완료 제외
      insert into stayinko_private.content_reports(reason,decision,original) values
        ('fake_room','pending','{}'),
        ('misleading','pending','{"post_details":{"kind":"room"}}'),
        ('spam','pending','{}'),
        ('prepayment','hidden','{}');
      -- 매물: 검수 대기 1건(보완 요청·승인·숨김 제외)
      insert into public.housing_listings(id,reviewed_at,moderation_hidden) values
        ('b0000000-0000-4000-8000-000000000001',null,false),
        ('b0000000-0000-4000-8000-000000000002',null,false),
        ('b0000000-0000-4000-8000-000000000003',now(),false),
        ('b0000000-0000-4000-8000-000000000004',null,true);
      insert into stayinko_private.listing_review_documents(listing_id,path,review_note) values
        ('b0000000-0000-4000-8000-000000000001','u/1.pdf',null),
        ('b0000000-0000-4000-8000-000000000002','u/2.pdf','보완해 주세요'),
        ('b0000000-0000-4000-8000-000000000003','u/3.pdf',null),
        ('b0000000-0000-4000-8000-000000000004','u/4.pdf',null);
      insert into stayinko_private.account_deletion_requests(member_id)
        values ('${member}');
    `);
    const sql = await read(migration);
    await db.exec(sql);
    await db.exec(sql); // 멱등: 두 번 적용해도 깨지지 않는다.
    await db.exec(`set request.jwt.claim.sub = '${operator}'`);
    const {rows} = await db.query('select * from public.operator_queue_summary()');
    assert.deepEqual(rows, [{
      room_reviews:2,reports:3,priority_reports:2,
      housing_reviews:1,deletion_requests:1,
    }]);
    await db.exec(`set request.jwt.claim.sub = '${member}'`);
    await assert.rejects(
      db.query('select * from public.operator_queue_summary()'), /Access denied/);
    await db.exec(`set request.jwt.claim.sub = ''`);
    await assert.rejects(
      db.query('select * from public.operator_queue_summary()'), /Access denied/);
  } finally {
    await db.close();
  }
});

test('queue summary applies when queue tables are missing', async () => {
  const db = await baseDb();
  const operator = '11111111-1111-4111-8111-111111111111';
  try {
    await db.exec(`
      insert into auth.users(id) values ('${operator}');
    `);
    const sql = await read(migration);
    await db.exec(sql);
    await db.exec(sql);
    await db.exec(`
      insert into stayinko_private.help_operators values ('${operator}');
      set request.jwt.claim.sub = '${operator}';
    `);
    const {rows} = await db.query('select * from public.operator_queue_summary()');
    assert.deepEqual(rows, [{
      room_reviews:0,reports:0,priority_reports:0,
      housing_reviews:0,deletion_requests:0,
    }]);
  } finally {
    await db.close();
  }
});
