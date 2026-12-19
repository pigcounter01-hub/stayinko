import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {roomReconfirmation} from '../dist/community-layout.js';
import {alertBody,alertContext,knownAlertKinds} from '../dist/alert-text.js';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');

test('help review alert text renders in both languages', () => {
  assert.equal(knownAlertKinds.includes('help_review'), true);
  assert.equal(alertBody({kind:'help_review'},'en'),
    'Someone left a review about your help.');
  assert.equal(alertBody({kind:'help_review'},'ko'),
    '누군가 도움에 대한 후기를 남겼습니다.');
  assert.equal(alertContext({kind:'help_review',title:'Help review'},'ko'),
    '도움 후기');
  assert.equal(alertContext({kind:'help_review',title:'Airport help'},'ko'),
    'Airport help');
});

test('alert preferences include help reviews', async () => {
  const alerts = await read('dist/member-alerts.js');
  assert.match(alerts, /help_review:'New help review'/);
  assert.match(alerts, /'member_follow','help_review'\]/);
  assert.match(alerts, /help_review:'\/my\/#my-reviews'/);
});

test('room reconfirmation due soon within 3 days', () => {
  const now = Date.parse('2026-12-19T00:00:00Z');
  const post = days => ({
    post_details:{kind:'room',status:'available'},
    review_status:'approved',
    room_reconfirmed_at:new Date(now-(14-days)*86400000).toISOString(),
  });
  assert.equal(roomReconfirmation(post(2),now).dueSoon, true);
  assert.equal(roomReconfirmation(post(2),now).daysLeft, 2);
  assert.equal(roomReconfirmation(post(5),now).dueSoon, false);
  const overdue = roomReconfirmation(post(-1),now);
  assert.equal(overdue.needed, true);
  assert.equal(overdue.dueSoon, false);
});

test('my page shows reconfirmation banner and profile share copy', async () => {
  const app = await read('dist/app.js');
  assert.match(app, /reconfirm-banner/);
  assert.match(app, /Room reconfirmation due soon/);
  assert.match(app, /Reconfirmation due in \{days\} day\(s\)/);
  const profile = await read('dist/member-profile.js');
  assert.match(profile, /Copy profile link/);
  assert.match(profile, /navigator\.share/);
  assert.match(profile, /clipboard\.writeText/);
  assert.match(profile, /Your profile is private/);
  assert.match(profile, /og:title/);
  // 비공개 프로필은 RLS로 조회 자체가 막혀 내용이 보이지 않는다.
  assert.match(profile, /Profile unavailable\./);
});

test('new strings have Korean translations', async () => {
  const language = await read('dist/language.js');
  for (const english of ['New help review','Room reconfirmation due soon',
    'Check my room posts','Copy profile link','Profile link copied.']) {
    assert.equal(language.includes(`"${english}"`), true, english);
  }
});

test('migration sends help review alerts and respects mutes', async () => {
  const db = new PGlite();
  const reviewee = '11111111-1111-4111-8111-111111111111';
  const reviewer = '22222222-2222-4222-8222-222222222222';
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
        target_id uuid, title text, activity_key text,
        read_at timestamptz, created_at timestamptz not null default now(),
        unique(recipient_id,kind,activity_key));
      create table public.member_alert_mutes(
        member_id uuid not null, kind text not null,
        primary key(member_id,kind),
        constraint member_alert_mutes_kind_check
          check(kind in ('message','post_like')));
      create table public.member_blocks(
        blocker_id uuid not null, blocked_id uuid not null,
        primary key(blocker_id,blocked_id));
      create table public.community_posts(
        id uuid primary key, author_id uuid not null, subject text);
      create table public.help_reviews(
        id uuid primary key default gen_random_uuid(),
        post_id uuid not null, reviewer_id uuid not null,
        reviewee_id uuid not null, rating integer not null,
        body text not null default '',
        moderation_hidden boolean not null default false);
      insert into public.community_posts values
        ('${post}','${reviewee}','Airport help');
    `);
    await db.exec(await read(
      'supabase/migrations/20261213042000_activity_alerts_and_mutes.sql'));
    const sql = await read(
      'supabase/migrations/20261213043000_help_review_alerts.sql');
    await db.exec(sql);
    await db.exec(sql); // 두 번 적용해도 된다(멱등).

    await db.exec(`insert into public.help_reviews
      (post_id,reviewer_id,reviewee_id,rating)
      values ('${post}','${reviewer}','${reviewee}',5)`);
    let rows = await db.query(
      `select kind,title from public.member_alerts
        where recipient_id='${reviewee}'`);
    assert.deepEqual(rows.rows,[{kind:'help_review',title:'Airport help'}]);

    // 음소거하면 알림이 만들어지지 않는다.
    await db.exec(`insert into public.member_alert_mutes
      values ('${reviewee}','help_review')`);
    await db.exec(`insert into public.help_reviews
      (post_id,reviewer_id,reviewee_id,rating)
      values ('${post}','${reviewer}','${reviewee}',4)`);
    rows = await db.query(
      `select count(*)::int as n from public.member_alerts
        where recipient_id='${reviewee}'`);
    assert.equal(rows.rows[0].n,1);
  } finally {
    await db.close();
  }
});
