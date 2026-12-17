-- 기획 v2: 코드가 호출하지만 운영 DB에 없던 첫 버전 RPC를 넣는다.
-- (2026-12-17 운영 DB 기준 문서의 위험 항목 후속)
-- - 프로필 닉네임 중복 확인(profile_nickname_available)
-- - 통합 검색(search_stayinko: 글·회원만. 챌린지 테이블이 이미 있는
--   환경에서는 기존 호환을 위해 그 결과도 함께 돌려주지만 새로 만들지 않는다)
-- - 호스트 매물 검수(submit/operator/approve/request_changes/my_statuses)
-- - 프런트가 직접 조회하는 컬럼 보장(member_profiles 프로필 필드,
--   housing_listings.reviewed_at·photo_paths, community_replies.parent_id)
--
-- 옛 마이그레이션(20261212020000·021000·033000·060000, 20261213015000)은
-- 운영에 그대로 적용하면 깨질 수 있어(버킷 중복, operator_activity_log 전제,
-- challenges 전제 등) 조건부·멱등 SQL로 다시 쓴다. 제외 범위(모임·챌린지·
-- 활동·추천·서비스 오류 기록)는 만들지 않는다.

create schema if not exists stayinko_private;

create table if not exists stayinko_private.help_operators (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table stayinko_private.help_operators enable row level security;
revoke all on stayinko_private.help_operators from public,anon,authenticated;

-- 프로필: 프런트가 조회·저장하는 컬럼을 보장한다.
create table if not exists public.member_profiles (
  member_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  nickname text,
  visibility text not null default 'private'
    check (visibility in ('private','members','public')),
  moderation_hidden boolean not null default false
);
alter table public.member_profiles
  add column if not exists nickname text,
  add column if not exists bio text not null default '',
  add column if not exists country text not null default '',
  add column if not exists city text not null default '',
  add column if not exists language text not null default 'en',
  add column if not exists interests text[] not null default '{}',
  add column if not exists photo_path text,
  add column if not exists visibility text not null default 'private',
  add column if not exists moderation_hidden boolean not null default false;
alter table public.member_profiles enable row level security;
alter table public.member_profiles alter column member_id set default auth.uid();
create unique index if not exists member_profiles_nickname_ci
  on public.member_profiles(lower(nickname)) where nickname is not null;
grant select on public.member_profiles to anon,authenticated;
grant insert(nickname,bio,country,city,language,interests,visibility,photo_path),
      update(nickname,bio,country,city,language,interests,visibility,photo_path)
  on public.member_profiles to authenticated;
-- 정책이 전혀 없는 환경에서만 기본 공개 범위를 만든다. 운영 정책은 건드리지 않는다.
do $$
begin
  if not exists(select 1 from pg_policies
                 where schemaname='public' and tablename='member_profiles' and cmd='SELECT') then
    create policy "Public profile visibility" on public.member_profiles
      for select to anon,authenticated
      using (visibility='public' and not moderation_hidden);
    create policy "Member profile visibility" on public.member_profiles
      for select to authenticated
      using ((visibility='members' and not moderation_hidden)
             or member_id=(select auth.uid()));
  end if;
  if not exists(select 1 from pg_policies
                 where schemaname='public' and tablename='member_profiles' and cmd='INSERT') then
    create policy "Members create own profiles" on public.member_profiles
      for insert to authenticated with check (member_id=(select auth.uid()));
  end if;
  if not exists(select 1 from pg_policies
                 where schemaname='public' and tablename='member_profiles' and cmd='UPDATE') then
    create policy "Members update own profiles" on public.member_profiles
      for update to authenticated
      using (member_id=(select auth.uid()))
      with check (member_id=(select auth.uid()));
  end if;
end;
$$;

create or replace function public.profile_nickname_available(p_nickname text)
returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null
    and coalesce(btrim(p_nickname) ~ '^[a-zA-Z0-9_]{3,24}$',false)
    and not exists (
      select 1 from public.member_profiles p
      where lower(p.nickname)=lower(btrim(p_nickname)) and p.member_id<>auth.uid()
    );
$$;
revoke all on function public.profile_nickname_available(text) from public,anon;
grant execute on function public.profile_nickname_available(text) to authenticated;

-- 댓글 대댓글: 프런트가 parent_id로 조회·삽입한다.
do $$
begin
  if to_regclass('public.community_replies') is not null then
    alter table public.community_replies add column if not exists parent_id uuid;
    if not exists(select 1 from pg_constraint
                   where conrelid='public.community_replies'::regclass
                     and conname='community_replies_post_id_id_unique') then
      alter table public.community_replies
        add constraint community_replies_post_id_id_unique unique (post_id,id);
    end if;
    if not exists(select 1 from pg_constraint
                   where conrelid='public.community_replies'::regclass
                     and conname='community_replies_parent_same_post') then
      alter table public.community_replies
        add constraint community_replies_parent_same_post
        foreign key (post_id,parent_id)
        references public.community_replies(post_id,id) on delete cascade;
    end if;
    if not exists(select 1 from pg_constraint
                   where conrelid='public.community_replies'::regclass
                     and conname='community_replies_not_own_parent') then
      alter table public.community_replies
        add constraint community_replies_not_own_parent check (id<>parent_id);
    end if;
    create index if not exists community_replies_thread_order
      on public.community_replies(post_id,parent_id,created_at desc,id desc);
    grant select(parent_id) on public.community_replies to anon,authenticated;
    grant insert(parent_id) on public.community_replies to authenticated;
  end if;
end;
$$;

create or replace function stayinko_private.require_top_level_reply_parent()
returns trigger language plpgsql set search_path='' as $$
begin
 if new.parent_id is not null and not exists (
   select 1 from public.community_replies
   where post_id=new.post_id and id=new.parent_id and parent_id is null
 ) then raise exception 'Comment unavailable for replies' using errcode='22023'; end if;
 return new;
end;
$$;
revoke all on function stayinko_private.require_top_level_reply_parent()
  from public,anon,authenticated;
do $$
begin
  if to_regclass('public.community_replies') is not null then
    drop trigger if exists community_replies_check_parent on public.community_replies;
    create trigger community_replies_check_parent
      before insert on public.community_replies
      for each row execute function stayinko_private.require_top_level_reply_parent();
  end if;
end;
$$;

-- 통합 검색에 필요한 글 컬럼을 보장한다.
alter table public.community_posts
  add column if not exists sponsored boolean not null default false,
  add column if not exists post_details jsonb not null default '{}'::jsonb,
  add column if not exists moderation_hidden boolean not null default false;

-- 글·회원 검색. security invoker라 기존 RLS(숨김·방 글 확인·차단)가 그대로
-- 적용된다. 스폰서 글은 첫 버전 제외 범위라 결과에서 뺀다.
create or replace function public.search_stayinko(
 p_term text default '',p_category text default null,p_city text default null,
 p_interest text default null,p_oldest boolean default false
)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  term text := lower(left(btrim(coalesce(p_term,'')),100));
  city_filter text := nullif(lower(btrim(coalesce(p_city,''))),'');
  category_filter text := nullif(btrim(coalesce(p_category,'')),'');
  interest_filter text := nullif(btrim(coalesce(p_interest,'')),'');
  posts jsonb;
  members jsonb;
  challenges jsonb := '[]'::jsonb;
begin
  select coalesce(jsonb_agg(to_jsonb(hits)),'[]'::jsonb) into posts
    from (
      select p.id,p.subject,left(p.body,180) as snippet,p.category,p.post_details
        from public.community_posts p
       where not p.sponsored and not p.moderation_hidden
         and (category_filter is null or p.category=category_filter)
         and (city_filter is null or lower(p.region)=city_filter)
         and (term='' or strpos(lower(concat_ws(' ',p.subject,p.body,p.category,
                                                p.topic,p.region,p.area)),term)>0)
       order by case when p_oldest then p.created_at end asc,
                case when not coalesce(p_oldest,false) then p.created_at end desc,p.id
       limit 30
    ) hits;
  select coalesce(jsonb_agg(to_jsonb(hits)),'[]'::jsonb) into members
    from (
      select p.nickname,p.country,p.city
        from public.member_profiles p
       where p.nickname is not null and not p.moderation_hidden
         and (city_filter is null or lower(p.city)=city_filter)
         and (interest_filter is null or interest_filter=any(p.interests))
         and (term='' or strpos(lower(concat_ws(' ',p.nickname,p.country,p.city)),term)>0)
       order by lower(p.nickname)
       limit 30
    ) hits;
  -- 챌린지는 제외 범위라 새로 만들지 않는다. 테이블이 이미 있는 환경에서만
  -- 기존 호출 호환을 위해 결과를 채운다.
  if to_regclass('public.challenges') is not null then
    execute 'select coalesce(jsonb_agg(to_jsonb(hits)),''[]''::jsonb) from ('
            || 'select c.id,c.title,c.daily_goal,c.starts_on,c.ends_on'
            || ' from public.challenges c'
            || ' where $1='''' or strpos(lower(concat_ws('' '',c.title,c.daily_goal)),$1)>0'
            || ' order by c.ends_on desc,c.id limit 30) hits'
      into challenges using term;
  end if;
  return jsonb_build_object('posts',posts,'members',members,'challenges',challenges);
end;
$$;
revoke all on function public.search_stayinko(text,text,text,text,boolean) from public;
grant execute on function public.search_stayinko(text,text,text,text,boolean)
  to anon,authenticated;

-- 호스트 매물 검수. 운영에 매물 테이블은 있으나 검수 컬럼·문서 테이블·RPC가 없었다.
create table if not exists public.housing_listings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  city text not null,
  type text not null,
  price integer not null,
  deposit integer not null default 0,
  station text not null default '',
  min_months smallint not null default 1,
  university text not null default '',
  description text not null default '',
  short_stay boolean not null default false,
  published boolean not null default false,
  photo_paths text[] not null default '{}',
  moderation_hidden boolean not null default false,
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.housing_listings
  add column if not exists photo_paths text[] not null default '{}',
  add column if not exists moderation_hidden boolean not null default false,
  add column if not exists reviewed_at timestamptz,
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null;
alter table public.housing_listings alter column published set default false;
alter table public.housing_listings alter column owner_id set default auth.uid();
-- 이미 공개돼 있던 매물은 소급으로 숨기지 않고 확인된 것으로 둔다.
update public.housing_listings
   set reviewed_at=now()
 where published and reviewed_at is null and not moderation_hidden;
alter table public.housing_listings enable row level security;
grant select (id,name,city,type,price,deposit,station,min_months,university,
              description,short_stay,published,created_at,photo_paths)
  on public.housing_listings to anon,authenticated;
grant select (owner_id,reviewed_at) on public.housing_listings to authenticated;
grant insert (name,city,type,price,deposit,station,min_months,university,
              description,short_stay,published,photo_paths),
      update (name,city,type,price,deposit,station,min_months,university,
              description,short_stay,published,photo_paths)
  on public.housing_listings to authenticated;
do $$
begin
  if not exists(select 1 from pg_policies
                 where schemaname='public' and tablename='housing_listings' and cmd='SELECT') then
    create policy "Read published listings" on public.housing_listings
      for select to anon,authenticated using (published and not moderation_hidden);
    create policy "Read own hidden listings" on public.housing_listings
      for select to authenticated using (owner_id=(select auth.uid()));
  end if;
  if not exists(select 1 from pg_policies
                 where schemaname='public' and tablename='housing_listings' and cmd='INSERT') then
    create policy "Create own listings" on public.housing_listings
      for insert to authenticated with check (owner_id=(select auth.uid()));
  end if;
  if not exists(select 1 from pg_policies
                 where schemaname='public' and tablename='housing_listings' and cmd='UPDATE') then
    create policy "Update own listings" on public.housing_listings
      for update to authenticated
      using (owner_id=(select auth.uid()))
      with check (owner_id=(select auth.uid()));
  end if;
end;
$$;

-- 내용이 바뀌면 다시 검수 대기가 되고, 승인 전에는 공개할 수 없다.
create or replace function stayinko_private.enforce_listing_review()
returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if (to_jsonb(new) - array['published','reviewed_at','reviewed_by','moderation_hidden'])
      is distinct from (to_jsonb(old) - array['published','reviewed_at','reviewed_by','moderation_hidden']) then
      new.reviewed_at := null;
      new.reviewed_by := null;
      new.published := false;
    end if;
  end if;
  if new.published and new.reviewed_at is null then
    raise exception 'Listing requires operator approval' using errcode='42501';
  end if;
  return new;
end;
$$;
revoke all on function stayinko_private.enforce_listing_review()
  from public,anon,authenticated;
drop trigger if exists enforce_listing_review on public.housing_listings;
create trigger enforce_listing_review
  before insert or update on public.housing_listings
  for each row execute function stayinko_private.enforce_listing_review();

create table if not exists stayinko_private.listing_review_documents (
  listing_id uuid primary key references public.housing_listings(id) on delete cascade,
  path text not null unique,
  registration_number text not null
    check (length(btrim(registration_number)) between 3 and 80),
  submitted_at timestamptz not null default now(),
  review_note text check (char_length(btrim(review_note)) between 5 and 1000)
);
alter table stayinko_private.listing_review_documents
  add column if not exists review_note text;
alter table stayinko_private.listing_review_documents enable row level security;
revoke all on stayinko_private.listing_review_documents
  from public,anon,authenticated;

-- 증빙 버킷과 열람 규칙. 본인 폴더이거나, 운영자이면서 등록된 증빙
-- (매물 검수·방 글 증빙)일 때만 읽을 수 있다.
do $$
declare
  checks text := 'false';
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
    values ('housing-documents','housing-documents',false,8388608,
            array['application/pdf','image/jpeg','image/png'])
    on conflict (id) do nothing;
  end if;
  if to_regclass('stayinko_private.listing_review_documents') is not null then
    checks := checks
      || ' or exists(select 1 from stayinko_private.listing_review_documents where path=p_path)';
  end if;
  if to_regclass('stayinko_private.room_post_review_documents') is not null then
    checks := checks
      || ' or exists(select 1 from stayinko_private.room_post_review_documents where path=p_path)';
  end if;
  execute format(
    'create or replace function stayinko_private.can_read_housing_document(p_path text)'
    || ' returns boolean language sql stable security definer set search_path='''' as $fn$'
    || ' select (storage.foldername(p_path))[1]=auth.uid()::text'
    || ' or (exists(select 1 from stayinko_private.help_operators where user_id=auth.uid())'
    || ' and (%s))'
    || ' $fn$', checks);
  if to_regclass('storage.objects') is not null then
    if not exists(select 1 from pg_policies
                   where schemaname='storage' and tablename='objects'
                     and policyname='Hosts upload private housing evidence') then
      create policy "Hosts upload private housing evidence" on storage.objects
        for insert to authenticated
        with check (bucket_id='housing-documents'
                    and (storage.foldername(name))[1]=auth.uid()::text);
    end if;
    if not exists(select 1 from pg_policies
                   where schemaname='storage' and tablename='objects'
                     and policyname='Owners and operators read housing evidence') then
      create policy "Owners and operators read housing evidence" on storage.objects
        for select to authenticated
        using (bucket_id='housing-documents'
               and stayinko_private.can_read_housing_document(name));
    end if;
  end if;
end;
$$;
revoke all on function stayinko_private.can_read_housing_document(text) from public,anon;
grant execute on function stayinko_private.can_read_housing_document(text) to authenticated;

create or replace function public.submit_housing_review(
  p_listing uuid,p_path text,p_registration text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then
  raise exception 'Sign-in required' using errcode='42501';
 end if;
 if coalesce(length(btrim(p_registration)),0) not between 3 and 80 then
  raise exception 'Registration number is invalid' using errcode='22023';
 end if;
 perform 1 from public.housing_listings
  where id=p_listing and owner_id=auth.uid() for update;
 if not found then raise exception 'Access denied' using errcode='42501'; end if;
 if (storage.foldername(p_path))[1] is distinct from auth.uid()::text or not exists (
   select 1 from storage.objects where bucket_id='housing-documents' and name=p_path
 ) then raise exception 'Evidence missing' using errcode='22023'; end if;
 insert into stayinko_private.listing_review_documents(
   listing_id,path,registration_number)
 values(p_listing,p_path,btrim(p_registration))
 on conflict(listing_id) do update
   set path=excluded.path,registration_number=excluded.registration_number,
       submitted_at=now(),review_note=null;
 update public.housing_listings
    set published=false,reviewed_at=null,reviewed_by=null
  where id=p_listing;
end;
$$;

create or replace function public.operator_housing_reviews()
returns table(id uuid,name text,city text,description text,
              registration_number text,path text,revision text)
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid()) then
  raise exception 'Access denied' using errcode='42501';
 end if;
 return query
   select l.id,l.name,l.city,l.description,d.registration_number,d.path,
          md5(to_jsonb(l)::text || d.registration_number
              || extract(epoch from d.submitted_at)::text)
     from public.housing_listings l
     join stayinko_private.listing_review_documents d on d.listing_id=l.id
    where d.review_note is null and l.reviewed_at is null
      and not l.moderation_hidden
    order by d.submitted_at,l.id limit 50;
end;
$$;

create or replace function public.approve_housing_listing(
  p_listing uuid,p_path text,p_revision text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid()) then
  raise exception 'Access denied' using errcode='42501';
 end if;
 perform 1 from public.housing_listings where id=p_listing for update;
 update public.housing_listings l
    set reviewed_at=now(),reviewed_by=auth.uid(),published=true
  where l.id=p_listing and l.reviewed_at is null and not l.moderation_hidden
    and exists(select 1 from stayinko_private.listing_review_documents d
                where d.review_note is null and d.listing_id=l.id and d.path=p_path
                  and md5(to_jsonb(l)::text || d.registration_number
                          || extract(epoch from d.submitted_at)::text)=p_revision);
 return found;
end;
$$;

create or replace function public.request_housing_review_changes(
  p_listing uuid,p_path text,p_revision text,p_note text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid()) then
  raise exception 'Access denied' using errcode='42501';
 end if;
 if coalesce(char_length(btrim(p_note)),0) not between 5 and 1000 then
  raise exception 'Review note must be between 5 and 1000 characters'
    using errcode='22023';
 end if;
 perform 1 from public.housing_listings where id=p_listing for update;
 update stayinko_private.listing_review_documents d
    set review_note=btrim(p_note)
   from public.housing_listings l
  where l.id=p_listing and d.listing_id=l.id and d.path=p_path
    and d.review_note is null and l.reviewed_at is null
    and not l.moderation_hidden
    and md5(to_jsonb(l)::text || d.registration_number
            || extract(epoch from d.submitted_at)::text)=p_revision;
 if not found then return false; end if;
 -- 운영 기록 테이블이 있는 환경에서만 남긴다(운영에는 없다).
 if to_regclass('stayinko_private.operator_activity_log') is not null then
   begin
     execute 'insert into stayinko_private.operator_activity_log'
             || '(operator_id,action,reference_id,outcome) values($1,$2,$3,$4)'
       using auth.uid(),'housing_review',p_listing,'changes_requested';
   exception when others then
     null;
   end;
 end if;
 return true;
end;
$$;

create or replace function public.my_housing_review_statuses(p_listings uuid[])
returns table(id uuid,status text,review_note text)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null then
  raise exception 'Sign-in required' using errcode='42501';
 end if;
 return query
   select l.id,
          case when l.moderation_hidden then 'restricted'
               when l.reviewed_at is not null then 'approved'
               when d.review_note is not null then 'changes_requested'
               when d.listing_id is null then 'evidence_needed'
               else 'pending' end,
          d.review_note
     from public.housing_listings l
     left join stayinko_private.listing_review_documents d on d.listing_id=l.id
    where l.owner_id=auth.uid()
      and l.id=any((coalesce(p_listings,array[]::uuid[]))[1:100]);
end;
$$;

revoke all on function public.submit_housing_review(uuid,text,text),
  public.operator_housing_reviews(),
  public.approve_housing_listing(uuid,text,text),
  public.request_housing_review_changes(uuid,text,text,text),
  public.my_housing_review_statuses(uuid[])
  from public,anon;
grant execute on function public.submit_housing_review(uuid,text,text),
  public.operator_housing_reviews(),
  public.approve_housing_listing(uuid,text,text),
  public.request_housing_review_changes(uuid,text,text,text),
  public.my_housing_review_statuses(uuid[])
  to authenticated;
notify pgrst,'reload schema';
