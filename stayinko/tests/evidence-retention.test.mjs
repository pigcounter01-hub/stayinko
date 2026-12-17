import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';

const read = path => readFile(new URL('../'+path, import.meta.url), 'utf8');

test('retention notice, author deletion, and account deletion wiring are in the UI', async () => {
  const app = await read('dist/app.js');
  const data = await read('dist/community-data.js');
  const operator = await read('dist/help-operator.js');
  const accountDeletion = await read('dist/account-deletion.js');
  const language = await read('dist/language.js');
  assert.match(app, /until you delete your account or ask us to delete it/);
  assert.match(app, /data-post-action="delete-evidence"/);
  assert.match(data, /request_my_room_post_evidence_deletion/);
  assert.match(data, /confirm_my_room_post_evidence_deletion/);
  assert.match(operator, /operator_account_deletion_evidence/);
  assert.match(operator, /operator_confirm_account_deletion_evidence/);
  assert.match(accountDeletion, /set_account_deletion_request/);
  for (const english of [
    'Delete evidence document',
    'Cancel account deletion request',
    'When your account is deleted, your room post evidence documents are deleted too.',
  ]) {
    assert.equal(language.includes(`"${english}":`), true, english);
  }
});

test('migration applies on a sparse schema and enforces evidence retention rules', async () => {
  const db = new PGlite();
  const operator = '11111111-1111-4111-8111-111111111111';
  const author = '22222222-2222-4222-8222-222222222222';
  const outsider = '33333333-3333-4333-8333-333333333333';
  const leaving = '44444444-4444-4444-8444-444444444444';
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create schema storage;
      create schema stayinko_private;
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
      grant select,insert,delete on storage.objects to authenticated;
      create table stayinko_private.help_operators(
        user_id uuid primary key references auth.users(id));
      create table public.community_posts(
        id uuid primary key default gen_random_uuid(),
        author_id uuid not null references auth.users(id) on delete cascade,
        subject text not null default '',body text not null default '',
        post_details jsonb not null default '{}',
        moderation_hidden boolean not null default false,
        review_status text not null default 'approved',
        reviewed_at timestamptz,
        created_at timestamptz not null default now());
      alter table public.community_posts enable row level security;
      create table stayinko_private.room_post_review_documents(
        post_id uuid primary key references public.community_posts(id) on delete cascade,
        path text not null unique,
        evidence_type text not null check (evidence_type in ('lease','business','other')),
        consent_at timestamptz not null,
        submitted_at timestamptz not null default now(),
        review_note text,
        reviewed_by uuid references auth.users(id) on delete set null,
        reviewed_at timestamptz);
    `);
    await db.query('insert into auth.users(id,email) values($1,$5),($2,$6),($3,$7),($4,$8)',
      [operator,author,outsider,leaving,'op@example.com','a@example.com','o@example.com','l@example.com']);
    await db.query('insert into stayinko_private.help_operators(user_id) values($1)',[operator]);

    const room = (await db.query(
      `insert into public.community_posts(author_id,subject,body,post_details,review_status,reviewed_at)
       values($1,'Room','Body','{"kind":"room","neighborhood":"Sinchon","rent":500000}','approved',now())
       returning id`,[author])).rows[0];
    const evidencePath = author+'/lease.pdf';
    await db.query("insert into storage.objects(bucket_id,name) values('housing-documents',$1)",
      [evidencePath]);
    await db.query(
      `insert into stayinko_private.room_post_review_documents(
         post_id,path,evidence_type,consent_at,reviewed_by,reviewed_at)
       values($1,$2,'lease',now(),$3,now())`,[room.id,evidencePath,operator]);

    const migration = await read('supabase/migrations/20261213031000_room_evidence_retention.sql');
    await db.exec(migration);
    // 두 번 적용해도 깨지지 않아야 한다(멱등).
    await db.exec(migration);

    async function setActor(id) {
      await db.exec(id ? 'set role authenticated' : 'set role anon');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id || '']);
    }

    // 타인은 작성자 증빙 삭제를 요청·확정할 수 없다.
    await setActor(outsider);
    await assert.rejects(
      db.query('select public.request_my_room_post_evidence_deletion($1)',[room.id]),
      {code:'42501'});
    assert.equal((await db.query(
      'select public.confirm_my_room_post_evidence_deletion($1,$2) ok',[room.id,evidencePath]))
      .rows[0].ok,false);

    // 작성자가 삭제를 요청하면 글은 즉시 확인 대기(비공개)가 된다.
    await setActor(author);
    assert.equal((await db.query(
      'select public.request_my_room_post_evidence_deletion($1) path',[room.id]))
      .rows[0].path,evidencePath);
    await db.exec('reset role');
    assert.equal((await db.query(
      'select review_status from public.community_posts where id=$1',[room.id]))
      .rows[0].review_status,'pending');

    // 파일 삭제 확정 후에는 기록만 남고 확인 기록은 유지된다.
    await setActor(author);
    assert.equal((await db.query(
      'select public.confirm_my_room_post_evidence_deletion($1,$2) ok',[room.id,evidencePath]))
      .rows[0].ok,true);
    const status = (await db.query(
      'select status,evidence_deleted from public.my_room_post_review_statuses($1)',
      [[room.id]])).rows[0];
    assert.deepEqual(status,{status:'evidence_needed',evidence_deleted:true});
    await db.exec('reset role');
    const record = (await db.query(
      `select path,deleted_at is not null as deleted,deletion_reason,
              reviewed_by,reviewed_at is not null as reviewed
         from stayinko_private.room_post_review_documents where post_id=$1`,[room.id])).rows[0];
    assert.deepEqual(record,{
      path:null,deleted:true,deletion_reason:'author_request',
      reviewed_by:operator,reviewed:true,
    });
    // 이미 삭제된 증빙은 다시 삭제할 수 없다.
    await setActor(author);
    await assert.rejects(
      db.query('select public.request_my_room_post_evidence_deletion($1)',[room.id]),
      {code:'22023'});

    // 재제출하면 삭제 기록이 지워지고 확인 대기가 된다.
    await db.exec('reset role');
    const newPath = author+'/lease2.pdf';
    await db.query("insert into storage.objects(bucket_id,name) values('housing-documents',$1)",
      [newPath]);
    await setActor(author);
    await db.query('select public.submit_room_post_review($1,$2,$3,true)',
      [room.id,newPath,'lease']);
    await db.exec('reset role');
    const resubmitted = (await db.query(
      `select path,deleted_at,deletion_reason
         from stayinko_private.room_post_review_documents where post_id=$1`,[room.id])).rows[0];
    assert.deepEqual(resubmitted,{path:newPath,deleted_at:null,deletion_reason:null});

    // 계정 삭제: 증빙이 남아 있으면 완료 전에 증빙 삭제를 요구한다.
    const leavingRoom = (await db.query(
      `insert into public.community_posts(author_id,subject,body,post_details,review_status)
       values($1,'Room','Body','{"kind":"room"}','approved') returning id`,[leaving])).rows[0];
    const leavingPath = leaving+'/business.pdf';
    await db.query("insert into storage.objects(bucket_id,name) values('housing-documents',$1)",
      [leavingPath]);
    await db.query(
      `insert into stayinko_private.room_post_review_documents(
         post_id,path,evidence_type,consent_at)
       values($1,$2,'business',now())`,[leavingRoom.id,leavingPath]);
    await setActor(leaving);
    const requestedAt = (await db.query(
      'select public.set_account_deletion_request(true) requested_at')).rows[0].requested_at;
    assert.ok(requestedAt);

    // 운영자가 아니면 계정 삭제 증빙 목록을 볼 수 없다.
    await setActor(outsider);
    await assert.rejects(
      db.query('select * from public.operator_account_deletion_evidence($1)',[leaving]),
      {code:'42501'});

    await setActor(operator);
    assert.equal((await db.query(
      'select public.operator_complete_account_deletion($1,$2) result',[leaving,requestedAt]))
      .rows[0].result,'evidence_deletion_required');
    const evidence = (await db.query(
      'select post_id,path from public.operator_account_deletion_evidence($1)',[leaving])).rows;
    assert.deepEqual(evidence,[{post_id:leavingRoom.id,path:leavingPath}]);
    assert.equal((await db.query(
      'select public.operator_confirm_account_deletion_evidence($1,$2) n',
      [leaving,[leavingPath]])).rows[0].n,1);
    await db.exec('reset role');
    const leavingRecord = (await db.query(
      `select path,deletion_reason from stayinko_private.room_post_review_documents
        where post_id=$1`,[leavingRoom.id])).rows[0];
    assert.deepEqual(leavingRecord,{path:null,deletion_reason:'account_deletion'});
    // 파일 자체를 지운 뒤에야 계정 삭제가 완료된다.
    await db.query("delete from storage.objects where bucket_id='housing-documents' and name=$1",
      [leavingPath]);
    await setActor(operator);
    assert.equal((await db.query(
      'select public.operator_complete_account_deletion($1,$2) result',[leaving,requestedAt]))
      .rows[0].result,'completed');
    await db.exec('reset role');
    assert.equal((await db.query('select count(*)::integer n from auth.users where id=$1',
      [leaving])).rows[0].n,0);
  } finally {
    await db.close();
  }
});
