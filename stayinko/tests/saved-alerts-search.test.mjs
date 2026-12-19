import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');

test('saved posts show state, sort and explicit unsave', async () => {
  const app = await read('dist/app.js');
  const data = await read('dist/community-data.js');
  assert.match(app, /data-saved-sort/);
  assert.match(app, /'recentSaved','oldestSaved','newestPost'|recentSaved.*oldestSaved.*newestPost/s);
  assert.match(app, /Remove from saved/);
  assert.match(app, /No longer available/);
  assert.match(app, /Hidden by operator/);
  assert.match(app, /Reconfirmation pending/);
  assert.match(data, /from\('saved_community_posts'\)\.select\('post_id,saved_at'\)/);
  assert.match(data, /unavailable:true/);
});

test('alert preferences include messages and refresh badges', async () => {
  const alerts = await read('dist/member-alerts.js');
  assert.match(alerts, /\['message','post_like','post_reply','member_follow','help_review'\]/);
  assert.match(alerts, /Preference saved\.'\);\s*\n\s*await refreshUnreadBadges\(client\)/);
});

test('search suggestions are static and store nothing', async () => {
  const app = await read('dist/app.js');
  assert.match(app, /function searchSuggestions\(\)/);
  for (const term of ['Sinchon','Hongdae','Gangnam','Hospital','Translation']) {
    assert.equal(app.includes(`'${term}'`), true, term);
  }
  const block = app.slice(app.indexOf('function searchSuggestions'),
    app.indexOf('function discoveryForm'));
  assert.equal(/localStorage|sessionStorage|save\(/.test(block), false);
});

test('new strings have Korean translations', async () => {
  const language = await read('dist/language.js');
  for (const english of ['Sort saved posts','Recently saved','Remove from saved',
    'No longer available','Popular searches','Sinchon','Hongdae']) {
    assert.equal(language.includes(`"${english}"`), true, english);
  }
});

test('migration restores activity alerts and enforces mutes', async () => {
  const db = new PGlite();
  const author = '11111111-1111-4111-8111-111111111111';
  const actor = '22222222-2222-4222-8222-222222222222';
  const post = '33333333-3333-4333-8333-333333333333';
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable
        as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
      create schema stayinko_private;
      create table public.member_alerts(
        id bigint generated always as identity primary key,
        recipient_id uuid not null, kind text not null,
        target_id uuid, title text, read_at timestamptz,
        created_at timestamptz not null default now());
      create table public.member_alert_mutes(
        member_id uuid not null default auth.uid(), kind text not null,
        primary key(member_id,kind));
      create table public.member_blocks(
        blocker_id uuid not null, blocked_id uuid not null,
        primary key(blocker_id,blocked_id));
      create table public.community_posts(
        id uuid primary key, author_id uuid not null, subject text,
        moderation_hidden boolean not null default false);
      create table public.community_replies(
        id uuid primary key, post_id uuid not null, author_id uuid not null,
        parent_id uuid, body text);
      create table stayinko_private.community_likes(
        post_id uuid not null, user_id uuid not null,
        primary key(post_id,user_id));
      create table public.member_follows(
        follower_id uuid not null, followed_id uuid not null,
        primary key(follower_id,followed_id));
      insert into auth.users values('${author}'),('${actor}');
      insert into public.community_posts values('${post}','${author}','Room',false);
    `);
    const sql = await read('supabase/migrations/20261213042000_activity_alerts_and_mutes.sql');
    await db.exec(sql);
    await db.exec(sql); // 멱등: 두 번 적용해도 된다

    // 좋아요·댓글·팔로우 알림 생성
    await db.exec(`
      insert into stayinko_private.community_likes values('${post}','${actor}');
      insert into public.community_replies values(
        '44444444-4444-4444-8444-444444444444','${post}','${actor}',null,'hi');
      insert into public.member_follows values('${actor}','${author}');
    `);
    let {rows} = await db.query(
      `select kind from public.member_alerts where recipient_id=$1 order by kind`,[author]);
    assert.deepEqual(rows.map(row=>row.kind),
      ['member_follow','post_like','post_reply']);

    // 본인 행위는 알리지 않는다
    await db.exec(`insert into public.community_replies values(
      '55555555-5555-4555-8555-555555555555','${post}','${author}',null,'mine')`);
    ({rows} = await db.query(
      `select count(*)::int as n from public.member_alerts where recipient_id=$1`,[author]));
    assert.equal(rows[0].n,3);

    // 음소거한 종류는 어떤 경로로도 만들지 않는다
    await db.exec(`
      insert into public.member_alert_mutes values('${author}','message');
      insert into public.member_alerts(recipient_id,kind,title)
        values('${author}','message','hello');
      insert into public.member_alert_mutes values('${author}','post_reply');
      insert into public.community_replies values(
        '66666666-6666-4666-8666-666666666666','${post}','${actor}',null,'again');
    `);
    ({rows} = await db.query(
      `select count(*)::int as n from public.member_alerts
        where recipient_id=$1 and kind in ('message')`,[author]));
    assert.equal(rows[0].n,0);
    ({rows} = await db.query(
      `select count(*)::int as n from public.member_alerts
        where recipient_id=$1 and kind='post_reply'`,[author]));
    assert.equal(rows[0].n,1);

    // 차단한 상대의 활동은 알리지 않는다
    await db.exec(`
      delete from public.member_alert_mutes where member_id='${author}';
      insert into public.member_blocks values('${author}','${actor}');
      insert into public.community_replies values(
        '77777777-7777-4777-8777-777777777777','${post}','${actor}',null,'blocked');
    `);
    ({rows} = await db.query(
      `select count(*)::int as n from public.member_alerts
        where recipient_id=$1 and kind='post_reply'`,[author]));
    assert.equal(rows[0].n,1);
  } finally {
    await db.close();
  }
});
