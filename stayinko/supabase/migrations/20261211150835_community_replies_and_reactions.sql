create table public.community_replies (
 id uuid primary key default gen_random_uuid(),
 post_id uuid not null references public.community_posts(id) on delete cascade,
 author_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 body text not null check (char_length(body) <= 1000 and body ~ '[^[:space:]]'),
 created_at timestamptz not null default now()
);
create index on public.community_replies(post_id, created_at desc, id desc);
alter table public.community_replies enable row level security;
revoke all on public.community_replies from public, anon, authenticated;
grant select (id,post_id,body,created_at) on public.community_replies to anon, authenticated;
grant insert (post_id,body) on public.community_replies to authenticated;
create policy "Visitors read community replies" on public.community_replies for select to anon,authenticated using (true);
create policy "Members create their own replies" on public.community_replies for insert to authenticated with check (author_id=(select auth.uid()));

create table stayinko_private.community_likes (
 post_id uuid references public.community_posts(id) on delete cascade,
 user_id uuid references auth.users(id) on delete cascade,
 primary key(post_id,user_id)
);
alter table stayinko_private.community_likes enable row level security;
revoke all on stayinko_private.community_likes from public,anon,authenticated;
create function public.community_reactions(p_posts uuid[])
returns table(post_id uuid,likes integer,liked boolean)
language sql stable security definer set search_path='' as $fn$
 select l.post_id,count(*)::integer,coalesce(bool_or(l.user_id=(select auth.uid())),false)
 from stayinko_private.community_likes l
 where cardinality(p_posts) <= 100 and l.post_id=any(p_posts)
 group by l.post_id;
$fn$;
create function public.set_community_like(p_post uuid,p_liked boolean)
returns void language plpgsql security definer set search_path='' as $fn$
declare member uuid := auth.uid();
begin
 if member is null then raise exception 'Sign-in required' using errcode='42501'; end if;
 if p_liked is true then
  insert into stayinko_private.community_likes(post_id,user_id) values(p_post,member) on conflict do nothing;
 else
  delete from stayinko_private.community_likes where post_id=p_post and user_id=member;
 end if;
end;
$fn$;
revoke all on function public.community_reactions(uuid[]) from public,anon,authenticated;
revoke all on function public.set_community_like(uuid,boolean) from public,anon,authenticated;
grant execute on function public.community_reactions(uuid[]) to anon,authenticated;
grant execute on function public.set_community_like(uuid,boolean) to authenticated;
notify pgrst,'reload schema';

