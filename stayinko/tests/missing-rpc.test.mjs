import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');

test('excluded-scope RPCs are not called from reachable screens', async () => {
  const app = await read('dist/app.js');
  const alerts = await read('dist/member-alerts.js');
  const serverErrors = await read('dist/server-errors.js');
  assert.equal(app.includes('discovery-suggestions'), false);
  assert.equal(alerts.includes('refresh_my_meetup_reminders'), false);
  assert.equal(serverErrors.includes('record_service_error'), false);
  // 첫 버전 호출부는 그대로 있다.
  const profile = await read('dist/member-profile.js');
  const explore = await read('dist/explore-search.js');
  const listing = await read('dist/listing-data.js');
  assert.match(profile, /rpc\('profile_nickname_available'/);
  assert.match(explore, /rpc\('search_stayinko'/);
  assert.match(listing, /rpc\('my_housing_review_statuses'/);
  assert.match(listing, /rpc\('submit_housing_review'/);
});

test('migration fills first-version RPC gaps in a production-like database', async () => {
  const db = new PGlite();
  const operator = '11111111-1111-4111-8111-111111111111';
  const host = '22222222-2222-4222-8222-222222222222';
  const other = '33333333-3333-4333-8333-333333333333';
  try {
    // 운영 유사 환경: 닉네임·검색·매물 검수 RPC와 관련 컬럼이 없고,
    // 정책 이름은 운영 조사에서 확인한 이름이다.
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create schema storage;
      create table auth.users(id uuid primary key,email text);
      create function auth.uid() returns uuid language sql stable
      as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
      grant usage on schema auth to authenticated,anon;
      create table storage.buckets(id text primary key,name text,public boolean,
        file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid primary key default gen_random_uuid(),
        bucket_id text,name text,metadata jsonb);
      create function storage.foldername(path text) returns text[] language sql immutable
      as $stub$ select (string_to_array(path,'/'))[1:cardinality(string_to_array(path,'/'))-1] $stub$;
      alter table storage.objects enable row level security;
      grant usage on schema storage to authenticated;
      grant select,insert on storage.objects to authenticated;
      create schema stayinko_private;
      create table stayinko_private.help_operators(
        user_id uuid primary key references auth.users(id));
      create table public.member_profiles(
        member_id uuid primary key references auth.users(id),
        nickname text,visibility text not null default 'private',
        moderation_hidden boolean not null default false);
      alter table public.member_profiles enable row level security;
      grant select on public.member_profiles to anon,authenticated;
      grant insert(nickname,visibility),update(nickname,visibility)
        on public.member_profiles to authenticated;
      create policy "Public profile visibility" on public.member_profiles
        for select to anon,authenticated
        using (visibility='public' and not moderation_hidden);
      create policy "Member profile visibility" on public.member_profiles
        for select to authenticated
        using ((visibility='members' and not moderation_hidden)
               or member_id=auth.uid());
      create policy "Members create own profiles" on public.member_profiles
        for insert to authenticated with check (member_id=auth.uid());
      create policy "Members update own profiles" on public.member_profiles
        for update to authenticated using (member_id=auth.uid())
        with check (member_id=auth.uid());
      create table public.community_posts(
        id uuid primary key default gen_random_uuid(),
        author_id uuid not null references auth.users(id),
        category text not null default 'General',subject text not null default '',
        body text not null default '',topic text not null default '',
        region text not null default '',area text not null default '',
        moderation_hidden boolean not null default false,
        created_at timestamptz not null default now());
      alter table public.community_posts enable row level security;
      grant select,insert,update,delete on public.community_posts to authenticated;
      grant select on public.community_posts to anon;
      create policy "Members read community posts" on public.community_posts
        for select to anon,authenticated using (not moderation_hidden);
      create policy "Members create their own posts" on public.community_posts
        for insert to authenticated with check (author_id=auth.uid());
      create policy "Members update their own posts" on public.community_posts
        for update to authenticated using (author_id=auth.uid())
        with check (author_id=auth.uid());
      create table public.community_replies(
        id uuid primary key default gen_random_uuid(),
        post_id uuid not null references public.community_posts(id) on delete cascade,
        author_id uuid not null default auth.uid() references auth.users(id),
        body text not null,created_at timestamptz not null default now(),
        moderation_hidden boolean not null default false);
      alter table public.community_replies enable row level security;
      grant select on public.community_replies to anon,authenticated;
      grant insert(post_id,body) on public.community_replies to authenticated;
      create policy "Visitors read community replies" on public.community_replies
        for select to anon,authenticated using (not moderation_hidden);
      create policy "Members create their own replies" on public.community_replies
        for insert to authenticated with check (author_id=auth.uid());
      create table public.housing_listings(
        id uuid primary key default gen_random_uuid(),
        owner_id uuid not null default auth.uid() references auth.users(id),
        name text not null,city text not null,type text not null,
        price integer not null,deposit integer not null default 0,
        station text not null default '',min_months smallint not null default 1,
        university text not null default '',description text not null default '',
        short_stay boolean not null default false,
        published boolean not null default true,
        created_at timestamptz not null default now());
      alter table public.housing_listings enable row level security;
      grant select on public.housing_listings to anon,authenticated;
      grant insert(name,city,type,price,deposit,station,min_months,university,
                   description,short_stay,published),
            update(name,city,type,price,deposit,station,min_months,university,
                   description,short_stay,published)
        on public.housing_listings to authenticated;
      create policy "Read published listings" on public.housing_listings
        for select to anon,authenticated using (published);
      create policy "Read own hidden listings" on public.housing_listings
        for select to authenticated using (owner_id=auth.uid());
      create policy "Create own listings" on public.housing_listings
        for insert to authenticated with check (owner_id=auth.uid());
      create policy "Update own listings" on public.housing_listings
        for update to authenticated using (owner_id=auth.uid())
        with check (owner_id=auth.uid());
    `);
    await db.query('insert into auth.users(id) values($1),($2),($3)',
      [operator,host,other]);
    await db.query('insert into stayinko_private.help_operators(user_id) values($1)',
      [operator]);
    await db.query(
      `insert into public.member_profiles(member_id,nickname,visibility)
       values($1,'Seoul_Host','members')`,[host]);
    const cafe = (await db.query(
      `insert into public.community_posts(author_id,subject,body,category,region)
       values($1,'Favorite cafe','Quiet cafe near campus','Food','Seoul') returning id`,
      [host])).rows[0].id;
    const legacy = (await db.query(
      `insert into public.housing_listings(owner_id,name,city,type,price,description,published)
       values($1,'Legacy stay','Seoul','studio',500000,'Already public',true) returning id`,
      [host])).rows[0].id;

    const migration = await read(
      'supabase/migrations/20261213033000_first_version_missing_rpc.sql');
    await db.exec(migration);
    await db.exec(migration);

    async function setActor(id) {
      await db.exec(id ? 'set role authenticated' : 'set role anon');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id || '']);
    }

    // 닉네임 확인: 대소문자 중복·본인·잘못된 입력·비로그인.
    await setActor(other);
    const available = async value => (await db.query(
      'select public.profile_nickname_available($1) available',[value])).rows[0].available;
    assert.equal(await available('seoul_host'),false);
    assert.equal(await available('UnusedNick'),true);
    assert.equal(await available('bad nick'),false);
    await setActor(host);
    assert.equal(await available('Seoul_Host'),true);
    await setActor(null);
    await assert.rejects(available('UnusedNick'),{code:'42501'});

    // 프로필 컬럼이 보장돼 프런트 조회·저장 형태가 동작한다.
    await setActor(other);
    await db.query(
      `insert into public.member_profiles(nickname,bio,country,city,language,interests,visibility)
       values('NewStudent','Hello','Vietnam','Seoul','en',array['Food'],'members')`);
    assert.deepEqual((await db.query(
      `select nickname,bio,country,city,language,interests,photo_path
         from public.member_profiles where member_id=$1`,[other])).rows,
      [{nickname:'NewStudent',bio:'Hello',country:'Vietnam',city:'Seoul',
        language:'en',interests:['Food'],photo_path:null}]);

    // 검색: 글·회원, 스폰서 제외, 비공개 프로필 제외, 챌린지 없음.
    await db.exec('reset role');
    await db.query(
      `insert into public.community_posts(author_id,subject,body,category,sponsored)
       values($1,'Favorite cafe ad','Sponsored','Food',true)`,[host]);
    await setActor(other);
    const search = async (term,category=null,city=null,interest=null) => (await db.query(
      'select public.search_stayinko($1,$2,$3,$4,false) results',
      [term,category,city,interest])).rows[0].results;
    const found = await search('favorite cafe','Food');
    assert.deepEqual(found.posts.map(row=>row.id),[cafe]);
    assert.deepEqual(found.challenges,[]);
    assert.deepEqual((await search('Seoul_Host')).members.map(row=>row.nickname),
      ['Seoul_Host']);
    assert.equal((await search('Seoul_Host',null,null,'Food')).members.length,0);
    await setActor(null);
    assert.equal((await search('Seoul_Host')).members.length,0);

    // 대댓글: 최상위 댓글에만 달 수 있다.
    await setActor(other);
    const parent = (await db.query(
      'insert into public.community_replies(post_id,body) values($1,$2) returning id',
      [cafe,'Parent'])).rows[0].id;
    const child = (await db.query(
      `insert into public.community_replies(post_id,body,parent_id)
       values($1,'Child',$2) returning id`,[cafe,parent])).rows[0].id;
    await assert.rejects(db.query(
      `insert into public.community_replies(post_id,body,parent_id)
       values($1,'Grandchild',$2)`,[cafe,child]),{code:'22023'});

    // 매물 검수: 기존 공개 매물은 유지되고, 새 매물은 승인 전 공개 불가.
    await setActor(host);
    const statuses = async id => (await db.query(
      'select status,review_note from public.my_housing_review_statuses($1)',[[id]])).rows;
    assert.deepEqual(await statuses(legacy),[{status:'approved',review_note:null}]);
    const listing = (await db.query(
      `insert into public.housing_listings(name,city,type,price,description)
       values('New stay','Seoul','studio',450000,'Near station')
       returning id,published,reviewed_at`,[])).rows[0];
    assert.equal(listing.published,false);
    assert.equal(listing.reviewed_at,null);
    assert.deepEqual(await statuses(listing.id),
      [{status:'evidence_needed',review_note:null}]);
    await assert.rejects(db.query(
      'update public.housing_listings set published=true where id=$1',[listing.id]),
      {code:'42501'});
    const evidence = host+'/listing-document';
    await db.exec('reset role');
    await db.query(
      "insert into storage.objects(bucket_id,name) values('housing-documents',$1)",
      [evidence]);
    await setActor(other);
    await assert.rejects(db.query(
      'select public.submit_housing_review($1,$2,$3)',[listing.id,evidence,'QA-123']),
      {code:'42501'});
    await assert.rejects(db.query('select * from public.operator_housing_reviews()'),
      {code:'42501'});
    await assert.rejects(db.query(
      'select public.approve_housing_listing($1,$2,$3)',[listing.id,evidence,'x']),
      {code:'42501'});
    assert.deepEqual(await statuses(listing.id),[]);
    await setActor(host);
    await db.query('select public.submit_housing_review($1,$2,$3)',
      [listing.id,evidence,'QA-123']);
    assert.deepEqual(await statuses(listing.id),[{status:'pending',review_note:null}]);
    await setActor(operator);
    const queue = (await db.query('select * from public.operator_housing_reviews()')).rows;
    assert.equal(queue.length,1);
    assert.equal(queue[0].registration_number,'QA-123');
    const revision = queue[0].revision;
    assert.equal((await db.query(
      `select public.request_housing_review_changes($1,$2,$3,$4) changed`,
      [listing.id,evidence,revision,'Please add the exact floor.'])).rows[0].changed,
      true);
    assert.equal((await db.query(
      'select public.approve_housing_listing($1,$2,$3) approved',
      [listing.id,evidence,revision])).rows[0].approved,false);
    await setActor(host);
    assert.deepEqual(await statuses(listing.id),
      [{status:'changes_requested',review_note:'Please add the exact floor.'}]);
    const evidence2 = host+'/listing-document-2';
    await db.exec('reset role');
    await db.query(
      "insert into storage.objects(bucket_id,name) values('housing-documents',$1)",
      [evidence2]);
    await setActor(host);
    await db.query('select public.submit_housing_review($1,$2,$3)',
      [listing.id,evidence2,'QA-123']);
    await setActor(operator);
    const revision2 = (await db.query(
      'select revision from public.operator_housing_reviews() where id=$1',
      [listing.id])).rows[0].revision;
    assert.equal((await db.query(
      'select public.approve_housing_listing($1,$2,$3) approved',
      [listing.id,evidence2,revision])).rows[0].approved,false);
    assert.equal((await db.query(
      'select public.approve_housing_listing($1,$2,$3) approved',
      [listing.id,evidence2,revision2])).rows[0].approved,true);
    await setActor(other);
    assert.equal((await db.query(
      'select published from public.housing_listings where id=$1',[listing.id]))
      .rows[0].published,true);
    // 내용 변경 시 다시 검수 대기가 된다.
    await setActor(host);
    await db.query('update public.housing_listings set price=460000 where id=$1',
      [listing.id]);
    assert.deepEqual(await statuses(listing.id),[{status:'pending',review_note:null}]);
    assert.equal((await db.query(
      'select published from public.housing_listings where id=$1',[listing.id]))
      .rows[0].published,false);
    await setActor(null);
    await assert.rejects(statuses(listing.id),{code:'42501'});
  } finally {
    await db.close();
  }
});
