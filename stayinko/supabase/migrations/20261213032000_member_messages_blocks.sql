-- 기획 v2: 회원 차단·직접 메시지·알림 음소거를 운영 DB에 넣는다.
-- 코드는 이 객체들을 전제하지만 운영 DB에는 없었다(2026-12-17 기준 문서).
-- 옛 마이그레이션 20261212042000·045000·049000은 운영에 그대로 적용하면
-- 깨진다(meetup 트리거, 넓어진 알림 종류 제약 되돌림, 운영과 다른 정책 이름).
-- 그래서 제외 범위(meetup·활동 알림 트리거)는 빼고, 현재 알림 종류 제약은
-- 건드리지 않으며, 기존 읽기 정책은 이름을 가정하지 않고 현재 정의에
-- 차단 조건만 덧붙이는 조건부·멱등 SQL로 다시 쓴다.
--
-- 신고 마이그레이션 030000은 직접 메시지 테이블이 있을 때만
-- moderation_hidden을 붙였으므로, 여기서 테이블을 만들 때 숨김 컬럼과
-- 숨김 제외 읽기 정책을 함께 넣어 메시지 신고·숨김·복구가 동작하게 한다.

create schema if not exists stayinko_private;

-- 전제 테이블이 없는 환경에서도 동작하게 최소 형태를 보장한다.
create table if not exists public.member_profiles (
  member_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  nickname text,
  visibility text not null default 'private'
    check (visibility in ('private','members','public')),
  moderation_hidden boolean not null default false
);
alter table public.member_profiles
  add column if not exists nickname text,
  add column if not exists visibility text not null default 'private',
  add column if not exists moderation_hidden boolean not null default false;
alter table public.member_profiles enable row level security;

create table if not exists public.member_follows (
  follower_id uuid not null references auth.users(id) on delete cascade,
  followed_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(follower_id,followed_id),
  check (follower_id <> followed_id)
);
alter table public.member_follows enable row level security;

create table if not exists public.member_alerts (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  target_id uuid not null,
  title text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
-- 현재 알림 종류 제약은 넓어진 상태 그대로 두고, activity_key만 보장한다.
alter table public.member_alerts add column if not exists activity_key text;
alter table public.member_alerts enable row level security;

-- 회원 차단
create table if not exists public.member_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  nickname_at_block text not null default '',
  created_at timestamptz not null default now(),
  primary key(blocker_id,blocked_id),
  check(blocker_id<>blocked_id)
);
alter table public.member_blocks
  add column if not exists nickname_at_block text not null default '',
  add column if not exists created_at timestamptz not null default now();
create index if not exists member_blocks_reverse
  on public.member_blocks(blocked_id,blocker_id);
alter table public.member_blocks enable row level security;
revoke all on public.member_blocks from public,anon,authenticated;
grant select(blocked_id,nickname_at_block,created_at)
  on public.member_blocks to authenticated;
do $$
begin
  if not exists(select 1 from pg_policies
                 where schemaname='public' and tablename='member_blocks'
                   and policyname='Members see their own blocked list') then
    create policy "Members see their own blocked list" on public.member_blocks
      for select to authenticated using(blocker_id=(select auth.uid()));
  end if;
end;
$$;

create or replace function stayinko_private.members_are_blocked(p_a uuid,p_b uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select p_a is not null and p_b is not null and exists(
   select 1 from public.member_blocks
    where (blocker_id=p_a and blocked_id=p_b)
       or (blocker_id=p_b and blocked_id=p_a));
$$;
revoke all on function stayinko_private.members_are_blocked(uuid,uuid)
  from public,anon,authenticated;

create or replace function public.community_member_visible(p_member uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select not stayinko_private.members_are_blocked(auth.uid(),p_member);
$$;
revoke all on function public.community_member_visible(uuid) from public;
grant execute on function public.community_member_visible(uuid) to anon,authenticated;

create or replace function public.set_member_block(p_member uuid,p_block boolean)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); label text;
begin
 if actor is null or p_member is null or p_member=actor or p_block is null then
  raise exception 'Invalid block request' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(
   hashtextextended(least(actor,p_member)::text||greatest(actor,p_member)::text,1984));
 if not p_block then
  delete from public.member_blocks where blocker_id=actor and blocked_id=p_member;
  return;
 end if;
 if exists(select 1 from public.member_blocks
            where blocker_id=actor and blocked_id=p_member) then
  return;
 end if;
 select coalesce(nickname,'') into label from public.member_profiles
  where member_id=p_member and visibility in ('members','public')
    and not moderation_hidden;
 if not found or stayinko_private.members_are_blocked(actor,p_member) then
  raise exception 'Profile unavailable' using errcode='42501';
 end if;
 insert into public.member_blocks(blocker_id,blocked_id,nickname_at_block)
 values(actor,p_member,label);
 delete from public.member_follows
  where (follower_id=actor and followed_id=p_member)
     or (follower_id=p_member and followed_id=actor);
end;
$$;
revoke all on function public.set_member_block(uuid,boolean) from public,anon;
grant execute on function public.set_member_block(uuid,boolean) to authenticated;

-- 기존 읽기 정책의 의미는 유지하고 차단 조건만 덧붙인다. 정책 이름을
-- 가정하지 않는다. 운영자는 차단 여부와 관계없이 방 글 심사를 계속할 수
-- 있어야 하므로 글 정책에는 운영자 예외를 함께 둔다(함수가 있을 때만).
do $$
declare
  pol record;
  operator_exception text := '';
begin
  if to_regprocedure('public.is_help_operator()') is not null then
    operator_exception := ' or public.is_help_operator()';
  end if;
  for pol in
    select pg_class.relname as tablename,polname as policyname,
           pg_get_expr(polqual,polrelid) as qual
      from pg_policy join pg_class on pg_class.oid=polrelid
      join pg_namespace on pg_namespace.oid=pg_class.relnamespace
     where pg_namespace.nspname='public' and polcmd='r'
       and pg_class.relname in ('community_posts','community_replies','member_profiles')
  loop
    if pol.qual is not null and pol.qual not like '%community_member_visible%' then
      execute format(
        'alter policy %I on public.%I using ((%s) and (public.community_member_visible(%s)%s))',
        pol.policyname,pol.tablename,pol.qual,
        case when pol.tablename='member_profiles' then 'member_id' else 'author_id' end,
        case when pol.tablename='community_posts' then operator_exception else '' end);
    end if;
  end loop;
end;
$$;

-- 팔로우·좋아요도 차단 관계를 존중하게 한다(전제 객체가 있을 때만).
create or replace function public.set_member_follow(p_member uuid,p_follow boolean)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid();
begin
 if actor is null or p_member is null or p_member=actor or p_follow is null then
  raise exception 'Invalid follow request' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(
   hashtextextended(least(actor,p_member)::text||greatest(actor,p_member)::text,1984));
 if p_follow and stayinko_private.members_are_blocked(actor,p_member) then
  raise exception 'Profile unavailable' using errcode='42501';
 end if;
 if not p_follow then
  delete from public.member_follows where follower_id=actor and followed_id=p_member;
  return;
 end if;
 if not exists(select 1 from public.member_profiles where member_id=actor)
 or not exists(select 1 from public.member_profiles
                where member_id=p_member and visibility in ('members','public')
                  and not moderation_hidden) then
  raise exception 'Profile unavailable' using errcode='42501';
 end if;
 insert into public.member_follows(follower_id,followed_id) values(actor,p_member)
 on conflict(follower_id,followed_id) do nothing;
end;
$$;
revoke all on function public.set_member_follow(uuid,boolean) from public,anon;
grant execute on function public.set_member_follow(uuid,boolean) to authenticated;

do $$
begin
  if to_regclass('stayinko_private.community_likes') is not null
     and to_regclass('public.community_posts') is not null then
    execute $fn$
      create or replace function public.community_reactions(p_posts uuid[])
      returns table(post_id uuid,likes integer,liked boolean)
      language sql stable security definer set search_path='' as $body$
       select l.post_id,count(*)::integer,
              coalesce(bool_or(l.user_id=(select auth.uid())),false)
       from stayinko_private.community_likes l
       where cardinality(p_posts) <= 100 and l.post_id=any(p_posts)
       and exists(select 1 from public.community_posts p
        where p.id=l.post_id and not p.moderation_hidden
          and public.community_member_visible(p.author_id))
       group by l.post_id;
      $body$
    $fn$;
    execute $fn$
      create or replace function public.set_community_like(p_post uuid,p_liked boolean)
      returns void language plpgsql security definer set search_path='' as $body$
      declare member uuid := auth.uid();
      begin
       if member is null then
        raise exception 'Sign-in required' using errcode='42501';
       end if;
       if p_liked is true then
        if not exists(select 1 from public.community_posts p where p.id=p_post
         and not p.moderation_hidden
         and public.community_member_visible(p.author_id)) then
         raise exception 'Post unavailable' using errcode='42501';
        end if;
        insert into stayinko_private.community_likes(post_id,user_id)
        values(p_post,member) on conflict do nothing;
       else
        delete from stayinko_private.community_likes
         where post_id=p_post and user_id=member;
       end if;
      end;
      $body$
    $fn$;
  end if;
end;
$$;

-- 알림 음소거. 코드가 쓰는 종류 다섯 가지를 허용하고, 기존 종류가 있으면
-- 지우지 않고 합친다. 활동 알림 트리거는 만들지 않는다.
create table if not exists public.member_alert_mutes (
  member_id uuid not null default auth.uid()
    references auth.users(id) on delete cascade,
  kind text not null,
  primary key(member_id,kind)
);
do $$
declare kinds text;
begin
  select string_agg(quote_literal(kind),',' order by kind) into kinds
    from (
      select distinct kind from public.member_alert_mutes
      union
      select unnest(array['post_like','post_reply','member_follow',
                          'meetup_approved','meetup_reminder'])
    ) all_kinds;
  execute 'alter table public.member_alert_mutes'
          || ' drop constraint if exists member_alert_mutes_kind_check';
  execute format(
    'alter table public.member_alert_mutes'
    || ' add constraint member_alert_mutes_kind_check check(kind in (%s))',kinds);
end;
$$;
alter table public.member_alert_mutes enable row level security;
revoke all on public.member_alert_mutes from public,anon,authenticated;
grant select,delete on public.member_alert_mutes to authenticated;
grant insert(kind) on public.member_alert_mutes to authenticated;
do $$
begin
  if not exists(select 1 from pg_policies
                 where schemaname='public' and tablename='member_alert_mutes'
                   and policyname='Members manage their own alert preferences') then
    create policy "Members manage their own alert preferences"
      on public.member_alert_mutes for all to authenticated
      using(member_id=(select auth.uid()))
      with check(member_id=(select auth.uid()));
  end if;
end;
$$;

create or replace function public.set_member_alert_mute(p_kind text,p_muted boolean)
returns void language plpgsql security invoker set search_path='' as $$
begin
 if auth.uid() is null or p_muted is null then
  raise exception 'Invalid notification preference' using errcode='42501';
 end if;
 if p_muted then
  insert into public.member_alert_mutes(kind) values(p_kind) on conflict do nothing;
 else
  delete from public.member_alert_mutes where member_id=auth.uid() and kind=p_kind;
 end if;
end;
$$;
revoke all on function public.set_member_alert_mute(text,boolean) from public,anon;
grant execute on function public.set_member_alert_mute(text,boolean) to authenticated;

-- 회원 직접 메시지. moderation_hidden과 숨김 제외 읽기 정책을 함께 넣어
-- 신고(030000) 숨김·복구가 바로 동작하게 한다.
create table if not exists public.member_direct_threads (
  id uuid primary key default gen_random_uuid(),
  member_a uuid not null references auth.users(id) on delete cascade,
  member_b uuid not null references auth.users(id) on delete cascade,
  nickname_a text not null default '',
  nickname_b text not null default '',
  updated_at timestamptz not null default now(),
  unique(member_a,member_b), check(member_a<member_b)
);
alter table public.member_direct_threads
  add column if not exists nickname_a text not null default '',
  add column if not exists nickname_b text not null default '',
  add column if not exists updated_at timestamptz not null default now();
create index if not exists member_direct_threads_a
  on public.member_direct_threads(member_a,updated_at desc,id);
create index if not exists member_direct_threads_b
  on public.member_direct_threads(member_b,updated_at desc,id);

create table if not exists public.member_direct_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.member_direct_threads(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  body text not null check(length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  moderation_hidden boolean not null default false,
  unique(thread_id,sender_id,request_id)
);
alter table public.member_direct_messages
  add column if not exists moderation_hidden boolean not null default false;
create index if not exists member_direct_messages_history
  on public.member_direct_messages(thread_id,created_at desc,id desc);

alter table public.member_direct_threads enable row level security;
alter table public.member_direct_messages enable row level security;
revoke all on public.member_direct_threads,public.member_direct_messages
  from public,anon,authenticated;
grant select(id,member_a,member_b) on public.member_direct_threads to authenticated;
grant select(id,thread_id,sender_id,body,created_at)
  on public.member_direct_messages to authenticated;
do $$
declare pol record;
begin
  if not exists(select 1 from pg_policies
                 where schemaname='public' and tablename='member_direct_threads'
                   and policyname='Participants see their direct threads') then
    create policy "Participants see their direct threads"
      on public.member_direct_threads for select to authenticated
      using((select auth.uid()) in (member_a,member_b));
  end if;
  if not exists(select 1 from pg_policies
                 where schemaname='public' and tablename='member_direct_messages'
                   and policyname='Participants read direct messages') then
    create policy "Participants read direct messages"
      on public.member_direct_messages for select to authenticated using (
        not moderation_hidden
        and exists(select 1 from public.member_direct_threads t
                    where t.id=thread_id
                      and (select auth.uid()) in (t.member_a,t.member_b)));
  end if;
  -- 이미 있던 읽기 정책에 숨김 조건이 없으면 덧붙인다(030000과 같은 방식).
  for pol in
    select polname as policyname,pg_get_expr(polqual,polrelid) as qual
      from pg_policy
     where polrelid='public.member_direct_messages'::regclass and polcmd='r'
  loop
    if pol.qual is not null and pol.qual not like '%moderation_hidden%' then
      execute format(
        'alter policy %I on public.member_direct_messages'
        || ' using ((%s) and not moderation_hidden)',pol.policyname,pol.qual);
    end if;
  end loop;
end;
$$;

create or replace function public.start_member_direct_thread(p_member uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid(); first_id uuid; second_id uuid;
  actor_label text; target_label text; thread uuid;
begin
 if actor is null or p_member is null or actor=p_member then
  raise exception 'Member unavailable' using errcode='22023';
 end if;
 first_id:=least(actor,p_member);
 second_id:=greatest(actor,p_member);
 perform pg_advisory_xact_lock(
   hashtextextended(first_id::text||second_id::text,1984));
 if stayinko_private.members_are_blocked(actor,p_member) then
  raise exception 'Member unavailable' using errcode='42501';
 end if;
 select id into thread from public.member_direct_threads
  where member_a=first_id and member_b=second_id;
 if found then return thread; end if;
 select coalesce(nickname,'') into actor_label from public.member_profiles
  where member_id=actor and not moderation_hidden;
 select coalesce(nickname,'') into target_label from public.member_profiles
  where member_id=p_member and visibility in ('members','public')
    and not moderation_hidden;
 if actor_label is null or target_label is null then
  raise exception 'Member unavailable' using errcode='42501';
 end if;
 insert into public.member_direct_threads(member_a,member_b,nickname_a,nickname_b)
 values(first_id,second_id,
        case when actor=first_id then actor_label else target_label end,
        case when actor=first_id then target_label else actor_label end)
 returning id into thread;
 return thread;
end;
$$;

create or replace function public.my_member_direct_threads(p_thread uuid default null)
returns table(id uuid,nickname text,can_send boolean)
language sql stable security definer set search_path='' as $$
 select t.id,
        case when t.member_a=auth.uid() then t.nickname_b else t.nickname_a end,
        not stayinko_private.members_are_blocked(t.member_a,t.member_b)
 from public.member_direct_threads t
 where auth.uid() in (t.member_a,t.member_b)
   and (p_thread is null or t.id=p_thread)
 order by t.updated_at desc,t.id desc limit 50;
$$;

create or replace function public.send_member_direct_message(
  p_thread uuid,p_request uuid,p_body text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid(); thread public.member_direct_threads%rowtype;
  saved uuid; original_body text; message text:=btrim(p_body);
begin
 select * into thread from public.member_direct_threads
  where id=p_thread and actor in(member_a,member_b);
 if not found then
  raise exception 'Conversation unavailable' using errcode='42501';
 end if;
 if p_request is null or message is null or length(message) not between 1 and 2000 then
  raise exception 'Invalid message' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(
   hashtextextended(thread.member_a::text||thread.member_b::text,1984));
 select id,body into saved,original_body from public.member_direct_messages
  where thread_id=p_thread and sender_id=actor and request_id=p_request;
 if found then
  if original_body<>message then
   raise exception 'Message retry did not match' using errcode='22023';
  end if;
  return saved;
 end if;
 if stayinko_private.members_are_blocked(thread.member_a,thread.member_b) then
  raise exception 'Conversation unavailable' using errcode='42501';
 end if;
 insert into public.member_direct_messages(thread_id,sender_id,request_id,body)
 values(p_thread,actor,p_request,message) returning id into saved;
 update public.member_direct_threads set updated_at=now() where id=p_thread;
 return saved;
end;
$$;
revoke all on function public.start_member_direct_thread(uuid),
  public.my_member_direct_threads(uuid),
  public.send_member_direct_message(uuid,uuid,text) from public,anon;
grant execute on function public.start_member_direct_thread(uuid),
  public.my_member_direct_threads(uuid),
  public.send_member_direct_message(uuid,uuid,text) to authenticated;
notify pgrst,'reload schema';
