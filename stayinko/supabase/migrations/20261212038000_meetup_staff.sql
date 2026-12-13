alter table public.meetup_memberships
 add column staff boolean not null default false,
 add constraint meetup_staff_must_be_accepted check(not staff or status='accepted');

create function public.can_manage_meetup(p_meetup uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.meetups where id=p_meetup and organizer_id=auth.uid())
 or exists(select 1 from public.meetup_memberships
    where meetup_id=p_meetup and member_id=auth.uid() and status='accepted' and staff);
$$;

create function public.organizer_meetup_members(p_meetup uuid)
returns table(member_id uuid,nickname text,staff boolean)
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.meetups where id=p_meetup and organizer_id=auth.uid())
 then raise exception 'Organizer access required' using errcode='42501'; end if;
 return query select j.member_id,p.nickname,j.staff from public.meetup_memberships j
 join public.member_profiles p on p.member_id=j.member_id
 where j.meetup_id=p_meetup and j.status='accepted'
 order by j.staff desc,lower(p.nickname);
end;
$$;

create function public.set_meetup_staff(p_meetup uuid,p_member uuid,p_staff boolean)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.meetups where id=p_meetup and organizer_id=auth.uid())
 then raise exception 'Organizer access required' using errcode='42501'; end if;
 if p_staff is null then raise exception 'Invalid role' using errcode='22023'; end if;
 update public.meetup_memberships set staff=p_staff
 where meetup_id=p_meetup and member_id=p_member and status='accepted';
 return found;
end;
$$;
revoke all on function public.can_manage_meetup(uuid),public.organizer_meetup_members(uuid),
 public.set_meetup_staff(uuid,uuid,boolean) from public,anon;
grant execute on function public.can_manage_meetup(uuid),public.organizer_meetup_members(uuid),
 public.set_meetup_staff(uuid,uuid,boolean) to authenticated;

alter policy "Organizers schedule future events" on public.meetup_events
 with check(starts_at>now() and public.can_manage_meetup(meetup_id));
alter policy "Authors and organizers remove meetup posts" on public.meetup_board_posts
 using(public.has_meetup_board_access(meetup_id) and (author_id=(select auth.uid()) or public.can_manage_meetup(meetup_id)));

create or replace function public.meetup_applications(p_meetup uuid)
returns table(member_id uuid,nickname text,requested_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.can_manage_meetup(p_meetup) then
  raise exception 'Organizer access required' using errcode='42501';
 end if;
 return query select j.member_id,p.nickname,j.requested_at from public.meetup_memberships j
 join public.member_profiles p on p.member_id=j.member_id
 where j.meetup_id=p_meetup and j.status='pending'
 order by j.requested_at,j.member_id limit 50;
end;
$$;

create or replace function public.decide_meetup_application(p_meetup uuid,p_member uuid,p_requested_at timestamptz,p_approve boolean)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_approve is null or not public.can_manage_meetup(p_meetup) then
  raise exception 'Organizer access required' using errcode='42501';
 end if;
 update public.meetup_memberships set status=case when p_approve then 'accepted' else 'declined' end
 where meetup_id=p_meetup and member_id=p_member and requested_at=p_requested_at and status='pending';
 return found;
end;
$$;

create or replace function public.organizer_event_roster(p_event uuid)
returns table(member_id uuid,nickname text,attended boolean)
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.meetup_events e join public.meetups m on m.id=e.meetup_id where e.id=p_event and public.can_manage_meetup(m.id))
 then raise exception 'Organizer access required' using errcode='42501'; end if;
 return query select p.member_id,p.nickname,a.member_id is not null
 from stayinko_private.meetup_rsvps r join public.member_profiles p on p.member_id=r.member_id
 left join stayinko_private.meetup_attendance a on a.event_id=r.event_id and a.member_id=r.member_id
 where r.event_id=p_event order by lower(p.nickname) limit 500;
end;
$$;

create or replace function public.record_meetup_attendance(p_event uuid,p_members uuid[])
returns boolean language plpgsql security definer set search_path='' as $$
declare event public.meetup_events%rowtype;
begin
 select e.* into event from public.meetup_events e join public.meetups m on m.id=e.meetup_id
 where e.id=p_event and public.can_manage_meetup(m.id) for update of e;
 if not found then raise exception 'Organizer access required' using errcode='42501'; end if;
 if event.completed_at is not null then return false; end if;
 if event.starts_at>now() or p_members is null or cardinality(p_members)>event.capacity
 or exists(select 1 from unnest(p_members) as member(id) where not exists(
   select 1 from stayinko_private.meetup_rsvps r where r.event_id=p_event and r.member_id=member.id
 )) then raise exception 'Invalid attendance list' using errcode='22023'; end if;
 insert into stayinko_private.meetup_attendance(event_id,member_id)
 select distinct p_event,id from unnest(p_members) as member(id);
 update public.meetup_events set completed_at=now() where id=p_event;
 return true;
end;
$$;
notify pgrst,'reload schema';
