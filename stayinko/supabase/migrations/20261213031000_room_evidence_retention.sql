-- 기획 v2: 방 글 증빙 보관 정책(2026-12-17 사용자 결정).
-- 증빙 파일은 작성자가 계정을 삭제하거나 직접 삭제를 요청할 때까지 보관하고,
-- 그때 삭제한다. 기간이 지나면 자동으로 삭제하지 않는다.
-- 작성자가 증빙을 삭제하면 글은 증빙 재제출이 필요한 확인 대기 상태가 되고,
-- 공개 중이던 글은 비공개로 돌아간다. 확인 기록(확인자·확인일·결과 메모)은
-- 파일 삭제 후에도 남긴다. 계정 삭제 처리 시에도 증빙 파일을 함께 삭제한다.
--
-- 운영 DB는 저장소 마이그레이션을 전부 적용한 상태가 아닐 수 있어,
-- 전제 객체가 있는 환경과 없는 환경 모두에서 적용되는 조건부·멱등 SQL로 둔다.

create schema if not exists stayinko_private;

create table if not exists stayinko_private.help_operators (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table stayinko_private.help_operators enable row level security;
revoke all on stayinko_private.help_operators from public,anon,authenticated;

alter table public.community_posts
  add column if not exists review_status text not null default 'approved'
    check (review_status in ('pending','approved','rejected')),
  add column if not exists reviewed_at timestamptz,
  add column if not exists room_reconfirmed_at timestamptz;

create table if not exists stayinko_private.room_post_review_documents (
  post_id uuid primary key references public.community_posts(id) on delete cascade,
  path text unique,
  evidence_type text not null check (evidence_type in ('lease','business','other')),
  consent_at timestamptz not null,
  submitted_at timestamptz not null default now(),
  review_note text check (char_length(btrim(review_note)) between 5 and 1000),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz
);
alter table stayinko_private.room_post_review_documents
  add column if not exists deletion_requested_at timestamptz,
  add column if not exists deleted_at timestamptz,
  add column if not exists deletion_reason text
    check (deletion_reason in ('author_request','account_deletion'));
-- 파일이 삭제되면 path를 비워 기록만 남긴다.
alter table stayinko_private.room_post_review_documents
  alter column path drop not null;
alter table stayinko_private.room_post_review_documents enable row level security;
revoke all on stayinko_private.room_post_review_documents from public,anon,authenticated;

create or replace function public.is_help_operator()
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from stayinko_private.help_operators where user_id=auth.uid());
$$;
revoke all on function public.is_help_operator() from public;
grant execute on function public.is_help_operator() to anon,authenticated;

-- 증빙 파일 삭제 권한: 본인 폴더이거나, 운영자이면서 등록된 증빙 파일일 때만.
do $$
begin
  if to_regclass('storage.objects') is not null and not exists (
    select 1 from pg_policies
     where schemaname='storage' and tablename='objects'
       and policyname='Owners and operators delete housing evidence'
  ) then
    create policy "Owners and operators delete housing evidence" on storage.objects
      for delete to authenticated
      using (bucket_id='housing-documents'
             and ((storage.foldername(name))[1]=auth.uid()::text
                  or (exists(select 1 from stayinko_private.help_operators
                               where user_id=auth.uid())
                      and exists(select 1
                                   from stayinko_private.room_post_review_documents
                                  where path=name))));
  end if;
end;
$$;

-- 재제출하면 삭제 기록을 지우고 다시 확인 대기가 된다.
create or replace function public.submit_room_post_review(
  p_post uuid,p_path text,p_evidence_type text,p_consent boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  if p_consent is distinct from true then
    raise exception 'Consent is required' using errcode='PT422';
  end if;
  if p_evidence_type not in ('lease','business','other') then
    raise exception 'Evidence type is invalid' using errcode='22023';
  end if;
  perform 1 from public.community_posts
   where id=p_post and author_id=auth.uid() and post_details->>'kind'='room' for update;
  if not found then raise exception 'Access denied' using errcode='42501'; end if;
  if (storage.foldername(p_path))[1] is distinct from auth.uid()::text or not exists (
    select 1 from storage.objects where bucket_id='housing-documents' and name=p_path
  ) then raise exception 'Evidence missing' using errcode='22023'; end if;
  insert into stayinko_private.room_post_review_documents(
    post_id,path,evidence_type,consent_at)
  values(p_post,p_path,p_evidence_type,now())
  on conflict(post_id) do update
    set path=excluded.path,evidence_type=excluded.evidence_type,
        consent_at=excluded.consent_at,submitted_at=now(),
        review_note=null,reviewed_by=null,reviewed_at=null,
        deletion_requested_at=null,deleted_at=null,deletion_reason=null;
  update public.community_posts
     set review_status='pending',reviewed_at=null,room_reconfirmed_at=null
   where id=p_post;
end;
$$;

-- 운영자 심사 목록에는 삭제된 증빙을 올리지 않는다.
create or replace function public.operator_room_post_reviews()
returns table(id uuid,subject text,body text,post_details jsonb,
              evidence_type text,path text,submitted_at timestamptz,revision text)
language plpgsql security definer set search_path='' as $$
begin
  if not public.is_help_operator() then
    raise exception 'Access denied' using errcode='42501';
  end if;
  return query
    select p.id,p.subject,p.body,p.post_details,d.evidence_type,d.path,d.submitted_at,
           md5(to_jsonb(p)::text || d.path || extract(epoch from d.submitted_at)::text)
    from public.community_posts p
    join stayinko_private.room_post_review_documents d on d.post_id=p.id
    where p.review_status='pending' and d.path is not null and d.deleted_at is null
    order by d.submitted_at,p.id limit 50;
end;
$$;

-- 작성자 증빙 삭제 1단계: 글을 즉시 확인 대기(비공개)로 돌리고 삭제할
-- 파일 경로를 돌려준다. 클라이언트가 storage에서 파일을 지운 뒤 2단계를
-- 호출한다. 중간에 실패해도 글은 비공개 상태로 남아 다시 시도할 수 있다.
create or replace function public.request_my_room_post_evidence_deletion(p_post uuid)
returns text language plpgsql security definer set search_path='' as $$
declare
  evidence_path text;
begin
  if auth.uid() is null then
    raise exception 'Sign-in required' using errcode='42501';
  end if;
  perform 1 from public.community_posts
   where id=p_post and author_id=auth.uid() and post_details->>'kind'='room' for update;
  if not found then raise exception 'Access denied' using errcode='42501'; end if;
  select path into evidence_path
    from stayinko_private.room_post_review_documents
   where post_id=p_post and path is not null and deleted_at is null
   for update;
  if evidence_path is null then
    raise exception 'No evidence document to delete' using errcode='22023';
  end if;
  update stayinko_private.room_post_review_documents
     set deletion_requested_at=coalesce(deletion_requested_at,now())
   where post_id=p_post;
  update public.community_posts
     set review_status='pending',reviewed_at=null,room_reconfirmed_at=null
   where id=p_post;
  return evidence_path;
end;
$$;

-- 작성자 증빙 삭제 2단계: 파일 삭제가 끝났음을 기록한다. 확인 기록은 남긴다.
create or replace function public.confirm_my_room_post_evidence_deletion(
  p_post uuid,p_path text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then
    raise exception 'Sign-in required' using errcode='42501';
  end if;
  update stayinko_private.room_post_review_documents d
     set path=null,deleted_at=now(),deletion_reason='author_request'
    from public.community_posts p
   where p.id=p_post and p.author_id=auth.uid()
     and d.post_id=p.id and d.path=p_path and d.deleted_at is null;
  return found;
end;
$$;

-- 내 방 글 상태에 증빙 삭제 여부를 함께 돌려준다.
create or replace function public.room_reconfirmation_interval()
returns interval language sql immutable set search_path='' as $$
  select interval '14 days';
$$;
revoke all on function public.room_reconfirmation_interval() from public;
grant execute on function public.room_reconfirmation_interval() to anon,authenticated;

drop function if exists public.my_room_post_review_statuses(uuid[]);
create function public.my_room_post_review_statuses(p_posts uuid[])
returns table(id uuid,status text,review_note text,submitted_at timestamptz,
              reconfirmed_at timestamptz,reconfirm_due_at timestamptz,
              reconfirmation_needed boolean,evidence_deleted boolean)
language sql stable security definer set search_path='' as $$
  select p.id,
         case when p.review_status='pending'
                   and (d.post_id is null or d.deleted_at is not null)
              then 'evidence_needed' else p.review_status end,
         d.review_note,d.submitted_at,p.room_reconfirmed_at,
         coalesce(p.room_reconfirmed_at,p.reviewed_at,p.created_at)
           + public.room_reconfirmation_interval(),
         p.review_status='approved'
           and p.post_details->>'status' is distinct from 'taken'
           and coalesce(p.room_reconfirmed_at,p.reviewed_at,p.created_at)
             <= now() - public.room_reconfirmation_interval(),
         d.deleted_at is not null
  from public.community_posts p
  left join stayinko_private.room_post_review_documents d on d.post_id=p.id
  where p.author_id=auth.uid() and p.post_details->>'kind'='room'
    and p.id=any(p_posts[1:100]);
$$;

-- 계정 삭제 요청 흐름이 없는 환경에서도 동작하게 한다.
create table if not exists stayinko_private.account_deletion_requests (
  member_id uuid primary key references auth.users(id) on delete cascade,
  requested_at timestamptz not null default now()
);
alter table stayinko_private.account_deletion_requests enable row level security;
revoke all on stayinko_private.account_deletion_requests from public,anon,authenticated;

create table if not exists stayinko_private.account_deletion_audit (
  id uuid primary key default gen_random_uuid(),
  requested_at timestamptz not null,
  completed_at timestamptz not null default now(),
  operator_id uuid references auth.users(id) on delete set null
);
alter table stayinko_private.account_deletion_audit enable row level security;
revoke all on stayinko_private.account_deletion_audit from public,anon,authenticated;

create or replace function public.set_account_deletion_request(p_requested boolean)
returns timestamptz language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid();
begin
 if actor is null then raise exception 'Sign-in required' using errcode='42501'; end if;
 if p_requested is null then raise exception 'Invalid request' using errcode='22023'; end if;
 if p_requested then
  insert into stayinko_private.account_deletion_requests(member_id) values(actor)
  on conflict(member_id) do nothing;
 else
  delete from stayinko_private.account_deletion_requests where member_id=actor;
 end if;
 return (select requested_at from stayinko_private.account_deletion_requests where member_id=actor);
end;
$$;

create or replace function public.account_deletion_request()
returns timestamptz language sql stable security definer set search_path='' as $$
 select requested_at from stayinko_private.account_deletion_requests where member_id=auth.uid();
$$;

create or replace function public.operator_account_deletion_requests()
returns table(member_id uuid,requested_at timestamptz)
language plpgsql security definer set search_path='' as $$
begin
 if not public.is_help_operator() then
  raise exception 'Access denied' using errcode='42501';
 end if;
 return query select r.member_id,r.requested_at
   from stayinko_private.account_deletion_requests r
  order by r.requested_at,r.member_id limit 100;
end;
$$;

-- 계정 삭제 처리 1단계: 삭제 요청한 회원의 증빙 파일 목록(운영자만).
create or replace function public.operator_account_deletion_evidence(p_member uuid)
returns table(post_id uuid,path text)
language plpgsql security definer set search_path='' as $$
begin
 if not public.is_help_operator() then
  raise exception 'Access denied' using errcode='42501';
 end if;
 if not exists(select 1 from stayinko_private.account_deletion_requests
                where member_id=p_member) then
  raise exception 'No account deletion request' using errcode='22023';
 end if;
 return query
   select d.post_id,d.path
     from stayinko_private.room_post_review_documents d
     join public.community_posts p on p.id=d.post_id
    where p.author_id=p_member and d.path is not null and d.deleted_at is null;
end;
$$;

-- 계정 삭제 처리 2단계: 파일 삭제 완료를 기록한다. 확인 기록은 남긴다.
create or replace function public.operator_confirm_account_deletion_evidence(
  p_member uuid,p_paths text[])
returns integer language plpgsql security definer set search_path='' as $$
declare
  updated integer;
begin
 if not public.is_help_operator() then
  raise exception 'Access denied' using errcode='42501';
 end if;
 if not exists(select 1 from stayinko_private.account_deletion_requests
                where member_id=p_member) then
  raise exception 'No account deletion request' using errcode='22023';
 end if;
 update stayinko_private.room_post_review_documents d
    set path=null,deleted_at=now(),deletion_reason='account_deletion',
        deletion_requested_at=coalesce(d.deletion_requested_at,now())
   from public.community_posts p
  where p.id=d.post_id and p.author_id=p_member
    and d.path=any(coalesce(p_paths,array[]::text[])) and d.deleted_at is null;
 get diagnostics updated = row_count;
 update public.community_posts
    set review_status='pending',reviewed_at=null,room_reconfirmed_at=null
  where author_id=p_member and post_details->>'kind'='room'
    and id in (select post_id from stayinko_private.room_post_review_documents
                where deletion_reason='account_deletion');
 return updated;
end;
$$;

-- 계정 삭제 완료: 증빙 파일이 남아 있으면 먼저 삭제하도록 돌려보낸다.
-- 보존 대상 테이블이 없는 환경에서는 그 검사를 건너뛴다.
create or replace function public.operator_complete_account_deletion(
  p_member uuid,p_requested_at timestamptz)
returns text language plpgsql security definer set search_path='' as $$
declare
  operator_id uuid := auth.uid();
  contact_email text;
  retained boolean := false;
begin
 if not public.is_help_operator() then
  raise exception 'Access denied' using errcode='42501';
 end if;
 if not exists (
  select 1 from stayinko_private.account_deletion_requests
  where member_id=p_member and requested_at=p_requested_at for update
 ) then return 'request_unavailable'; end if;
 select lower(btrim(email)) into contact_email from auth.users where id=p_member for update;
 if not found then return 'request_unavailable'; end if;
 if exists(select 1 from stayinko_private.help_operators where user_id=p_member) then
  return 'retained_records';
 end if;
 if to_regclass('public.listing_reservations') is not null then
  execute 'select exists(select 1 from public.listing_reservations where $1 in(guest_id,host_id))'
    into retained using p_member;
  if retained then return 'retained_records'; end if;
 end if;
 if to_regclass('stayinko_private.content_reports') is not null then
  execute 'select exists(select 1 from stayinko_private.content_reports where reporter_id=$1)'
    into retained using p_member;
  if retained then return 'retained_records'; end if;
 end if;
 if contact_email is not null and to_regclass('stayinko_private.help_requests') is not null then
  execute 'select exists(select 1 from stayinko_private.help_requests where lower(btrim(contact))=$1)'
    into retained using contact_email;
  if retained then return 'retained_records'; end if;
 end if;
 if contact_email is not null and to_regclass('stayinko_private.housing_inquiries') is not null then
  execute 'select exists(select 1 from stayinko_private.housing_inquiries where lower(btrim(contact))=$1)'
    into retained using contact_email;
  if retained then return 'retained_records'; end if;
 end if;
 if exists(select 1 from stayinko_private.room_post_review_documents d
             join public.community_posts p on p.id=d.post_id
            where p.author_id=p_member and d.path is not null and d.deleted_at is null) then
  return 'evidence_deletion_required';
 end if;
 if to_regclass('storage.objects') is not null then
  execute 'select exists(select 1 from storage.objects where (storage.foldername(name))[1]=$1)'
    into retained using p_member::text;
  if retained then return 'storage_review_required'; end if;
 end if;
 delete from auth.users where id=p_member;
 insert into stayinko_private.account_deletion_audit(requested_at,operator_id)
 values(p_requested_at,operator_id);
 return 'completed';
exception when foreign_key_violation then
 return 'retained_records';
end;
$$;

revoke all on function public.submit_room_post_review(uuid,text,text,boolean),
  public.operator_room_post_reviews(),
  public.request_my_room_post_evidence_deletion(uuid),
  public.confirm_my_room_post_evidence_deletion(uuid,text),
  public.my_room_post_review_statuses(uuid[]),
  public.set_account_deletion_request(boolean),
  public.account_deletion_request(),
  public.operator_account_deletion_requests(),
  public.operator_account_deletion_evidence(uuid),
  public.operator_confirm_account_deletion_evidence(uuid,text[]),
  public.operator_complete_account_deletion(uuid,timestamptz)
  from public,anon;
grant execute on function public.submit_room_post_review(uuid,text,text,boolean),
  public.operator_room_post_reviews(),
  public.request_my_room_post_evidence_deletion(uuid),
  public.confirm_my_room_post_evidence_deletion(uuid,text),
  public.my_room_post_review_statuses(uuid[]),
  public.set_account_deletion_request(boolean),
  public.account_deletion_request(),
  public.operator_account_deletion_requests(),
  public.operator_account_deletion_evidence(uuid),
  public.operator_confirm_account_deletion_evidence(uuid,text[]),
  public.operator_complete_account_deletion(uuid,timestamptz)
  to authenticated;
notify pgrst,'reload schema';
