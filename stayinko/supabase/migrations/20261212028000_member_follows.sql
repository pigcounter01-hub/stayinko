create table public.member_follows (
 follower_id uuid not null default auth.uid() references public.member_profiles(member_id) on delete cascade,
 followed_id uuid not null references public.member_profiles(member_id) on delete cascade,
 created_at timestamptz not null default now(),
 primary key(follower_id,followed_id),
 check (follower_id <> followed_id)
);
create index member_follows_incoming on public.member_follows(followed_id,follower_id);
alter table public.member_follows enable row level security;
revoke all on public.member_follows from public,anon,authenticated;
grant select on public.member_follows to authenticated;

create policy "Members see connections involving themselves" on public.member_follows for select to authenticated
 using (
  (follower_id=(select auth.uid()) and exists(select 1 from public.member_profiles p where p.member_id=followed_id))
  or (followed_id=(select auth.uid()) and exists(select 1 from public.member_profiles p where p.member_id=follower_id))
 );
create function public.set_member_follow(p_member uuid,p_follow boolean)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid();
begin
 if actor is null or p_member is null or p_member=actor or p_follow is null then
  raise exception 'Invalid follow request' using errcode='22023';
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

create function public.my_member_connections(p_incoming boolean,p_after text default null)
returns table(nickname text) language sql stable security invoker set search_path='' as $$
 select p.nickname
 from public.member_follows f
 join public.member_profiles p on p.member_id=case when p_incoming then f.follower_id else f.followed_id end
 where (case when p_incoming then f.followed_id else f.follower_id end)=auth.uid()
  and (p_after is null or lower(p.nickname)>lower(p_after))
 order by lower(p.nickname) limit 50;
$$;
revoke all on function public.set_member_follow(uuid,boolean),public.my_member_connections(boolean,text) from public,anon;
grant execute on function public.set_member_follow(uuid,boolean),public.my_member_connections(boolean,text) to authenticated;
notify pgrst,'reload schema';
