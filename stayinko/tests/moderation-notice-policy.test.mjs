import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {acceptCurrentPolicy,needsPolicyConsent,policyVersion} from '../dist/auth.js';
import {alertBody} from '../dist/alert-text.js';
import {phrase} from '../dist/language.js';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');
const migrations = [
  '20261213051000_report_auto_hide.sql',
  '20261213052000_report_auto_hide_queue.sql',
  '20261213053000_report_auto_hide_decision.sql',
  '20261213054000_site_notice_banner.sql',
];

test('terms version change needs re-consent and records acceptance', async () => {
  assert.equal(needsPolicyConsent(null), false);
  assert.equal(needsPolicyConsent({user_metadata:{accepted_policy_version:policyVersion}}), false);
  assert.equal(needsPolicyConsent({user_metadata:{accepted_policy_version:'preview-2026-11-28'}}), true);
  assert.equal(needsPolicyConsent({user_metadata:{}}), true);
  let saved;
  const auth = {updateUser: async args => { saved = args; return {error:null}; }};
  assert.equal(await acceptCurrentPolicy(auth), true);
  assert.equal(saved.data.accepted_policy_version, policyVersion);
  assert.ok(!Number.isNaN(Date.parse(saved.data.accepted_policy_at)));
  const consent = await read('dist/policy-consent.js');
  assert.match(consent, /Terms have changed/);
  assert.match(consent, /Log out instead/);
  assert.match(consent, /'\/terms','\/privacy','\/login','\/signup'/);
  const app = await read('dist/app.js');
  assert.match(app, /mountPolicyConsent\(language\)/);
  assert.match(app, /data-site-notice/);
  assert.match(app, /hidden from public view while an operator reviews/);
});

test('notice banner and auto-hide strings have korean pairs and mobile guards', async () => {
  for (const english of [
    'Notice','Home notice banner','Show this notice at the top of the home page',
    'Notice in English','Notice in Korean','Save notice','Notice saved.',
    'Terms have changed','Agree and continue','Log out instead',
    'Your content is temporarily hidden',
  ]) assert.notEqual(phrase(english,'ko'), english, english);
  assert.notEqual(alertBody({kind:'content_auto_hidden'},'ko'),
    alertBody({kind:'content_auto_hidden'},'en'));
  const operator = await read('dist/help-operator.js');
  assert.match(operator, /공지 배너/);
  assert.match(operator, /queue=notice/);
  const reports = await read('dist/content-reports.js');
  assert.match(reports, /자동 임시 숨김/);
  assert.match(reports, /report\.auto_hidden \? \[\['공개로 복구','restored'\]\]/);
  const style = await read('dist/style.css');
  assert.match(style, /\.site-notice\{[^}]*max-width:100%/);
  assert.match(style, /@media \(max-width:480px\)\{\.site-notice\{flex-direction:column/);
  for (const file of migrations) {
    const sql = await read('supabase/migrations/'+file);
    assert.ok(sql.split('\n').length <= 150, file);
  }
});

test('report pile-up auto-hides, operator restores, notice is operator-only', async () => {
  const db = new PGlite();
  const operator = '11111111-1111-4111-8111-111111111111';
  const author = '22222222-2222-4222-8222-222222222222';
  const reporters = Array.from({length:14},(_,i) =>
    `33333333-3333-4333-8333-${String(i+1).padStart(12,'0')}`);
  try {
    await db.exec(`
      create role anon; create role authenticated;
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
        target_id uuid not null,title text not null,activity_key text unique,
        read_at timestamptz,created_at timestamptz not null default now());
      alter table public.member_alerts enable row level security;
    `);
    await db.query('insert into auth.users(id) select unnest($1::uuid[])',
      [[operator,author,...reporters]]);
    await db.exec(await read('supabase/migrations/20261213030000_report_review_priority.sql'));
    await db.query('insert into stayinko_private.help_operators(user_id) values($1)',[operator]);
    for (const file of migrations) {
      const sql = await read('supabase/migrations/'+file);
      await db.exec(sql);
      await db.exec(sql); // 멱등: 두 번 적용해도 깨지지 않는다.
    }
    const setActor = async id => {
      await db.exec(id ? 'set role authenticated' : 'set role anon');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id || '']);
    };
    const report = async (reporter,kind,target,reason) => {
      await setActor(reporter);
      return (await db.query('select public.submit_content_report($1,$2,$3) ok',
        [kind,target,reason])).rows[0].ok;
    };
    const hidden = async (table,id) => {
      await db.exec('reset role');
      return (await db.query(`select moderation_hidden from public.${table} where id=$1`,[id]))
        .rows[0].moderation_hidden;
    };
    const post = (await db.query(
      "insert into public.community_posts(author_id,subject,body) values($1,'Room','Body') returning id",
      [author])).rows[0].id;
    const replyPost = (await db.query(
      "insert into public.community_posts(author_id,subject,body) values($1,'Help','Body') returning id",
      [author])).rows[0].id;
    const reply = (await db.query(
      "insert into public.community_replies(post_id,author_id,body) values($1,$2,'Send deposit') returning id",
      [replyPost,author])).rows[0].id;

    // 서로 다른 신고자 4명(일반 사유)까지는 숨겨지지 않고, 5명째에 숨겨진다.
    for (const reporter of reporters.slice(0,4)) {
      assert.equal(await report(reporter,'post',post,'spam'), true);
    }
    assert.equal(await hidden('community_posts',post), false);
    assert.equal(await report(reporters[4],'post',post,'spam'), true);
    assert.equal(await hidden('community_posts',post), true);
    await db.exec('reset role');
    assert.equal((await db.query(
      "select count(*)::integer n from public.member_alerts where recipient_id=$1 and kind='content_auto_hidden'",
      [author])).rows[0].n, 1);

    // 댓글은 우선 사유 2명 + 다른 신고자 1명(총 3명)이면 숨겨진다.
    assert.equal(await report(reporters[0],'reply',reply,'prepayment'), true);
    assert.equal(await report(reporters[1],'reply',reply,'fake_room'), true);
    assert.equal(await hidden('community_replies',reply), false);
    assert.equal(await report(reporters[2],'reply',reply,'spam'), true);
    assert.equal(await hidden('community_replies',reply), true);

    // 운영자 목록에 자동 숨김이 보이고, 대기 신고에서 바로 복구할 수 있다.
    await setActor(operator);
    const queue = (await db.query(
      "select id,kind,auto_hidden from public.operator_content_reports() where kind='post'")).rows;
    assert.equal(queue.length, 5);
    assert.ok(queue.every(row => row.auto_hidden));
    assert.equal((await db.query(
      "select public.decide_content_report($1,'restored','확인 완료') ok",[queue[0].id])).rows[0].ok, true);
    assert.equal(await hidden('community_posts',post), false);

    // 복구 전 신고만으로는 다시 숨겨지지 않는다. 복구 뒤 새 신고 1건도 마찬가지다.
    assert.equal(await report(reporters[5],'post',post,'spam'), true);
    assert.equal(await hidden('community_posts',post), false);
    // 복구 뒤 새 신고가 5명을 다시 채우면 다시 숨겨진다.
    for (const reporter of reporters.slice(6,10)) {
      assert.equal(await report(reporter,'post',post,'spam'), true);
    }
    assert.equal(await hidden('community_posts',post), true);

    // 대기 신고를 모두 반려하면 자동 숨김도 풀린다(댓글).
    await setActor(operator);
    const replyQueue = (await db.query(
      "select id from public.operator_content_reports() where kind='reply' and decision='pending'")).rows;
    for (const row of replyQueue) {
      assert.equal((await db.query(
        "select public.decide_content_report($1,'dismissed') ok",[row.id])).rows[0].ok, true);
    }
    assert.equal(await hidden('community_replies',reply), false);

    // 공지 배너: 비운영자는 수정 불가, 켤 때는 영어·한국어가 모두 필요하다.
    await setActor(reporters[0]);
    await assert.rejects(
      db.query("select public.set_site_notice(true,'Hello','안녕')"), {code:'42501'});
    await assert.rejects(db.query('select * from public.operator_site_notice()'), {code:'42501'});
    await setActor(null);
    assert.deepEqual((await db.query('select * from public.get_site_notice()')).rows, []);
    await setActor(operator);
    await assert.rejects(
      db.query("select public.set_site_notice(true,'Hello','')"), {code:'22023'});
    assert.equal((await db.query(
      "select public.set_site_notice(true,'Hello','안녕하세요') ok")).rows[0].ok, true);
    await setActor(null);
    assert.deepEqual((await db.query('select * from public.get_site_notice()')).rows,
      [{message_en:'Hello',message_ko:'안녕하세요'}]);
    await setActor(operator);
    assert.equal((await db.query(
      "select public.set_site_notice(false,'Hello','안녕하세요') ok")).rows[0].ok, true);
    await setActor(null);
    assert.deepEqual((await db.query('select * from public.get_site_notice()')).rows, []);
  } finally {
    await db.close();
  }
});
