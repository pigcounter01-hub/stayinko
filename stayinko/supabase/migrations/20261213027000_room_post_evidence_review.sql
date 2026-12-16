-- 기획 v2: Community 방 있어요 글은 권한 증빙(임대계약서·사업자등록 등)을
-- 첨부해야 하며, 운영자 확인 전에는 작성자와 운영자만 볼 수 있다.
-- 증빙 파일은 비공개 버킷(housing-documents)에 둔다.
-- 기존 방 글은 이미 공개돼 있던 글이므로 approved로 둔다(소급 숨김 방지).
--
-- 운영 DB는 저장소 마이그레이션을 전부 적용한 상태가 아니다.
-- community_member_visible 함수, listing_review_documents·operator_activity_log
-- 테이블, housing-documents 버킷이 없을 수 있어, 있는 환경과 없는 환경 모두에서
-- 적용되도록 조건부·멱등하게 작성한다. 이 파일은 아직 어느 DB에도 성공
-- 적용된 적이 없어(운영 적용 실패로 전체 롤백) 수정이 가능하다.

alter table public.community_posts
  add column if not exists review_status text not null default 'approved'
    check (review_status in ('pending','approved','rejected')),
  add column if not exists reviewed_at timestamptz;

create table if not exists stayinko_private.room_post_review_documents (
  post_id uuid primary key references public.community_posts(id) on delete cascade,
  path text not null unique,
  evidence_type text not null check (evidence_type in ('lease','business','other')),
  consent_at timestamptz not null,
  submitted_at timestamptz not null default now(),
  review_note text check (char_length(btrim(review_note)) between 5 and 1000),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz
);
alter table stayinko_private.room_post_review_documents enable row level security;
revoke all on stayinko_private.room_post_review_documents from public,anon,authenticated;

create or replace function public.is_help_operator()
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from stayinko_private.help_operators where user_id=auth.uid());
$$;
revoke all on function public.is_help_operator() from public;
grant execute on function public.is_help_operator() to anon,authenticated;

-- 확인 전 방 글은 작성자와 운영자만 읽을 수 있다.
-- 기존 읽기 정책의 의미(moderation_hidden, 있으면 community_member_visible)를
-- 유지한 채 방 글 확인 상태 조건만 덧붙인다.
do $$
declare
  policy_name text;
  member_visible text := '';
begin
  select polname into policy_name
    from pg_policy
   where polrelid='public.community_posts'::regclass and polcmd='r'
   order by (polname='Members can read community posts') desc, polname
   limit 1;
  if policy_name is null then
    raise exception 'community_posts read policy not found';
  end if;
  if to_regprocedure('public.community_member_visible(uuid)') is not null then
    member_visible := ' and public.community_member_visible(author_id)';
  end if;
  execute format(
    'alter policy %I on public.community_posts using ('
    || '(not moderation_hidden%s and ('
    || 'post_details->>''kind'' is distinct from ''room'''
    || ' or review_status=''approved'''
    || ' or author_id=(select auth.uid())'
    || '))'
    || ' or (post_details->>''kind''=''room'' and public.is_help_operator())'
    || ')', policy_name, member_visible);
end;
$$;

create or replace function stayinko_private.enforce_room_post_review()
returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op='INSERT' then
    if new.post_details->>'kind'='room' then
      new.review_status := 'pending';
      new.reviewed_at := null;
    end if;
  elsif new.post_details->>'kind'='room' and (
    old.post_details->>'kind' is distinct from 'room'
    or (old.post_details->'neighborhood',old.post_details->'rent',
        old.post_details->'deposit',old.post_details->'available')
       is distinct from
       (new.post_details->'neighborhood',new.post_details->'rent',
        new.post_details->'deposit',new.post_details->'available')
  ) then
    -- 동네·월세·보증금·입주 가능일이 바뀌면 다시 확인받는다.
    new.review_status := 'pending';
    new.reviewed_at := null;
  end if;
  return new;
end;
$$;
revoke all on function stayinko_private.enforce_room_post_review() from public,anon,authenticated;
drop trigger if exists enforce_room_post_review on public.community_posts;
create trigger enforce_room_post_review
before insert or update of post_details on public.community_posts
for each row execute function stayinko_private.enforce_room_post_review();

-- 증빙 버킷과 열람 규칙. 이미 있는 환경에서는 그대로 두고, 없는 환경에서는 만든다.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('housing-documents','housing-documents',false,8388608,
        array['application/pdf','image/jpeg','image/png'])
on conflict (id) do nothing;

-- 본인 폴더이거나, 운영자이면서 등록된 증빙 문서일 때만 읽을 수 있다.
-- listing_review_documents가 없는 환경에서는 방 글 증빙만으로 판단한다.
do $$
declare
  listing_exists text := '';
begin
  if to_regclass('stayinko_private.listing_review_documents') is not null then
    listing_exists := ' or exists(select 1 from stayinko_private.listing_review_documents where path=p_path)';
  end if;
  execute format(
    'create or replace function stayinko_private.can_read_housing_document(p_path text)'
    || ' returns boolean language sql stable security definer set search_path='''' as $fn$'
    || ' select (storage.foldername(p_path))[1]=auth.uid()::text'
    || ' or (exists(select 1 from stayinko_private.help_operators where user_id=auth.uid())'
    || ' and (exists(select 1 from stayinko_private.room_post_review_documents where path=p_path)%s))'
    || ' $fn$', listing_exists);
end;
$$;
revoke all on function stayinko_private.can_read_housing_document(text) from public,anon;
grant execute on function stayinko_private.can_read_housing_document(text) to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_policies
     where schemaname='storage' and tablename='objects'
       and policyname='Hosts upload private housing evidence'
  ) then
    create policy "Hosts upload private housing evidence" on storage.objects
      for insert to authenticated
      with check (bucket_id='housing-documents'
                  and (storage.foldername(name))[1]=auth.uid()::text);
  end if;
  if not exists (
    select 1 from pg_policies
     where schemaname='storage' and tablename='objects'
       and policyname='Owners and operators read housing evidence'
  ) then
    create policy "Owners and operators read housing evidence" on storage.objects
      for select to authenticated
      using (bucket_id='housing-documents'
             and stayinko_private.can_read_housing_document(name));
  end if;
end;
$$;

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
        review_note=null,reviewed_by=null,reviewed_at=null;
  update public.community_posts
     set review_status='pending',reviewed_at=null where id=p_post;
end;
$$;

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
    where p.review_status='pending'
    order by d.submitted_at,p.id limit 50;
end;
$$;

-- 운영 기록 테이블이 있는 환경에서만 room_post_review 액션을 허용한다.
do $$
begin
  if to_regclass('stayinko_private.operator_activity_log') is not null then
    alter table stayinko_private.operator_activity_log
      drop constraint if exists operator_activity_log_action_check;
    alter table stayinko_private.operator_activity_log
      add check(action in ('report_decision','listing_approval','help_status','account_deletion',
        'premium_access','housing_review','member_suspension','community_photo_review',
        'room_post_review'));
  end if;
end;
$$;

create or replace function public.operator_decide_room_post_review(
  p_post uuid,p_path text,p_revision text,p_approved boolean,p_note text default null)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if not public.is_help_operator() then
    raise exception 'Access denied' using errcode='42501';
  end if;
  if p_approved is distinct from true
     and coalesce(char_length(btrim(p_note)),0) not between 5 and 1000 then
    raise exception 'Review note must be between 5 and 1000 characters' using errcode='22023';
  end if;
  perform 1 from public.community_posts where id=p_post for update;
  update stayinko_private.room_post_review_documents d
     set review_note=case when p_approved then null else btrim(p_note) end,
         reviewed_by=auth.uid(),reviewed_at=now()
    from public.community_posts p
   where p.id=p_post and d.post_id=p.id and d.path=p_path
     and p.review_status='pending'
     and md5(to_jsonb(p)::text || d.path || extract(epoch from d.submitted_at)::text)=p_revision;
  if not found then return false; end if;
  update public.community_posts
     set review_status=case when p_approved then 'approved' else 'rejected' end,
         reviewed_at=now()
   where id=p_post;
  -- 운영 기록 테이블이 없는 환경에서는 기록을 건너뛴다.
  if to_regclass('stayinko_private.operator_activity_log') is not null then
    execute 'insert into stayinko_private.operator_activity_log(operator_id,action,reference_id,outcome)'
            || ' values($1,''room_post_review'',$2,$3)'
      using auth.uid(),p_post,case when p_approved then 'approved' else 'rejected' end;
  end if;
  return true;
end;
$$;

create or replace function public.my_room_post_review_statuses(p_posts uuid[])
returns table(id uuid,status text,review_note text,submitted_at timestamptz)
language sql stable security definer set search_path='' as $$
  select p.id,
         case when p.review_status='pending' and d.post_id is null
              then 'evidence_needed' else p.review_status end,
         d.review_note,d.submitted_at
  from public.community_posts p
  left join stayinko_private.room_post_review_documents d on d.post_id=p.id
  where p.author_id=auth.uid() and p.post_details->>'kind'='room'
    and p.id=any(p_posts[1:100]);
$$;

revoke all on function public.submit_room_post_review(uuid,text,text,boolean),
  public.operator_room_post_reviews(),
  public.operator_decide_room_post_review(uuid,text,text,boolean,text),
  public.my_room_post_review_statuses(uuid[]) from public,anon;
grant execute on function public.submit_room_post_review(uuid,text,text,boolean),
  public.operator_room_post_reviews(),
  public.operator_decide_room_post_review(uuid,text,text,boolean,text),
  public.my_room_post_review_statuses(uuid[]) to authenticated;
notify pgrst,'reload schema';
