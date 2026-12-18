import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {friendlyError,spamGuardMessage} from '../dist/connection-status.js';
import {phrase} from '../dist/language.js';

const migration = new URL(
  '../supabase/migrations/20261213040000_spam_submission_guard.sql',
  import.meta.url,
);
const operator = '11111111-1111-4111-8111-111111111111';
const member = '22222222-2222-4222-8222-222222222222';
const other = '33333333-3333-4333-8333-333333333333';

async function guardDb({withTables = true} = {}) {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key);
    insert into auth.users(id) values
      ('${operator}'),('${member}'),('${other}');
  `);
  if (withTables) {
    await db.exec(`
      create schema stayinko_private;
      create table public.community_posts(
        id uuid primary key default gen_random_uuid(),
        author_id uuid references auth.users(id),
        subject text default '', body text);
      create table public.community_replies(
        id uuid primary key default gen_random_uuid(),
        post_id uuid, author_id uuid references auth.users(id), body text);
      create table public.member_direct_messages(
        id uuid primary key default gen_random_uuid(),
        sender_id uuid references auth.users(id), body text);
      create table public.listing_messages(
        id uuid primary key default gen_random_uuid(),
        sender_id uuid references auth.users(id), body text);
      create table stayinko_private.content_reports(
        id uuid primary key default gen_random_uuid(),
        reporter_id uuid references auth.users(id));
      -- 옛 제출 제한 트리거가 있는 환경에서는 새 가드로 교체돼야 한다.
      create function stayinko_private.old_limit() returns trigger
        language plpgsql as $$ begin return new; end; $$;
      create trigger community_post_submission_limit
        after insert on public.community_posts
        for each row execute function stayinko_private.old_limit();
    `);
  }
  const sql = await readFile(migration,'utf8');
  await db.exec(sql);
  await db.exec(sql); // 멱등: 두 번 적용해도 된다.
  return db;
}

test('spam guard blocks flooding posts, replies and messages but not normal use',async () => {
  const db = await guardDb();
  try {
    const triggers = (await db.query(`
      select tgname from pg_trigger where not tgisinternal order by tgname
    `)).rows.map(row => row.tgname);
    assert.deepEqual(triggers,Array(5).fill('guard_submission_rate'));

    await db.query(
      'insert into stayinko_private.help_operators(user_id) values($1)',
      [operator],
    );
    const post = (author,body) => db.query(
      'insert into public.community_posts(author_id,subject,body) values($1,$2,$3) returning id',
      [author,'Room',body],
    );

    // 같은 글은 1시간에 3개까지, 4번째는 같은 내용 안내로 막힌다.
    await post(member,'Same room post');
    await post(member,'Same   room post');
    await post(member,'Same room post');
    await assert.rejects(post(member,'same room post'),
      {code:'PT429',detail:'post_duplicate'});

    // 서로 다른 글 10개(위 3개 포함)/10분까지 허용, 삭제해도 기록이 남는다.
    for (let index = 0;index < 7;index++) await post(member,`Post ${index}`);
    await db.query('delete from public.community_posts where author_id=$1',[member]);
    await assert.rejects(post(member,'One more'),
      {code:'PT429',detail:'post_short_limit'});
    // 다른 회원은 영향받지 않는다.
    assert.equal((await post(other,'Hello')).rows.length,1);

    // 하루 기준: 10분 창 밖이지만 24시간 안 기록이 30개면 막힌다.
    await db.query(`
      insert into stayinko_private.submission_guard_events(member_id,action,accepted_at)
      select $1,'post',now()-interval '1 hour' from generate_series(1,30)
    `,[other]);
    await assert.rejects(post(other,'Daily over'),
      {code:'PT429',detail:'post_daily_limit'});

    // 댓글: 같은 글에 같은 댓글 4개까지, 5번째는 막힌다.
    const postId = (await db.query(
      'select id from public.community_posts where author_id=$1',[other],
    )).rows[0].id;
    const reply = body => db.query(
      'insert into public.community_replies(post_id,author_id,body) values($1,$2,$3)',
      [postId,member,body],
    );
    for (let index = 0;index < 4;index++) await reply('Thanks!');
    await assert.rejects(reply('Thanks!'),{code:'PT429',detail:'reply_duplicate'});
    await reply('A different reply');

    // 메시지: 회원·숙소 메시지를 합산해 60개/10분까지 허용한다.
    await db.query(`
      insert into stayinko_private.submission_guard_events(member_id,action,accepted_at)
      select $1,'message',now() from generate_series(1,59)
    `,[member]);
    await db.query(
      'insert into public.member_direct_messages(sender_id,body) values($1,$2)',
      [member,'hello'],
    );
    await assert.rejects(db.query(
      'insert into public.listing_messages(sender_id,body) values($1,$2)',
      [member,'hello again'],
    ),{code:'PT429',detail:'message_short_limit'});

    // 신고: 15개/1시간 기준을 유지한다.
    await db.query(`
      insert into stayinko_private.submission_guard_events(member_id,action,accepted_at)
      select $1,'report',now() from generate_series(1,15)
    `,[member]);
    await assert.rejects(db.query(
      'insert into stayinko_private.content_reports(reporter_id) values($1)',
      [member],
    ),{code:'PT429',detail:'report_short_limit'});

    // 운영자는 기준을 넘어도, 같은 글을 반복해도 막히지 않는다.
    for (let index = 0;index < 12;index++) await post(operator,'Seed post');
    assert.equal((await db.query(
      'select count(*)::int as n from public.community_posts where author_id=$1',
      [operator],
    )).rows[0].n,12);
  } finally {
    await db.close();
  }
});

test('spam guard migration applies when target tables are missing',async () => {
  const db = await guardDb({withTables:false});
  try {
    const triggers = (await db.query(`
      select count(*)::int as n from pg_trigger
       where tgname='guard_submission_rate'
    `)).rows[0].n;
    assert.equal(triggers,0);
  } finally {
    await db.close();
  }
});

test('PT429 guidance is specific, translated and falls back before migration',async () => {
  const cases = [
    ['post','post_short_limit','You’ve posted several times recently. Wait a few minutes and try again.'],
    ['post','post_daily_limit','You’ve reached today’s post limit. Please try again later.'],
    ['post','post_duplicate','This looks like the same post as a recent one. Please wait before posting it again.'],
    ['reply','reply_short_limit','You’ve replied several times recently. Wait a few minutes and try again.'],
    ['reply','reply_daily_limit','You’ve reached today’s reply limit. Please try again later.'],
    ['reply','reply_duplicate','This looks like the same reply as a recent one. Please wait before posting it again.'],
    ['message','message_short_limit','You’ve sent several messages recently. Wait a few minutes and try again.'],
    ['message','message_daily_limit','You’ve reached today’s message limit. Please try again later.'],
    ['report','report_short_limit','You’ve sent several reports recently. Wait before trying again.'],
    ['report','report_daily_limit','You’ve reached today’s report limit. Please try again later.'],
  ];
  for (const [kind,detail,english] of cases) {
    assert.equal(spamGuardMessage({code:'PT429',details:detail},kind),english);
    assert.notEqual(phrase(english,'ko'),english,english);
    // community-data가 던진 쉬운 문구는 friendlyError를 그대로 통과한다.
    assert.equal(friendlyError(new Error(english)),english);
  }
  // detail 없는 옛 서버 PT429도 종류별 안내로 떨어진다.
  assert.match(spamGuardMessage({code:'PT429'},'message'),/several messages/);
  assert.equal(spamGuardMessage({code:'PT422'},'post'),null);

  // 글·댓글·회원 메시지·숙소 메시지·신고 경로가 모두 PT429를 연결한다.
  for (const file of ['community-data.js','direct-messages.js',
    'listing-messages.js','content-reports.js']) {
    const source = await readFile(new URL(`../dist/${file}`,import.meta.url),'utf8');
    assert.match(source,/spamGuardMessage\(/,file);
    assert.match(source,/PT429/,file);
  }
  // 모바일 375px 가드: 긴 안내가 상태 영역을 넘치지 않게 줄바꿈한다.
  const css = await readFile(new URL('../dist/style.css',import.meta.url),'utf8');
  assert.match(css,/\.form output,\[role="status"\]\{min-width:0;overflow-wrap:anywhere\}/);
});
