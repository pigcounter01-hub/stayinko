import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');

test('member message, block, and mute entry points are wired in code', async () => {
  const direct = await read('dist/direct-messages.js');
  const profile = await read('dist/member-profile.js');
  const alerts = await read('dist/member-alerts.js');
  assert.match(direct, /rpc\('my_member_direct_threads'/);
  assert.match(direct, /rpc\('send_member_direct_message'/);
  assert.match(direct, /from\('member_direct_messages'\)/);
  assert.match(profile, /rpc\('set_member_block'/);
  assert.match(profile, /rpc\('start_member_direct_thread'/);
  assert.match(profile, /from\('member_blocks'\)/);
  assert.match(alerts, /from\('member_alert_mutes'\)/);
  assert.match(alerts, /rpc\('set_member_alert_mute'/);
});

test('migration fills the production gap and enforces message and block rules', async () => {
  const db = new PGlite();
  const operator = '11111111-1111-4111-8111-111111111111';
  const alice = '22222222-2222-4222-8222-222222222222';
  const bob = '33333333-3333-4333-8333-333333333333';
  const outsider = '44444444-4444-4444-8444-444444444444';
  try {
    // 운영 유사 환경: 직접 메시지·차단·음소거 객체가 없고, 정책 이름도
    // 옛 마이그레이션과 다르며, 알림 종류 제약은 이미 넓어져 있다.
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key,email text);
      create function auth.uid() returns uuid language sql stable
      as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
      grant usage on schema auth to authenticated,anon;
      create schema stayinko_private;
      create table stayinko_private.help_operators(
        user_id uuid primary key references auth.users(id));
      create function public.is_help_operator()
      returns boolean language sql stable security definer set search_path='' as $$
        select exists(select 1 from stayinko_private.help_operators
                       where user_id=auth.uid());
      $$;
      create table public.member_profiles(
        member_id uuid primary key references auth.users(id),
        nickname text not null,visibility text not null default 'members',
        moderation_hidden boolean not null default false);
      alter table public.member_profiles enable row level security;
      grant select on public.member_profiles to anon,authenticated;
      create policy "Public profile visibility" on public.member_profiles
        for select to anon,authenticated
        using (visibility='public' and not moderation_hidden);
      create policy "Member profile visibility" on public.member_profiles
        for select to authenticated
        using ((visibility='members' and not moderation_hidden)
               or member_id=auth.uid());
      create table public.member_follows(
        follower_id uuid not null,followed_id uuid not null,
        created_at timestamptz not null default now(),
        primary key(follower_id,followed_id));
      alter table public.member_follows enable row level security;
      create table public.community_posts(
        id uuid primary key default gen_random_uuid(),
        author_id uuid not null references auth.users(id),
        subject text not null default '',body text not null default '',
        category text not null default 'General',media jsonb not null default '[]',
        post_details jsonb not null default '{}',
        moderation_hidden boolean not null default false,
        created_at timestamptz not null default now());
      alter table public.community_posts enable row level security;
      grant select on public.community_posts to anon,authenticated;
      create policy "Members read community posts" on public.community_posts
        for select to anon,authenticated using (not moderation_hidden);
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
        kind text not null check(kind in ('message','room_reconfirmation','report_result')),
        target_id uuid not null,title text not null,
        read_at timestamptz,created_at timestamptz not null default now());
      alter table public.member_alerts enable row level security;
      grant select,update(read_at) on public.member_alerts to authenticated;
      create policy "Members read their own alerts" on public.member_alerts
        for select to authenticated using (recipient_id=auth.uid());
      create table stayinko_private.content_reports(
        id uuid primary key default gen_random_uuid(),
        reporter_id uuid not null references auth.users(id),
        kind text not null,target_id uuid not null,reason text not null,
        original jsonb not null,created_at timestamptz not null default now(),
        decision text not null default 'pending',
        reviewer_id uuid references auth.users(id),reviewed_at timestamptz,
        unique(reporter_id,kind,target_id));
    `);
    await db.query('insert into auth.users(id) values($1),($2),($3),($4)',
      [operator,alice,bob,outsider]);
    await db.query('insert into stayinko_private.help_operators(user_id) values($1)',[operator]);
    await db.query(
      `insert into public.member_profiles(member_id,nickname) values($1,'alice'),($2,'bob')`,
      [alice,bob]);
    const post = (await db.query(
      `insert into public.community_posts(author_id,subject,body)
       values($1,'Hello','Body') returning id`,[bob])).rows[0];

    // 운영 순서대로 신고(030000)가 먼저, 그다음 이번 마이그레이션을 두 번.
    await db.exec(await read('supabase/migrations/20261213030000_report_review_priority.sql'));
    const migration = await read('supabase/migrations/20261213032000_member_messages_blocks.sql');
    await db.exec(migration);
    await db.exec(migration);

    async function setActor(id) {
      await db.exec(id ? 'set role authenticated' : 'set role anon');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id || '']);
    }
    const count = async sql => (await db.query(sql)).rows[0].n;

    // 메시지 시작·송수신과 멱등 재시도.
    await setActor(alice);
    const thread = (await db.query(
      'select public.start_member_direct_thread($1) id',[bob])).rows[0].id;
    assert.equal((await db.query(
      'select public.start_member_direct_thread($1) id',[bob])).rows[0].id,thread);
    const request = '55555555-5555-4555-8555-555555555555';
    const sent = (await db.query(
      'select public.send_member_direct_message($1,$2,$3) id',
      [thread,request,'  Hi there  '])).rows[0].id;
    assert.equal((await db.query(
      'select public.send_member_direct_message($1,$2,$3) id',
      [thread,request,'Hi there'])).rows[0].id,sent);
    await setActor(bob);
    const threads = (await db.query(
      'select nickname,can_send from public.my_member_direct_threads(null)')).rows;
    assert.deepEqual(threads,[{nickname:'alice',can_send:true}]);
    assert.equal(await count(
      "select count(*)::integer n from public.member_direct_messages"),1);
    // 참여자가 아니면 메시지를 볼 수 없다.
    await setActor(outsider);
    assert.equal(await count(
      "select count(*)::integer n from public.member_direct_messages"),0);
    await assert.rejects(
      db.query('select public.send_member_direct_message($1,$2,$3)',
        [thread,'66666666-6666-4666-8666-666666666666','intrude']),
      {code:'42501'});

    // 알림 음소거 설정·해제. 넓어진 알림 종류 제약은 그대로다.
    await setActor(alice);
    await db.query("select public.set_member_alert_mute('post_reply',true)");
    await db.query("select public.set_member_alert_mute('meetup_reminder',true)");
    assert.equal(await count(
      "select count(*)::integer n from public.member_alert_mutes"),2);
    await db.query("select public.set_member_alert_mute('post_reply',false)");
    assert.equal(await count(
      "select count(*)::integer n from public.member_alert_mutes"),1);
    await db.exec('reset role');
    const alertKinds = (await db.query(
      `select pg_get_constraintdef(oid) def from pg_constraint
        where conrelid='public.member_alerts'::regclass and contype='c'`)).rows[0].def;
    assert.match(alertKinds,/report_result/);
    assert.match(alertKinds,/room_reconfirmation/);

    // 메시지 신고 → 운영자 숨김 → 복구.
    await setActor(bob);
    assert.equal((await db.query(
      "select public.submit_content_report('message',$1,'prepayment') ok",[sent]))
      .rows[0].ok,true);
    await setActor(operator);
    const report = (await db.query(
      'select id from public.operator_content_reports()')).rows[0];
    assert.equal((await db.query(
      "select public.decide_content_report($1,'hidden') ok",[report.id])).rows[0].ok,true);
    await setActor(bob);
    assert.equal(await count(
      "select count(*)::integer n from public.member_direct_messages"),0);
    await setActor(operator);
    assert.equal((await db.query(
      "select public.decide_content_report($1,'restored') ok",[report.id])).rows[0].ok,true);
    await setActor(bob);
    assert.equal(await count(
      "select count(*)::integer n from public.member_direct_messages"),1);

    // 차단하면 상대 글·프로필이 안 보이고 메시지 전송·시작이 막힌다.
    await setActor(alice);
    assert.equal(await count(
      "select count(*)::integer n from public.community_posts"),1);
    await db.query('select public.set_member_block($1,true)',[bob]);
    assert.equal(await count(
      "select count(*)::integer n from public.community_posts"),0);
    assert.equal(await count(
      "select count(*)::integer n from public.member_profiles where member_id='"+bob+"'"),0);
    assert.deepEqual((await db.query(
      'select blocked_id,nickname_at_block from public.member_blocks')).rows,
      [{blocked_id:bob,nickname_at_block:'bob'}]);
    await assert.rejects(
      db.query('select public.send_member_direct_message($1,$2,$3)',
        [thread,'77777777-7777-4777-8777-777777777777','again']),
      {code:'42501'});
    await assert.rejects(
      db.query('select public.start_member_direct_thread($1)',[bob]),{code:'42501'});
    assert.deepEqual((await db.query(
      'select can_send from public.my_member_direct_threads($1)',[thread])).rows,
      [{can_send:false}]);
    // 차단당한 쪽에서도 상대 글·전송이 막히고, 운영자는 글을 계속 본다.
    await setActor(bob);
    await assert.rejects(
      db.query('select public.send_member_direct_message($1,$2,$3)',
        [thread,'88888888-8888-4888-8888-888888888888','reply']),
      {code:'42501'});
    await setActor(operator);
    assert.equal(await count(
      "select count(*)::integer n from public.community_posts"),1);

    // 차단 해제하면 다시 보인다.
    await setActor(alice);
    await db.query('select public.set_member_block($1,false)',[bob]);
    assert.equal(await count(
      "select count(*)::integer n from public.community_posts"),1);
    assert.equal(post.id.length,36);
  } finally {
    await db.close();
  }
});
