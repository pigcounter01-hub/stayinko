create table public.member_blocks (
 blocker_id uuid not null references auth.users(id) on delete cascade,
 blocked_id uuid not null references auth.users(id) on delete cascade,
 nickname_at_block text not null,
 created_at timestamptz not null default now(),
 primary key(blocker_id,blocked_id),
 check(blocker_id<>blocked_id)
);
create index member_blocks_reverse on public.member_blocks(blocked_id,blocker_id);
alter table public.member_blocks enable row level security;
revoke all on public.member_blocks from public,anon,authenticated;
grant select(blocked_id,nickname_at_block,created_at) on public.member_blocks to authenticated;
create policy "Members see their own blocked list" on public.member_blocks for select to authenticated
 using(blocker_id=(select auth.uid()));

create function stayinko_private.members_are_blocked(p_a uuid,p_b uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.member_blocks
   where (blocker_id=p_a and blocked_id=p_b) or (blocker_id=p_b and blocked_id=p_a));
$$;
revoke all on function stayinko_private.members_are_blocked(uuid,uuid) from public,anon,authenticated;

create function public.community_member_visible(p_member uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select not stayinko_private.members_are_blocked(auth.uid(),p_member);
$$;
revoke all on function public.community_member_visible(uuid) from public;
grant execute on function public.community_member_visible(uuid) to anon,authenticated;

create function public.set_member_block(p_member uuid,p_block boolean)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); label text;
begin
 if actor is null or p_member is null or p_member=actor or p_block is null then
  raise exception 'Invalid block request' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(least(actor,p_member)::text||greatest(actor,p_member)::text,1984));
 if not p_block then
  delete from public.member_blocks where blocker_id=actor and blocked_id=p_member;
  return;
 end if;
 if exists(select 1 from public.member_blocks where blocker_id=actor and blocked_id=p_member) then
  return;
 end if;
 select nickname into label from public.member_profiles
 where member_id=p_member and visibility in ('members','public') and not moderation_hidden;
 if not found or stayinko_private.members_are_blocked(actor,p_member) then
  raise exception 'Profile unavailable' using errcode='42501';
 end if;
 insert into public.member_blocks(blocker_id,blocked_id,nickname_at_block) values(actor,p_member,label);
 delete from public.member_follows where (follower_id=actor and followed_id=p_member)
   or (follower_id=p_member and followed_id=actor);
end;
$$;
revoke all on function public.set_member_block(uuid,boolean) from public,anon;
grant execute on function public.set_member_block(uuid,boolean) to authenticated;

alter policy "Public profile visibility" on public.member_profiles
 using(visibility='public' and not moderation_hidden and public.community_member_visible(member_id));
alter policy "Member profile visibility" on public.member_profiles
 using((visibility='members' and not moderation_hidden and public.community_member_visible(member_id)) or member_id=(select auth.uid()));
alter policy "Members can read community posts" on public.community_posts
 using(not moderation_hidden and public.community_member_visible(author_id));
alter policy "Visitors read community replies" on public.community_replies using(
 public.community_member_visible(author_id) and exists (
  select 1 from public.community_posts p where p.id=community_replies.post_id and not p.moderation_hidden
 ));

create or replace function public.set_member_follow(p_member uuid,p_follow boolean)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid();
begin
 if actor is null or p_member is null or p_member=actor or p_follow is null then
  raise exception 'Invalid follow request' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(least(actor,p_member)::text||greatest(actor,p_member)::text,1984));
 if p_follow and stayinko_private.members_are_blocked(actor,p_member) then
  raise exception 'Profile unavailable' using errcode='42501';
 end if;
 if not p_follow then
  delete from public.member_follows where follower_id=actor and followed_id=p_member;
  return;
 end if;
 if not exists(select 1 from public.member_profiles where member_id=actor)
 or not exists(select 1 from public.member_profiles where member_id=p_member and visibility in ('members','public')) then
  raise exception 'Profile unavailable' using errcode='42501';
 end if;
 insert into public.member_follows(follower_id,followed_id) values(actor,p_member)
 on conflict(follower_id,followed_id) do nothing;
end;
$$;

create or replace function stayinko_private.push_activity_alert(p_recipient uuid,p_actor uuid,p_kind text,p_target uuid,p_title text,p_key text)
returns void language sql security definer set search_path='' as $$
 insert into public.member_alerts(recipient_id,kind,target_id,title,activity_key)
 select p_recipient,p_kind,p_target,p_title,p_key
 where p_recipient is not null and p_recipient is distinct from p_actor
   and not stayinko_private.members_are_blocked(p_actor,p_recipient)
   and not exists(select 1 from public.member_alert_mutes where member_id=p_recipient and kind=p_kind)
 on conflict(recipient_id,kind,activity_key) do nothing;
$$;
notify pgrst,'reload schema';

create or replace function public.community_reactions(p_posts uuid[])
returns table(post_id uuid,likes integer,liked boolean)
language sql stable security definer set search_path='' as $fn$
 select l.post_id,count(*)::integer,coalesce(bool_or(l.user_id=(select auth.uid())),false)
 from stayinko_private.community_likes l
 where cardinality(p_posts) <= 100 and l.post_id=any(p_posts)
 and exists(select 1 from public.community_posts p
  where p.id=l.post_id and not p.moderation_hidden and public.community_member_visible(p.author_id))
 group by l.post_id;
$fn$;

create or replace function public.set_community_like(p_post uuid,p_liked boolean)
returns void language plpgsql security definer set search_path='' as $fn$
declare member uuid := auth.uid();
begin
 if member is null then raise exception 'Sign-in required' using errcode='42501'; end if;
 if p_liked is true then
  if not exists(select 1 from public.community_posts p where p.id=p_post
   and not p.moderation_hidden and public.community_member_visible(p.author_id)) then
   raise exception 'Post unavailable' using errcode='42501';
  end if;
  insert into stayinko_private.community_likes(post_id,user_id) values(p_post,member) on conflict do nothing;
 else
  delete from stayinko_private.community_likes where post_id=p_post and user_id=member;
 end if;
end;
$fn$;
