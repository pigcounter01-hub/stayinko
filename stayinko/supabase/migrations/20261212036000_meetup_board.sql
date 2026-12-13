create table public.meetup_board_posts (
 id uuid primary key default gen_random_uuid(),
 meetup_id uuid not null references public.meetups(id) on delete cascade,
 author_id uuid not null default auth.uid() references public.member_profiles(member_id) on delete cascade,
 body text not null check(length(btrim(body)) between 1 and 2000),
 created_at timestamptz not null default now()
);
create index meetup_board_post_order on public.meetup_board_posts(meetup_id,created_at desc,id desc);
alter table public.meetup_board_posts enable row level security;
revoke all on public.meetup_board_posts from public,anon,authenticated;
grant select,delete on public.meetup_board_posts to authenticated;
grant insert(meetup_id,body),update(body) on public.meetup_board_posts to authenticated;

create function public.has_meetup_board_access(p_meetup uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(
   select 1 from public.meetups m where m.id=p_meetup and m.organizer_id=(select auth.uid())
 ) or exists(
   select 1 from public.meetup_memberships m where m.meetup_id=p_meetup and m.member_id=(select auth.uid()) and m.status='accepted'
 );
$$;
revoke all on function public.has_meetup_board_access(uuid) from public,anon;
grant execute on function public.has_meetup_board_access(uuid) to authenticated;

create policy "Approved members read the meetup board" on public.meetup_board_posts for select to authenticated
 using(public.has_meetup_board_access(meetup_id));
create policy "Approved members post as themselves" on public.meetup_board_posts for insert to authenticated
 with check(author_id=(select auth.uid()) and public.has_meetup_board_access(meetup_id));
create policy "Authors edit their own posts while members" on public.meetup_board_posts for update to authenticated
 using(author_id=(select auth.uid()) and public.has_meetup_board_access(meetup_id))
 with check(author_id=(select auth.uid()) and public.has_meetup_board_access(meetup_id));
create policy "Authors and organizers remove meetup posts" on public.meetup_board_posts for delete to authenticated
 using(public.has_meetup_board_access(meetup_id) and (author_id=(select auth.uid()) or exists(
  select 1 from public.meetups m where m.id=meetup_id and m.organizer_id=(select auth.uid())
  )));
notify pgrst,'reload schema';
