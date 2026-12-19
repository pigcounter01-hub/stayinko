-- 버그 헌팅: 회원 차단과 매물 메시지 차단이 분리돼 메시지 우회 가능.
-- 차단 자체는 그대로 두고, 메시지 시작·전송에서 두 체계를 모두 본다.
create schema if not exists stayinko_private;
create table if not exists stayinko_private.listing_message_blocks (
  blocker_id uuid not null, blocked_id uuid not null,
  primary key(blocker_id,blocked_id), check(blocker_id<>blocked_id));
alter table stayinko_private.listing_message_blocks enable row level security;
revoke all on stayinko_private.listing_message_blocks from public,anon,authenticated;
create table if not exists public.member_blocks (
  blocker_id uuid not null, blocked_id uuid not null,
  nickname_at_block text not null default '',
  primary key(blocker_id,blocked_id), check(blocker_id<>blocked_id));
alter table public.member_blocks enable row level security;
create or replace function stayinko_private.message_blocked(p_a uuid,p_b uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select p_a is not null and p_b is not null and (
   exists(select 1 from public.member_blocks
    where (blocker_id=p_a and blocked_id=p_b)
       or (blocker_id=p_b and blocked_id=p_a))
   or exists(select 1 from stayinko_private.listing_message_blocks
    where (blocker_id=p_a and blocked_id=p_b)
       or (blocker_id=p_b and blocked_id=p_a)));
$$;
revoke all on function stayinko_private.message_blocked(uuid,uuid)
  from public,anon,authenticated;
create or replace function public.listing_message_permissions(p_thread uuid)
returns table(blocked_by_me boolean, can_send boolean)
language plpgsql stable security definer set search_path='' as $block$
declare peer uuid;
begin
  if to_regclass('public.listing_conversations') is null then return; end if;
  execute 'select case when c.guest_id=$1 then c.host_id else c.guest_id end'
    || ' from public.listing_conversations c where c.id=$2 and $1 in (c.guest_id,c.host_id)'
    into peer using auth.uid(),p_thread;
  if peer is null then return; end if;
  return query select
    exists(select 1 from stayinko_private.listing_message_blocks b
      where b.blocker_id=auth.uid() and b.blocked_id=peer)
    or exists(select 1 from public.member_blocks b
      where b.blocker_id=auth.uid() and b.blocked_id=peer),
    not stayinko_private.message_blocked(auth.uid(),peer);
end $block$;
revoke all on function public.listing_message_permissions(uuid) from public,anon,authenticated;
grant execute on function public.listing_message_permissions(uuid) to authenticated;
create or replace function public.start_listing_conversation(p_listing uuid)
returns uuid language plpgsql security definer set search_path='' as $body$
declare member uuid := auth.uid(); host uuid; title text; thread uuid;
begin
 if member is null then raise exception 'Sign-in required' using errcode='42501'; end if;
 select owner_id,name into host,title from public.housing_listings
  where id=p_listing and published and not moderation_hidden;
 if host is null or member=host
    or stayinko_private.message_blocked(member,host) then
   raise exception 'Listing is unavailable for messaging' using errcode='22023';
 end if;
 insert into public.listing_conversations(listing_id,guest_id,host_id,listing_title)
 values(p_listing,member,host,title)
 on conflict(listing_id,guest_id) do nothing returning id into thread;
 if thread is null then
  select id into thread from public.listing_conversations
   where listing_id=p_listing and guest_id=member;
 end if;
 return thread;
end $body$;
revoke all on function public.start_listing_conversation(uuid) from public,anon,authenticated;
grant execute on function public.start_listing_conversation(uuid) to authenticated;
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
 if stayinko_private.message_blocked(actor,p_member) then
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
        coalesce(p.nickname,
          case when t.member_a=auth.uid() then t.nickname_b else t.nickname_a end),
        not stayinko_private.message_blocked(t.member_a,t.member_b)
 from public.member_direct_threads t
 left join public.member_profiles p
   on p.member_id=case when t.member_a=auth.uid() then t.member_b else t.member_a end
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
 if stayinko_private.message_blocked(thread.member_a,thread.member_b) then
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
