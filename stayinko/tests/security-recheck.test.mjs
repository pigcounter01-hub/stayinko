import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

const migrations=new URL('../supabase/migrations/',import.meta.url);
const owner='11111111-1111-4111-8111-111111111111';
const other='22222222-2222-4222-8222-222222222222';
const operator='33333333-3333-4333-8333-333333333333';

test('storage reads follow visibility and deletion status is operator-only',async()=>{
  const db=new PGlite();
  try{
    await db.exec(`
      create role anon; create role authenticated;
      grant create on schema public to public, authenticated;
      create schema auth; create schema storage;
      create table auth.users(id uuid primary key,email text,created_at timestamptz default now(),email_confirmed_at timestamptz);
      create function auth.uid() returns uuid language sql stable
      as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
      grant usage on schema auth to authenticated,anon;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb);
      create function storage.foldername(path text) returns text[] language sql immutable
      as $stub$ select (string_to_array(path,'/'))[1:cardinality(string_to_array(path,'/'))-1] $stub$;
    `);
    for(const file of (await readdir(migrations)).filter(n=>n.endsWith('.sql')).sort()){
      await db.exec(await readFile(new URL(file,migrations),'utf8'));
    }
    // 전 테이블 RLS, private 스키마 직접 접근 불가, 운영자 함수 가드
    const noRls=await db.query(`select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname in('public','stayinko_private') and c.relkind='r' and not c.relrowsecurity`);
    assert.deepEqual(noRls.rows,[]);
    const unguarded=await db.query(`select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.proname like 'operator\\_%'
        and pg_get_functiondef(p.oid) not like '%help_operators%'
        and pg_get_functiondef(p.oid) not like '%is_help_operator%'`);
    assert.deepEqual(unguarded.rows,[]);
    const buckets=await db.query('select id from storage.buckets where public');
    assert.deepEqual(buckets.rows,[]);

    await db.query('insert into auth.users(id) values($1),($2),($3)',[owner,other,operator]);
    await db.query('insert into stayinko_private.help_operators(user_id) values($1)',[operator]);
    const privatePhoto=owner+'/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const publicPhoto=owner+'/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    await db.query(`insert into public.member_profiles(member_id,nickname,visibility,photo_path)
      values($1,'owner','private',$2)`,[owner,privatePhoto]);
    await db.exec(`alter table storage.objects enable row level security;
      grant usage on schema storage to anon,authenticated;
      grant select on storage.objects to anon,authenticated;
      grant execute on function storage.foldername(text) to anon,authenticated;
      grant select on public.housing_listings to anon;`);
    await db.query(`insert into storage.objects(bucket_id,name,metadata) values
      ('profile-photos',$1,'{"mimetype":"image/jpeg"}'),
      ('profile-photos',$2,'{"mimetype":"image/jpeg"}'),
      ('housing-photos',$3,'{"mimetype":"image/jpeg"}'),
      ('community-media',$4,'{"mimetype":"image/jpeg"}')`,
      [privatePhoto,publicPhoto,owner+'/listing.jpg',owner+'/room.jpg']);
    const setActor=async id=>{
      await db.exec(id?'set role authenticated':'set role anon');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id||'']);
    };
    const canRead=async name=>(await db.query(
      'select count(*)::int c from storage.objects where name=$1',[name])).rows[0].c===1;

    await setActor(null);
    assert.equal(await canRead(privatePhoto),false,'anon must not read a private profile photo');
    await setActor(other);
    assert.equal(await canRead(privatePhoto),false,'members must not read a private profile photo');
    await db.exec('reset role');
    await db.query("update public.member_profiles set visibility='public',photo_path=$1 where member_id=$2",[publicPhoto,owner]);
    await setActor(null);
    assert.equal(await canRead(publicPhoto),true,'public profile photo stays readable');

    // 숨긴 매물 사진
    await db.exec('reset role');
    await db.query(`insert into public.housing_listings(owner_id,name,published,moderation_hidden,photo_paths,reviewed_at,city,type,price,deposit,description)
      values($1,'hidden stay',true,true,array[$2],now(),'Seoul','studio',500000,1000000,'stay')`,[owner,owner+'/listing.jpg']);
    await setActor(other);
    assert.equal(await canRead(owner+'/listing.jpg'),false,'hidden listing photo must not be readable');

    // 심사 대기 방 글 사진 (사진 자체는 승인 상태여도)
    await db.exec('reset role');
    await db.query(`insert into stayinko_private.community_photo_reviews(path,status,owner_id)
      values($1,'approved',$2) on conflict (path) do update set status='approved'`,[owner+'/room.jpg',owner]);
    await db.query(`insert into public.community_posts(author_id,category,subject,body,media,post_details,review_status)
      values($1,'Places to stay','Room','room',jsonb_build_array(jsonb_build_object('path',$2::text,'type','image/jpeg')),
             '{"kind":"room","neighborhood":"Sinchon","rent":500000,"deposit":1000000,"available":"2027-01-01"}'::jsonb,'pending')`,[owner,owner+'/room.jpg']);
    await setActor(other);
    assert.equal(await canRead(owner+'/room.jpg'),false,'pending room post photo must not be readable');
    await setActor(owner);
    assert.equal(await canRead(owner+'/room.jpg'),true,'author keeps reading own room photo');

    // 탈퇴 상태 조회는 운영자만
    await db.exec('reset role');
    await db.query('insert into stayinko_private.account_deletion_requests(member_id) values($1)',[owner]);
    await setActor(other);
    assert.equal((await db.query('select public.is_deletion_requested_member($1) v',[owner])).rows[0].v,false);
    await setActor(operator);
    assert.equal((await db.query('select public.is_deletion_requested_member($1) v',[owner])).rows[0].v,true);
  }finally{await db.close();}
});
