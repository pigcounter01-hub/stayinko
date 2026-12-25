import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {
  buildExportDocument,downloadExport,exportFilename,isMissingExportRpc,
  loadMyDataExport,messageCount,
} from '../dist/data-export.js';
import {phrase} from '../dist/language.js';

// 운영 적용용 분할 마이그레이션(041000 긴 원본 대신 044000~049000 순서 적용).
const migrationFiles = [
  '20261213044000_my_data_export_helpers.sql',
  '20261213045000_my_data_export_account_posts.sql',
  '20261213046000_my_data_export_messages.sql',
  '20261213047000_my_data_export_listings_saved.sql',
  '20261213048000_my_data_export_reviews_alerts.sql',
  '20261213049000_my_data_export_final.sql',
];
const member = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const post = '33333333-3333-4333-8333-333333333333';
const otherPost = '44444444-4444-4444-8444-444444444444';
const thread = '55555555-5555-4555-8555-555555555555';
const listing = '66666666-6666-4666-8666-666666666666';
const conversation = '77777777-7777-4777-8777-777777777777';

async function exportDb({withTables = true} = {}) {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users(
      id uuid primary key,email text,created_at timestamptz default now(),
      email_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable
      as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
    insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
    values
      ('${member}','me@example.com',now(),
       '{"display_name":"Me","accepted_policy_version":"v1"}'),
      ('${other}','other-secret@example.com',now(),'{}');
  `);
  if (withTables) {
    await db.exec(`
      create schema stayinko_private;
      create table public.member_profiles(
        member_id uuid primary key,nickname text,bio text default '',
        country text default '',city text default '',language text default 'en',
        visibility text default 'private',interests text[] default '{}',
        photo_path text);
      create table public.community_posts(
        id uuid primary key,author_id uuid,category text,subject text,
        body text,topic text default '',region text default '',
        area text default '',recommendation text default '',
        media jsonb default '[]',post_details jsonb default '{}',
        quote_id uuid,is_repost boolean default false,
        review_status text default 'approved',reviewed_at timestamptz,
        room_reconfirmed_at timestamptz,
        moderation_hidden boolean default false,
        created_at timestamptz default now(),edited_at timestamptz);
      create table public.community_replies(
        id uuid primary key default gen_random_uuid(),post_id uuid,
        parent_id uuid,author_id uuid,body text,
        moderation_hidden boolean default false,
        created_at timestamptz default now());
      create table public.member_direct_threads(
        id uuid primary key,member_a uuid,member_b uuid,
        nickname_a text default '',nickname_b text default '',
        updated_at timestamptz default now());
      create table public.member_direct_messages(
        id uuid primary key default gen_random_uuid(),thread_id uuid,
        sender_id uuid,body text,moderation_hidden boolean default false,
        created_at timestamptz default now());
      create table public.housing_listings(
        id uuid primary key,owner_id uuid,name text,city text,type text,
        price integer,deposit integer,station text default '',
        min_months integer default 1,university text default '',
        description text,short_stay boolean default false,
        published boolean default false,photo_paths text[] default '{}',
        moderation_hidden boolean default false,reviewed_at timestamptz,
        created_at timestamptz default now());
      create table public.listing_conversations(
        id uuid primary key,listing_id uuid,guest_id uuid,host_id uuid,
        listing_title text,created_at timestamptz default now());
      create table public.listing_messages(
        id uuid primary key default gen_random_uuid(),conversation_id uuid,
        sender_id uuid,body text,moderation_hidden boolean default false,
        created_at timestamptz default now());
      create table public.saved_community_posts(
        member_id uuid,post_id uuid,saved_at timestamptz default now());
      create table stayinko_private.community_likes(
        post_id uuid,user_id uuid);
      create table public.help_reviews(
        id uuid primary key default gen_random_uuid(),post_id uuid,
        reviewer_id uuid,reviewee_id uuid,rating integer,body text,
        moderation_hidden boolean default false,
        created_at timestamptz default now());
      create table public.member_alerts(
        id uuid primary key default gen_random_uuid(),recipient_id uuid,
        kind text,target_id uuid,title text,read_at timestamptz,
        created_at timestamptz default now());
      create table public.member_follows(
        follower_id uuid,followed_id uuid,
        created_at timestamptz default now());
      create table public.member_blocks(
        blocker_id uuid,blocked_id uuid,nickname_at_block text,
        created_at timestamptz default now());
      create table public.member_alert_mutes(member_id uuid,kind text);
      create table stayinko_private.room_post_review_documents(
        post_id uuid primary key,path text,evidence_type text,
        submitted_at timestamptz default now(),review_note text,
        reviewed_by uuid,reviewed_at timestamptz);
      create table stayinko_private.listing_review_documents(
        listing_id uuid primary key,path text,registration_number text,
        submitted_at timestamptz default now(),review_note text);

      insert into public.member_profiles(member_id,nickname,city,interests)
      values ('${member}','me_nick','Seoul','{Food}'),
             ('${other}','other_nick','Busan','{}');
      insert into public.community_posts(
        id,author_id,category,subject,body,post_details,review_status)
      values ('${post}','${member}','Places to stay','My room','Room body',
              '{"kind":"room"}','pending'),
             ('${otherPost}','${other}','General','Other post','Other body',
              '{}','approved');
      insert into stayinko_private.room_post_review_documents(
        post_id,path,evidence_type,review_note,reviewed_by)
      values ('${post}','${member}/evidence-secret-path','lease',
              'Please add a clearer page.','${other}');
      insert into public.community_replies(post_id,author_id,body)
      values ('${otherPost}','${member}','My reply'),
             ('${post}','${other}','Other reply');
      insert into public.member_direct_threads(
        id,member_a,member_b,nickname_a,nickname_b)
      values ('${thread}','${member}','${other}','me_nick','other_nick');
      insert into public.member_direct_messages(
        thread_id,sender_id,body,created_at)
      values ('${thread}','${member}','Hello from me','2026-12-19T01:00:00Z'),
             ('${thread}','${other}','Hello from other','2026-12-19T01:01:00Z');
      insert into public.housing_listings(
        id,owner_id,name,city,type,price,deposit,description)
      values ('${listing}','${member}','My listing','Seoul','studio',
              500000,1000000,'Listing body');
      insert into stayinko_private.listing_review_documents(
        listing_id,path,registration_number,review_note)
      values ('${listing}','${member}/listing-secret-path',
              'REG-SECRET-123','Add the registration page.');
      insert into public.listing_conversations(
        id,listing_id,guest_id,host_id,listing_title)
      values ('${conversation}','${listing}','${other}','${member}',
              'My listing');
      insert into public.listing_messages(
        conversation_id,sender_id,body,created_at)
      values ('${conversation}','${other}','Is it available?',
              '2026-12-19T02:00:00Z'),
             ('${conversation}','${member}','Yes it is.',
              '2026-12-19T02:01:00Z');
      insert into public.saved_community_posts(member_id,post_id)
      values ('${member}','${otherPost}'),('${other}','${post}');
      insert into stayinko_private.community_likes(post_id,user_id)
      values ('${otherPost}','${member}');
      insert into public.help_reviews(post_id,reviewer_id,reviewee_id,rating,body)
      values ('${otherPost}','${member}','${other}',5,'Thanks for help'),
             ('${post}','${other}','${member}',4,'Great guest');
      insert into public.member_alerts(recipient_id,kind,target_id,title)
      values ('${member}','post_reply','${post}','My room'),
             ('${other}','post_reply','${otherPost}','Other post');
      insert into public.member_follows(follower_id,followed_id)
      values ('${member}','${other}'),('${other}','${member}');
      insert into public.member_blocks(blocker_id,blocked_id,nickname_at_block)
      values ('${member}','${other}','blocked_nick');
      insert into public.member_alert_mutes(member_id,kind)
      values ('${member}','post_like');
    `);
  }
  for (const file of migrationFiles) {
    const sql = await readFile(
      new URL(`../supabase/migrations/${file}`,import.meta.url),'utf8');
    assert.ok(sql.split('\n').length <= 150,`${file} over 150 lines`);
    await db.exec(sql);
  }
  // 멱등: 같은 순서로 두 번 적용해도 된다.
  for (const file of migrationFiles) {
    await db.exec(await readFile(
      new URL(`../supabase/migrations/${file}`,import.meta.url),'utf8'));
  }
  return db;
}

async function setActor(db,id) {
  await db.exec(id ? 'set role authenticated' : 'set role anon');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",
    [id || '']);
}

test('export_my_data returns only my records without evidence or other private data',async () => {
  const db = await exportDb();
  try {
    // 비로그인은 거부되고, 실행 권한은 authenticated에만 있다.
    await setActor(db,null);
    await assert.rejects(db.query('select public.export_my_data()'),
      {code:'42501'});
    await db.exec('reset role');
    const privileges = (await db.query(`
      select has_function_privilege('authenticated',
               'public.export_my_data()','execute') as member_can,
             has_function_privilege('anon',
               'public.export_my_data()','execute') as anon_can
    `)).rows[0];
    assert.deepEqual(privileges,{member_can:true,anon_can:false});

    await setActor(db,member);
    const data = (await db.query(
      'select public.export_my_data() as data')).rows[0].data;
    assert.equal(data.format,'stayinko-my-data');
    assert.equal(data.account.email,'me@example.com');
    assert.equal(data.account.display_name,'Me');
    assert.equal(data.profile.nickname,'me_nick');
    assert.equal(data.posts.length,1);
    assert.equal(data.posts[0].subject,'My room');
    assert.equal(data.posts[0].evidence_review.status,'pending');
    assert.equal(data.posts[0].evidence_review.evidence_type,'lease');
    assert.equal(data.posts[0].evidence_review.review_note,
      'Please add a clearer page.');
    assert.deepEqual(data.replies.map(row => row.body),['My reply']);
    assert.equal(data.replies[0].post_subject,'Other post');
    assert.equal(data.member_messages.length,1);
    assert.equal(data.member_messages[0].with_nickname,'other_nick');
    assert.deepEqual(
      data.member_messages[0].messages.map(row => row.from_me),
      [true,false]);
    assert.equal(data.listing_messages[0].my_role,'host');
    assert.equal(data.listing_messages[0].with_nickname,'other_nick');
    assert.equal(data.listings[0].evidence_review.status,'changes_requested');
    assert.deepEqual(data.saved_posts.map(row => row.post_subject),
      ['Other post']);
    assert.equal(data.liked_posts.length,1);
    assert.equal(data.help_reviews_written[0].reviewee_nickname,'other_nick');
    assert.equal(data.help_reviews_received[0].reviewer_nickname,'other_nick');
    assert.equal(data.notifications.length,1);
    assert.equal(data.connections.following[0].nickname,'other_nick');
    assert.equal(data.connections.followers[0].nickname,'other_nick');
    assert.equal(data.blocked_members[0].nickname,'blocked_nick');
    assert.deepEqual(data.muted_notification_kinds,['post_like']);

    // 증빙 파일·경로·등록번호, 다른 회원 이메일·ID는 어디에도 없다.
    const serialized = JSON.stringify(data);
    for (const secret of ['evidence-secret-path','listing-secret-path',
      'REG-SECRET-123','other-secret@example.com',other,'Other reply']) {
      assert.equal(serialized.includes(secret),false,secret);
    }

    // 다른 회원으로 조회하면 그 회원 기록만 나온다.
    await setActor(db,other);
    const otherData = (await db.query(
      'select public.export_my_data() as data')).rows[0].data;
    assert.equal(otherData.posts[0].subject,'Other post');
    assert.equal(JSON.stringify(otherData).includes('me@example.com'),false);
  } finally {
    await db.close();
  }
});

test('export migration applies and returns empty sections without tables',async () => {
  const db = await exportDb({withTables:false});
  try {
    await setActor(db,member);
    const data = (await db.query(
      'select public.export_my_data() as data')).rows[0].data;
    assert.equal(data.account.email,'me@example.com');
    assert.equal(data.profile,null);
    assert.deepEqual(data.posts,[]);
    assert.deepEqual(data.replies,[]);
    assert.deepEqual(data.member_messages,[]);
    assert.deepEqual(data.connections,{following:[],followers:[]});
  } finally {
    await db.close();
  }
});

test('export document counts, filename and download wiring',async () => {
  const documentData = buildExportDocument({
    account:{email:'me@example.com'},
    posts:[{id:'1'}],
    replies:[{id:'2'},{id:'3'}],
    member_messages:[{messages:[{},{}]}],
    listing_messages:[{messages:[{}]}],
    connections:{following:[{}],followers:[{},{}]},
  },{source:'server'});
  assert.equal(documentData.section_counts.posts,1);
  assert.equal(documentData.section_counts.replies,2);
  assert.equal(documentData.section_counts.messages,3);
  assert.equal(documentData.section_counts.connections,3);
  assert.equal(messageCount(documentData),3);
  assert.equal(exportFilename(new Date(2026,11,19,8,5)),
    'stayinko-my-data-20261219-0805.json');
  assert.equal(isMissingExportRpc({code:'PGRST202'}),true);
  assert.equal(isMissingExportRpc(
    {message:'Could not find the function public.export_my_data'}),true);
  assert.equal(isMissingExportRpc({code:'42501',message:'denied'}),false);

  let clicked = null;
  let revoked = null;
  const link = {click(){ clicked = this.download; },remove(){}};
  const filename = downloadExport(documentData,{
    BlobClass:class { constructor(parts,options) {
      this.parts = parts; this.options = options;
    } },
    urlApi:{
      createObjectURL:() => 'blob:test',
      revokeObjectURL:url => { revoked = url; },
    },
    documentRef:{
      createElement:() => link,
      body:{append(){}},
    },
    date:new Date(2026,11,19,8,5),
  });
  assert.equal(filename,'stayinko-my-data-20261219-0805.json');
  assert.equal(clicked,filename);
  assert.equal(link.href,'blob:test');
  await new Promise(resolve => setTimeout(resolve,10));
  assert.equal(revoked,null); // 해제 지연으로 저장이 취소되지 않는다.
});

test('fallback export runs before the migration and marks missing sections',async () => {
  const rowsByTable = {
    member_profiles:[{nickname:'me_nick'}],
    community_posts:[{id:post,subject:'My room'}],
    housing_listings:[],
    saved_community_posts:[],
    help_reviews:[],
    member_alerts:[],
    member_follows:[],
    member_blocks:[],
    member_alert_mutes:[{kind:'post_like'}],
    listing_conversations:[],
    member_direct_messages:[],
    listing_messages:[],
  };
  const builder = table => {
    const query = {
      single:false,
      select(){ return this; },
      eq(){ return this; },
      order(){ return this; },
      in(){ return this; },
      range(){ return this; },
      maybeSingle(){ this.single = true; return this; },
      abortSignal(){
        const rows = rowsByTable[table] || [];
        return Promise.resolve({
          data:this.single ? rows[0] ?? null : rows,error:null,
        });
      },
    };
    return query;
  };
  const client = {
    rpc(name) {
      return {abortSignal:() => Promise.resolve(name === 'export_my_data'
        ? {data:null,error:{code:'PGRST202',
            message:'Could not find the function public.export_my_data'}}
        : {data:[],error:null})};
    },
    from:builder,
  };
  const user = {id:member,email:'me@example.com',user_metadata:{}};
  const documentData = await loadMyDataExport(client,user);
  assert.equal(documentData.export_source,'fallback');
  assert.equal(documentData.account.email,'me@example.com');
  assert.equal(documentData.profile.nickname,'me_nick');
  assert.equal(documentData.posts.length,1);
  assert.ok(documentData.unavailable_sections.includes('replies'));
  assert.ok(documentData.unavailable_sections.includes('liked_posts'));
  assert.deepEqual(documentData.muted_notification_kinds,['post_like']);
});

test('My page download UI is wired, translated and mobile-safe',async () => {
  const app = await readFile(new URL('../dist/app.js',import.meta.url),'utf8');
  const css = await readFile(new URL('../dist/style.css',import.meta.url),'utf8');
  const sql = (await Promise.all(migrationFiles.map(file => readFile(
    new URL(`../supabase/migrations/${file}`,import.meta.url),'utf8')))).join('\n');
  assert.match(app,/data-data-export/);
  assert.match(app,/module\.mountDataExport\(dataExport\)/);
  assert.match(css,/\.data-export\{max-width:100%;box-sizing:border-box;overflow-wrap:anywhere\}/);
  assert.match(css,/\.data-export \.button\{max-width:100%;white-space:normal/);
  // 서버 조회는 auth.uid() 기준이고 증빙 경로·등록번호 컬럼을 읽지 않는다.
  assert.match(sql,/member uuid := auth\.uid\(\)/);
  assert.match(sql,/security definer/);
  assert.doesNotMatch(sql,/d\.path|\.registration_number/);
  for (const english of [
    'Download my data',
    'Get a JSON file with your profile, posts, replies and messages. Evidence documents and other members’ private information are not included.',
    'Preparing your file…',
    'Your data file was downloaded. Keep it somewhere safe.',
    'Downloaded a partial file. Some sections could not be included yet. Please try again later for a complete file.',
    'Could not prepare your data file. Please try again.',
    'You can download a JSON file of your profile, posts, replies and messages from Settings. Evidence documents and other members’ private information are not included in the file.',
  ]) {
    assert.notEqual(phrase(english,'ko'),english,english);
  }
});
