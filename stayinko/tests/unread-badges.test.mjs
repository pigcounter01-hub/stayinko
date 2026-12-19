import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');
const migrationPath =
  'supabase/migrations/20261213035000_unread_counts.sql';

test('header badges are wired and capped at 99+', async () => {
  const badges = await read('dist/unread-badges.js');
  const app = await read('dist/app.js');
  const alerts = await read('dist/member-alerts.js');
  const direct = await read('dist/direct-messages.js');
  const listing = await read('dist/listing-messages.js');
  const language = await read('dist/language.js');
  const style = await read('dist/style.css');

  assert.match(badges, /count > 99 \? '99\+'/);
  assert.match(badges, /badge\.hidden = count <= 0/);
  assert.match(badges, /rpc\('my_unread_counts'\)/);
  assert.match(badges, /rpc\('mark_conversation_read'/);
  assert.match(badges, /a\[data-nav="messages"\]/);
  assert.match(badges, /popovertarget="notifications-panel"/);
  assert.match(app, /import\('\.\/unread-badges\.js'\)/);
  assert.match(alerts, /refreshUnreadBadges\(client\)/);
  assert.doesNotMatch(alerts, /updateBell|unreadExists/);
  assert.match(direct, /markConversationRead\(client,'member',thread\.id\)/);
  assert.match(listing, /markConversationRead\(client,'listing',thread\)/);
  assert.match(language, /'unread':'안 읽음'/);
  assert.match(style, /\.nav-badge\{[^}]*background:var\(--primary\)/);
  assert.match(style, /\.menu-links \.nav-badge,\.rail-nav \.nav-badge\{position:static/);
});

const setupAuth = `
  create role anon;
  create role authenticated;
  create schema auth;
  create table auth.users(id uuid primary key,email text);
  create function auth.uid() returns uuid language sql stable
  as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
  grant usage on schema auth to authenticated,anon;
`;

test('unread counts exclude muted, blocked, hidden and own messages',
  async () => {
    const db = new PGlite();
    const alice = '22222222-2222-4222-8222-222222222222';
    const bob = '33333333-3333-4333-8333-333333333333';
    const carol = '44444444-4444-4444-8444-444444444444';
    const directThread = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const blockedThread = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const listingThread = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const asUser = id =>
      db.exec(`select set_config('request.jwt.claim.sub','${id}',false)`);
    const counts = async id => {
      await asUser(id);
      const {rows} = await db.query('select * from public.my_unread_counts()');
      return rows[0];
    };
    try {
      await db.exec(setupAuth + `
        insert into auth.users values
          ('${alice}','a@example.com'),('${bob}','b@example.com'),
          ('${carol}','c@example.com');
        create schema stayinko_private;
        create table public.member_alerts(
          id uuid primary key default gen_random_uuid(),
          recipient_id uuid not null references auth.users(id),
          kind text not null,target_id uuid not null,title text not null,
          read_at timestamptz,created_at timestamptz not null default now());
        create table public.member_alert_mutes(
          member_id uuid not null,kind text not null,
          primary key(member_id,kind));
        create table public.member_blocks(
          blocker_id uuid not null,blocked_id uuid not null,
          primary key(blocker_id,blocked_id));
        create table public.member_direct_threads(
          id uuid primary key,member_a uuid not null,member_b uuid not null,
          nickname_a text not null default '',nickname_b text not null default '',
          updated_at timestamptz not null default now());
        create table public.member_direct_messages(
          id uuid primary key default gen_random_uuid(),
          thread_id uuid not null references public.member_direct_threads(id),
          sender_id uuid not null,request_id uuid not null,body text not null,
          created_at timestamptz not null default now(),
          moderation_hidden boolean not null default false);
        create table public.listing_conversations(
          id uuid primary key,listing_id uuid not null,
          guest_id uuid not null,host_id uuid not null,
          listing_title text not null,
          created_at timestamptz not null default now());
        create table public.listing_messages(
          id uuid primary key default gen_random_uuid(),
          conversation_id uuid not null
            references public.listing_conversations(id),
          sender_id uuid not null,body text not null,
          created_at timestamptz not null default now());
        create table stayinko_private.listing_message_blocks(
          blocker_id uuid not null,blocked_id uuid not null,
          primary key(blocker_id,blocked_id));
        insert into public.member_direct_threads(id,member_a,member_b) values
          ('${directThread}','${alice}','${bob}'),
          ('${blockedThread}','${alice}','${carol}');
        insert into public.listing_conversations
          (id,listing_id,guest_id,host_id,listing_title) values
          ('${listingThread}','dddddddd-dddd-4ddd-8ddd-dddddddddddd',
           '${alice}','${bob}','Room');
        -- 마이그레이션 전 메시지는 읽은 것으로 둔다.
        insert into public.member_direct_messages
          (thread_id,sender_id,request_id,body,created_at) values
          ('${directThread}','${bob}',gen_random_uuid(),'old',
           now()-interval '2 hours');
        insert into public.listing_messages
          (conversation_id,sender_id,body,created_at)
          values ('${listingThread}','${bob}','old',
                  now()-interval '2 hours');
      `);
      const migration = await read(migrationPath);
      await db.exec(migration);
      await db.exec(migration); // 멱등: 다시 적용해도 읽음 시각 유지

      await db.exec(`
        update public.member_direct_threads
           set last_read_a=now()-interval '1 hour',
               last_read_b=now()-interval '1 hour';
        update public.listing_conversations
           set guest_last_read_at=now()-interval '1 hour',
               host_last_read_at=now()-interval '1 hour';
        insert into public.member_alerts(recipient_id,kind,target_id,title)
        values
          ('${alice}','report_result',gen_random_uuid(),'result'),
          ('${alice}','post_like',gen_random_uuid(),'like'),
          ('${bob}','report_result',gen_random_uuid(),'other');
        insert into public.member_alerts
          (recipient_id,kind,target_id,title,read_at) values
          ('${alice}','post_reply',gen_random_uuid(),'read',now());
        insert into public.member_alert_mutes values ('${alice}','post_like');
        insert into public.member_blocks values ('${alice}','${carol}');
        insert into public.member_direct_messages
          (thread_id,sender_id,request_id,body,created_at) values
          ('${directThread}','${bob}',gen_random_uuid(),'new',
           now()-interval '30 minutes'),
          ('${directThread}','${alice}',gen_random_uuid(),'mine',
           now()-interval '30 minutes'),
          ('${blockedThread}','${carol}',gen_random_uuid(),'blocked',
           now()-interval '30 minutes');
        insert into public.member_direct_messages
          (thread_id,sender_id,request_id,body,created_at,moderation_hidden)
        values ('${directThread}','${bob}',gen_random_uuid(),'hidden',
                now()-interval '30 minutes',true);
        insert into public.listing_messages
          (conversation_id,sender_id,body,created_at) values
          ('${listingThread}','${bob}','new',now()-interval '30 minutes');
      `);

      // 알림: 음소거·읽음·타인 제외 1건. 메시지: 직접 1 + 매물 1.
      assert.deepEqual(await counts(alice), {alerts:1, messages:2});
      // 밥은 앨리스가 보낸 직접 메시지 1건만 안 읽음이다.
      assert.deepEqual(await counts(bob), {alerts:1, messages:1});
      assert.deepEqual(await counts(''), {alerts:0, messages:0});

      // 참여자가 아닌 회원의 읽음 처리는 아무것도 바꾸지 않는다.
      await asUser(carol);
      await db.query(
        `select public.mark_conversation_read('member','${directThread}')`);
      assert.deepEqual(await counts(alice), {alerts:1, messages:2});

      await asUser(alice);
      await db.query(
        `select public.mark_conversation_read('member','${directThread}')`);
      assert.deepEqual(await counts(alice), {alerts:1, messages:1});
      await db.query(
        `select public.mark_conversation_read('listing','${listingThread}')`);
      assert.deepEqual(await counts(alice), {alerts:1, messages:0});
    } finally {
      await db.close();
    }
  });

test('migration applies when prerequisite tables are absent', async () => {
  const db = new PGlite();
  try {
    await db.exec(setupAuth + `
      insert into auth.users values
        ('22222222-2222-4222-8222-222222222222','a@example.com');
      select set_config('request.jwt.claim.sub',
        '22222222-2222-4222-8222-222222222222',false);
    `);
    const migration = await read(migrationPath);
    await db.exec(migration);
    await db.exec(migration);
    const {rows} = await db.query('select * from public.my_unread_counts()');
    assert.deepEqual(rows[0], {alerts:0, messages:0});
    await db.query(`select public.mark_conversation_read('member',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')`);
  } finally {
    await db.close();
  }
});
