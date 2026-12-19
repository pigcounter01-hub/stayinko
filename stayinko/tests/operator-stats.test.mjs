import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {oldRoomPost} from '../dist/community-layout.js';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');
const migration = 'supabase/migrations/20261213055000_operator_stats.sql';

test('operator dashboard shows recent activity stats', async () => {
  const dashboard = await read('dist/operator-dashboard.js');
  const language = await read('dist/language.js');
  assert.match(dashboard, /rpc\('operator_stats'\)/);
  for (const key of ['signups_7d','room_posts_30d','help_posts_7d',
    'community_posts_30d','reports_7d','evidence_pending']) {
    assert.ok(dashboard.includes(key), key);
  }
  for (const phrase of ['Recent activity','New members','Evidence waiting',
    'Last 7 days','Last 30 days']) {
    assert.ok(language.includes(`"${phrase}":`) || language.includes(`'${phrase}':`), phrase);
  }
});

test('old room post notice avoids reconfirmation overlap', () => {
  const now = Date.parse('2026-12-19T00:00:00Z');
  const base = {post_details:{kind:'room',status:'available'},
    review_status:'approved',
    created_at:'2026-09-01T00:00:00Z',
    room_reconfirmed_at:'2026-12-18T00:00:00Z'};
  assert.equal(oldRoomPost(base,now).ageDays,109);
  // 재확인 기한이 지났거나 임박하면 재확인 안내만 보여준다.
  assert.equal(oldRoomPost({...base,room_reconfirmed_at:'2026-11-01T00:00:00Z'},now),null);
  assert.equal(oldRoomPost({...base,room_reconfirmed_at:'2026-12-07T00:00:00Z'},now),null);
  // 마감된 글, 최근 글, 도움 글은 대상이 아니다.
  assert.equal(oldRoomPost({...base,post_details:{kind:'room',status:'taken'}},now),null);
  assert.equal(oldRoomPost({...base,created_at:'2026-12-01T00:00:00Z'},now),null);
  assert.equal(oldRoomPost({...base,post_details:{kind:'request'}},now),null);
});

test('operator stats counts windows and rejects non-operators', async () => {
  const db = new PGlite();
  const operator = '11111111-1111-4111-8111-111111111111';
  const member = '22222222-2222-4222-8222-222222222222';
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key,created_at timestamptz default now());
      create function auth.uid() returns uuid language sql stable
      as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
      grant usage on schema auth to authenticated,anon;
      insert into auth.users(id,created_at) values
        ('${operator}',now()-interval '1 day'),
        ('${member}',now()-interval '20 days'),
        (gen_random_uuid(),now()-interval '60 days');
      create schema stayinko_private;
      create table stayinko_private.help_operators(user_id uuid primary key);
      insert into stayinko_private.help_operators values ('${operator}');
      create table public.community_posts(
        id uuid primary key default gen_random_uuid(),
        post_details jsonb not null default '{}',
        review_status text not null default 'approved',
        created_at timestamptz not null default now());
      insert into public.community_posts(post_details,review_status,created_at) values
        ('{"kind":"room"}','pending',now()-interval '2 days'),
        ('{"kind":"looking"}','approved',now()-interval '10 days'),
        ('{"kind":"request"}','approved',now()-interval '3 days'),
        ('{"kind":"general"}','approved',now()-interval '40 days');
      create table stayinko_private.room_post_review_documents(
        post_id uuid primary key,path text,deleted_at timestamptz);
      insert into stayinko_private.room_post_review_documents
        select id,'evidence/a.png',null from public.community_posts
         where review_status='pending';
      create table stayinko_private.content_reports(
        id uuid primary key default gen_random_uuid(),
        created_at timestamptz not null default now());
      insert into stayinko_private.content_reports(created_at) values
        (now()-interval '1 day'),(now()-interval '15 days');
    `);
    await db.exec(await read(migration));
    await db.query(`select set_config('request.jwt.claim.sub','${operator}',false)`);
    const {rows} = await db.query('select * from public.operator_stats()');
    assert.deepEqual(rows[0],{
      signups_7d:1,signups_30d:2,
      room_posts_7d:1,room_posts_30d:2,
      help_posts_7d:1,help_posts_30d:1,
      community_posts_7d:0,community_posts_30d:0,
      reports_7d:1,reports_30d:2,
      evidence_pending:1,
    });
    await db.query(`select set_config('request.jwt.claim.sub','${member}',false)`);
    await assert.rejects(db.query('select * from public.operator_stats()'),
      /Access denied/);
  } finally {
    await db.close();
  }
});
