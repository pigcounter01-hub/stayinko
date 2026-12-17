import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');

test('report reasons, priority badge, restore, and note show in the operator queue', async () => {
  const reports = await read('dist/content-reports.js');
  assert.match(reports, /fake_room:'Fake room listing'/);
  assert.match(reports, /prepayment:'Asking for advance payment'/);
  assert.match(reports, /fake_room:'허위 방 글'/);
  assert.match(reports, /prepayment:'선입금 요구'/);
  assert.match(reports, /우선 처리/);
  assert.match(reports, /공개로 복구/);
  assert.match(reports, /처리 메모/);
  assert.match(reports, /p_note:noteInput\.value\.trim\(\) \|\| null/);
});

test('reply and message report entry points and result alerts are wired', async () => {
  const app = await read('dist/app.js');
  const direct = await read('dist/direct-messages.js');
  const listing = await read('dist/listing-messages.js');
  const alerts = await read('dist/member-alerts.js');
  const language = await read('dist/language.js');
  assert.match(app, /dataset\.reportKind = 'reply'/);
  assert.match(direct, /reportContent\('message',message\.id\)/);
  assert.match(listing, /reportContent\('message',row\.id\)/);
  assert.match(alerts, /report_result:'Your report was reviewed'/);
  for (const english of ['Report reply','Report message']) {
    assert.equal(language.includes(`"${english}":`), true, english);
  }
});

test('migration applies on a sparse production-like schema and enforces report rules', async () => {
  const db = new PGlite();
  const operator = '11111111-1111-4111-8111-111111111111';
  const author = '22222222-2222-4222-8222-222222222222';
  const reporter = '33333333-3333-4333-8333-333333333333';
  const outsider = '44444444-4444-4444-8444-444444444444';
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key,email text);
      create function auth.uid() returns uuid language sql stable
      as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
      grant usage on schema auth to authenticated,anon;
      create table public.community_posts(
        id uuid primary key default gen_random_uuid(),
        author_id uuid not null references auth.users(id),
        subject text not null default '',body text not null default '',
        category text not null default 'General',media jsonb not null default '[]',
        post_details jsonb not null default '{}',
        moderation_hidden boolean not null default false,
        created_at timestamptz not null default now());
      alter table public.community_posts enable row level security;
      create table public.community_replies(
        id uuid primary key default gen_random_uuid(),
        post_id uuid not null references public.community_posts(id),
        author_id uuid not null references auth.users(id),
        body text not null,created_at timestamptz not null default now());
      alter table public.community_replies enable row level security;
      grant select on public.community_replies to anon,authenticated;
      create policy "Visitors read community replies" on public.community_replies
        for select to anon,authenticated using (true);
      create table public.member_alerts(
        id uuid primary key default gen_random_uuid(),
        recipient_id uuid not null references auth.users(id),
        kind text not null check(kind in ('message')),
        target_id uuid not null,title text not null,
        read_at timestamptz,created_at timestamptz not null default now());
      alter table public.member_alerts enable row level security;
      grant select,update(read_at) on public.member_alerts to authenticated;
      create policy "Members read their own alerts" on public.member_alerts
        for select to authenticated using (recipient_id=auth.uid());
      create schema stayinko_private;
      create table stayinko_private.help_operators(
        user_id uuid primary key references auth.users(id));
      create table stayinko_private.content_reports(
        id uuid primary key default gen_random_uuid(),
        reporter_id uuid not null references auth.users(id),
        kind text not null check(kind in ('post','listing','member')),
        target_id uuid not null,
        reason text not null check(reason in ('spam','misleading','harassment','privacy','other')),
        original jsonb not null,created_at timestamptz not null default now(),
        decision text not null default 'pending'
          check(decision in ('pending','dismissed','hidden')),
        reviewer_id uuid references auth.users(id),reviewed_at timestamptz,
        unique(reporter_id,kind,target_id));
    `);
    await db.query('insert into auth.users(id) values($1),($2),($3),($4)',
      [operator,author,reporter,outsider]);
    await db.query('insert into stayinko_private.help_operators(user_id) values($1)',[operator]);
    const migration = await read('supabase/migrations/20261213030000_report_review_priority.sql');
    await db.exec(migration);
    // 두 번 적용해도 깨지지 않아야 한다(멱등).
    await db.exec(migration);

    async function setActor(id) {
      await db.exec(id ? 'set role authenticated' : 'set role anon');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id || '']);
    }

    const room = (await db.query(
      `insert into public.community_posts(author_id,subject,body,post_details)
       values($1,'Room','Body','{"kind":"room","neighborhood":"Sinchon","rent":500000}')
       returning id`,[author])).rows[0];
    const reply = (await db.query(
      'insert into public.community_replies(post_id,author_id,body) values($1,$2,$3) returning id',
      [room.id,author,'Send deposit first'])).rows[0];

    // 자기 글 신고와 잘못된 사유는 거부되고, 중복 신고는 한 건만 남는다.
    await setActor(author);
    await assert.rejects(
      db.query("select public.submit_content_report('post',$1,'fake_room')",[room.id]),
      {code:'22023'});
    await setActor(reporter);
    await assert.rejects(
      db.query("select public.submit_content_report('post',$1,'bogus')",[room.id]),
      {code:'22023'});
    assert.equal((await db.query(
      "select public.submit_content_report('post',$1,'fake_room') ok",[room.id])).rows[0].ok,true);
    assert.equal((await db.query(
      "select public.submit_content_report('post',$1,'fake_room') ok",[room.id])).rows[0].ok,false);
    assert.equal((await db.query(
      "select public.submit_content_report('reply',$1,'prepayment') ok",[reply.id])).rows[0].ok,true);

    // 운영자가 아니면 신고 목록을 볼 수 없다.
    await setActor(outsider);
    await assert.rejects(db.query('select * from public.operator_content_reports()'),{code:'42501'});
    await assert.rejects(
      db.query("select public.decide_content_report($1,'hidden')",[room.id]),{code:'42501'});

    // 우선 신고가 먼저, 오래된 순으로 보인다.
    await setActor(operator);
    const queue = (await db.query(
      'select id,kind,reason,priority,report_count from public.operator_content_reports()')).rows;
    assert.deepEqual(queue.map(row=>[row.kind,row.reason,row.priority,row.report_count]),
      [['post','fake_room',true,1],['reply','prepayment',true,1]]);
    const postReport = queue[0].id;

    // 숨김 처리하면 글이 숨겨지고 신고자에게 결과 알림이 간다.
    assert.equal((await db.query(
      "select public.decide_content_report($1,'hidden','증빙과 다름') ok",[postReport])).rows[0].ok,true);
    await db.exec('reset role');
    assert.equal((await db.query(
      'select moderation_hidden from public.community_posts where id=$1',[room.id]))
      .rows[0].moderation_hidden,true);
    assert.equal((await db.query(
      "select count(*)::integer n from public.member_alerts where recipient_id=$1 and kind='report_result'",
      [reporter])).rows[0].n,1);

    // 복구하면 다시 공개되고 처리 메모가 남는다. 같은 결정 반복은 무효다.
    await setActor(operator);
    assert.equal((await db.query(
      "select public.decide_content_report($1,'restored','확인 완료') ok",[postReport])).rows[0].ok,true);
    assert.equal((await db.query(
      "select public.decide_content_report($1,'restored') ok",[postReport])).rows[0].ok,false);
    const decided = (await db.query(
      'select decision,decision_note from public.operator_report_by_id($1)',[postReport])).rows[0];
    assert.deepEqual(decided,{decision:'restored',decision_note:'확인 완료'});
    await db.exec('reset role');
    assert.equal((await db.query(
      'select moderation_hidden from public.community_posts where id=$1',[room.id]))
      .rows[0].moderation_hidden,false);
  } finally {
    await db.close();
  }
});
