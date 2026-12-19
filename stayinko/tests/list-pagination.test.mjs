import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');
const migrations = [
  '20261213065000_room_posts_pagination.sql',
  '20261213066000_help_posts_pagination.sql',
  '20261213067000_community_posts_pagination.sql',
  '20261213068000_feed_pagination.sql',
  '20261213069000_direct_threads_pagination.sql',
];

test('load more buttons cover posts, my lists, alerts and conversations', async () => {
  const app = await read('dist/app.js');
  const data = await read('dist/community-data.js');
  const alerts = await read('dist/member-alerts.js');
  const direct = await read('dist/direct-messages.js');
  const listing = await read('dist/listing-messages.js');
  const language = await read('dist/language.js');
  for (const kind of ['community','home','mine','saved']) {
    assert.ok(app.includes(`loadMoreButton('${kind}')`), kind);
  }
  assert.match(app, /data-load-more/);
  assert.match(data, /p_limit:limit,p_offset:offset/);
  assert.match(data, /range\(offset,offset\+limit-1\)/);
  assert.match(alerts, /rowsFor\(client,50,append \? offset : 0\)/);
  assert.match(direct, /p_limit:50,p_offset:offset/);
  assert.match(listing, /range\(offset,offset\+49\)/);
  assert.match(listing, /Load older messages/);
  assert.ok(language.includes("'Load more':'더보기'"));
});

test('pagination migrations page without duplicates or gaps', async () => {
  const db = new PGlite();
  const author = '11111111-1111-4111-8111-111111111111';
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable
      as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
      grant usage on schema auth to authenticated,anon;
      create table public.community_posts(
        id uuid primary key default gen_random_uuid(),
        author_id uuid, category text, subject text, body text,
        topic text, region text, area text, media jsonb default '[]',
        post_details jsonb default '{}', sponsored boolean default false,
        review_status text default 'approved',
        created_at timestamptz default now());
      create table public.member_follows(follower_id uuid,followed_id uuid);
      create table public.saved_community_posts(member_id uuid,post_id uuid);
      create table public.member_profiles(
        member_id uuid primary key,nickname text,interests text[] default '{}');
      create table public.member_blocks(blocker_id uuid,blocked_id uuid);
      create table public.member_direct_threads(
        id uuid primary key default gen_random_uuid(),
        member_a uuid,member_b uuid,nickname_a text,nickname_b text,
        updated_at timestamptz default now());
      insert into public.community_posts(author_id,category,subject,body,post_details,created_at)
      select '${author}','Places to stay','room '||n,'body',
        '{"kind":"room","rent":100,"deposit":100}'::jsonb,
        now() - (n||' minutes')::interval
      from generate_series(1,5) n;
      insert into public.community_posts(author_id,category,subject,body,post_details,created_at)
      select '${author}','Questions & help','help '||n,'body',
        '{"kind":"request","service":"hospital"}'::jsonb,
        now() - (n||' minutes')::interval
      from generate_series(1,3) n;
      insert into public.community_posts(author_id,category,subject,body,post_details,created_at)
      select '${author}','Food','food '||n,'body',
        '{"kind":"food"}'::jsonb,
        now() - (n||' minutes')::interval
      from generate_series(1,3) n;
      insert into public.member_direct_threads(member_a,member_b,nickname_a,nickname_b,updated_at)
      select '${author}',gen_random_uuid(),'me','peer '||n,
        now() - (n||' minutes')::interval
      from generate_series(1,3) n;
    `);
    for (const file of migrations) {
      await db.exec(await read('supabase/migrations/'+file));
    }
    // 멱등: 다시 적용해도 깨지지 않는다.
    for (const file of migrations) {
      await db.exec(await read('supabase/migrations/'+file));
    }
    const page = async sql =>
      (await db.query(sql)).rows.map(row => row.subject);
    const room1 = await page(
      `select subject from public.search_room_posts(p_limit:=2,p_offset:=0)`);
    const room2 = await page(
      `select subject from public.search_room_posts(p_limit:=2,p_offset:=2)`);
    const room3 = await page(
      `select subject from public.search_room_posts(p_limit:=2,p_offset:=4)`);
    assert.deepEqual([...room1,...room2,...room3],
      ['room 1','room 2','room 3','room 4','room 5']);
    const help = await page(
      `select subject from public.search_help_posts(p_kind:='request',p_limit:=2,p_offset:=2)`);
    assert.deepEqual(help,['help 3']);
    const food = await page(
      `select subject from public.search_community_posts(p_kind:='food',p_limit:=2,p_offset:=2)`);
    assert.deepEqual(food,['food 3']);
    const feed = await page(
      `select subject from public.search_community_feed('','housing',2,2)`);
    assert.deepEqual(feed,['room 3','room 4']);
    // 기존 호출(기본값)도 그대로 동작한다.
    const legacy = await page(`select subject from public.search_room_posts()`);
    assert.equal(legacy.length,5);
    await db.exec(`set request.jwt.claim.sub = '${author}'`);
    const threads1 = (await db.query(
      `select nickname from public.my_member_direct_threads(null,2,0)`)).rows;
    const threads2 = (await db.query(
      `select nickname from public.my_member_direct_threads(null,2,2)`)).rows;
    assert.deepEqual([...threads1,...threads2].map(row=>row.nickname),
      ['peer 1','peer 2','peer 3']);
  } finally {
    await db.close();
  }
});
