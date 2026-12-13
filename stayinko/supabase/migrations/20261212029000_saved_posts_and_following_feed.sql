create table public.saved_community_posts (
 member_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 post_id uuid not null references public.community_posts(id) on delete cascade,
 saved_at timestamptz not null default now(),
 primary key(member_id,post_id)
);
alter table public.saved_community_posts enable row level security;
revoke all on public.saved_community_posts from public,anon,authenticated;
grant select,delete on public.saved_community_posts to authenticated;
grant insert(post_id) on public.saved_community_posts to authenticated;
create policy "Members see their own bookmarks" on public.saved_community_posts for select to authenticated
 using(member_id=(select auth.uid()));
create policy "Members save visible posts to their own bookmarks" on public.saved_community_posts for insert to authenticated
 with check(member_id=(select auth.uid()) and exists(select 1 from public.community_posts p where p.id=post_id));
create policy "Members remove their own bookmarks" on public.saved_community_posts for delete to authenticated
 using(member_id=(select auth.uid()));

create function public.set_community_bookmark(p_post uuid,p_saved boolean)
returns void language plpgsql security invoker set search_path='' as $$
begin
 if auth.uid() is null or p_saved is null then raise exception 'Invalid bookmark request' using errcode='42501'; end if;
 if p_saved then
  insert into public.saved_community_posts(post_id) values(p_post)
  on conflict(member_id,post_id) do nothing;
 else
  delete from public.saved_community_posts where member_id=auth.uid() and post_id=p_post;
 end if;
end;
$$;

create function public.community_member_feed(p_view text)
returns setof public.community_posts language sql stable security invoker set search_path='' as $$
 select p.* from public.community_posts p
 where (p_view='following' and exists (
   select 1 from public.member_follows f where f.follower_id=auth.uid() and f.followed_id=p.author_id
 )) or (p_view='saved' and exists (
   select 1 from public.saved_community_posts s where s.member_id=auth.uid() and s.post_id=p.id
 ))
 order by p.created_at desc,p.id desc limit 100;
$$;
revoke all on function public.set_community_bookmark(uuid,boolean),public.community_member_feed(text) from public,anon;
grant execute on function public.set_community_bookmark(uuid,boolean),public.community_member_feed(text) to authenticated;
notify pgrst,'reload schema';
