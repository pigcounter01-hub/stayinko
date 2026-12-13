create table public.meetups (
 id uuid primary key default gen_random_uuid(),
 organizer_id uuid not null default auth.uid() references public.member_profiles(member_id) on delete cascade,
 title text not null check(length(btrim(title)) between 1 and 100),
 description text not null check(length(btrim(description)) between 1 and 1000),
 city text not null check(length(btrim(city)) between 1 and 60),
 admission text not null default 'open' check(admission in('open','approval')),
 created_at timestamptz not null default now()
);
create table public.meetup_memberships (
 meetup_id uuid not null references public.meetups(id) on delete cascade,
 member_id uuid not null references public.member_profiles(member_id) on delete cascade,
 status text not null check(status in('pending','accepted','declined')),
 requested_at timestamptz not null default now(),
 primary key(meetup_id,member_id)
);
create index meetup_memberships_member on public.meetup_memberships(member_id,meetup_id);
alter table public.meetups enable row level security;
alter table public.meetup_memberships enable row level security;
revoke all on public.meetups,public.meetup_memberships from public,anon,authenticated;
grant select on public.meetups to anon,authenticated;
grant insert(title,description,city,admission) on public.meetups to authenticated;
grant select on public.meetup_memberships to authenticated;
create policy "Public meetup catalog" on public.meetups for select to anon,authenticated using(true);
create policy "Members create own meetups" on public.meetups for insert to authenticated
 with check(organizer_id=(select auth.uid()));
create policy "Applicants and organizers see relevant membership" on public.meetup_memberships for select to authenticated
 using(member_id=(select auth.uid()) or exists (
   select 1 from public.meetups m where m.id=meetup_id and m.organizer_id=(select auth.uid())
 ));

create function public.set_meetup_membership(p_meetup uuid,p_join boolean)
returns text language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); meeting public.meetups%rowtype; result text;
begin
 if actor is null or p_join is null then raise exception 'Sign-in required' using errcode='42501'; end if;
 select * into meeting from public.meetups where id=p_meetup;
 if not found or meeting.organizer_id=actor then raise exception 'Meetup unavailable' using errcode='22023'; end if;
 if not p_join then
  delete from public.meetup_memberships where meetup_id=p_meetup and member_id=actor;
  return 'none';
 end if;
 if not exists(select 1 from public.member_profiles where member_id=actor) then
  raise exception 'Complete a member profile first' using errcode='42501';
 end if;
 insert into public.meetup_memberships as membership(meetup_id,member_id,status)
 values(p_meetup,actor,case when meeting.admission='open' then 'accepted' else 'pending' end)
 on conflict(meetup_id,member_id) do update
 set status=case when membership.status='declined' then excluded.status else membership.status end,
     requested_at=case when membership.status='declined' then now() else membership.requested_at end
 returning status into result;
 return result;
end;
$$;

create function public.meetup_applications(p_meetup uuid)
returns table(member_id uuid,nickname text,requested_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.meetups where id=p_meetup and organizer_id=auth.uid()) then
  raise exception 'Organizer access required' using errcode='42501';
 end if;
 return query select j.member_id,p.nickname,j.requested_at from public.meetup_memberships j
 join public.member_profiles p on p.member_id=j.member_id
 where j.meetup_id=p_meetup and j.status='pending'
 order by j.requested_at,j.member_id limit 50;
end;
$$;

create function public.decide_meetup_application(p_meetup uuid,p_member uuid,p_requested_at timestamptz,p_approve boolean)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_approve is null or not exists(select 1 from public.meetups where id=p_meetup and organizer_id=auth.uid()) then
  raise exception 'Organizer access required' using errcode='42501';
 end if;
 update public.meetup_memberships set status=case when p_approve then 'accepted' else 'declined' end
 where meetup_id=p_meetup and member_id=p_member and requested_at=p_requested_at and status='pending';
 return found;
end;
$$;

create function public.search_meetups(p_term text default '',p_city text default null)
returns setof public.meetups language sql stable security invoker set search_path='' as $$
 select m.* from public.meetups m
 where (nullif(btrim(p_city),'') is null or lower(m.city)=lower(btrim(p_city)))
 and strpos(lower(concat_ws(' ',m.title,m.city,m.description)),lower(left(btrim(coalesce(p_term,'')),100)))>0
 order by m.created_at desc,m.id desc limit 30;
$$;

revoke all on function public.set_meetup_membership(uuid,boolean),public.meetup_applications(uuid),
 public.decide_meetup_application(uuid,uuid,timestamptz,boolean),public.search_meetups(text,text) from public,anon;
grant execute on function public.set_meetup_membership(uuid,boolean),public.meetup_applications(uuid),
 public.decide_meetup_application(uuid,uuid,timestamptz,boolean) to authenticated;
grant execute on function public.search_meetups(text,text) to anon,authenticated;
notify pgrst,'reload schema';
