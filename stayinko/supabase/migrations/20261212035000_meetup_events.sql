create table public.meetup_events (
 id uuid primary key default gen_random_uuid(),
 meetup_id uuid not null references public.meetups(id) on delete cascade,
 title text not null check(length(btrim(title)) between 1 and 100),
 venue text not null check(length(btrim(venue)) between 1 and 150),
 starts_at timestamptz not null,
 capacity integer not null check(capacity between 1 and 500),
 unique(id,meetup_id)
);
create index meetup_events_schedule on public.meetup_events(meetup_id,starts_at,id);

create table stayinko_private.meetup_rsvps (
 event_id uuid not null,
 meetup_id uuid not null,
 member_id uuid not null,
 primary key(event_id,member_id),
 foreign key(event_id,meetup_id) references public.meetup_events(id,meetup_id) on delete cascade,
 foreign key(meetup_id,member_id) references public.meetup_memberships(meetup_id,member_id) on delete cascade
);
alter table public.meetup_events enable row level security;
alter table stayinko_private.meetup_rsvps enable row level security;
revoke all on public.meetup_events,stayinko_private.meetup_rsvps from public,anon,authenticated;
grant insert(meetup_id,title,venue,starts_at,capacity) on public.meetup_events to authenticated;
create policy "Organizers schedule future events" on public.meetup_events for insert to authenticated
 with check(starts_at>now() and exists (
   select 1 from public.meetups where id=meetup_id and organizer_id=(select auth.uid())
 ));

create function public.meetup_event_schedule(p_meetup uuid)
returns table(id uuid,title text,venue text,starts_at timestamptz,capacity integer,attending bigint,joined boolean)
language sql stable security definer set search_path='' as $$
 select e.id,e.title,e.venue,e.starts_at,e.capacity,
   (select count(*) from stayinko_private.meetup_rsvps r where r.event_id=e.id),
   exists(select 1 from stayinko_private.meetup_rsvps r where r.event_id=e.id and r.member_id=auth.uid())
 from public.meetup_events e
 where e.meetup_id=p_meetup and (
  exists(select 1 from public.meetups m where m.id=p_meetup and m.organizer_id=auth.uid())
  or exists(select 1 from public.meetup_memberships m where m.meetup_id=p_meetup and m.member_id=auth.uid() and m.status='accepted')
 )
 order by e.starts_at,e.id limit 50;
$$;

create function public.set_meetup_rsvp(p_event uuid,p_join boolean)
returns text language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); event public.meetup_events%rowtype;
begin
 if actor is null or p_join is null then raise exception 'Sign-in required' using errcode='42501'; end if;
 select * into event from public.meetup_events where id=p_event for update;
 if not found or event.starts_at<=now() then raise exception 'Event unavailable' using errcode='22023'; end if;
 if not p_join then
  delete from stayinko_private.meetup_rsvps where event_id=p_event and member_id=actor;
  return 'cancelled';
 end if;
 perform 1 from public.meetup_memberships where meetup_id=event.meetup_id and member_id=actor and status='accepted' for key share;
 if not found then raise exception 'Membership required' using errcode='42501'; end if;
 if exists(select 1 from stayinko_private.meetup_rsvps where event_id=p_event and member_id=actor) then
  return 'joined';
 end if;
 if (select count(*) from stayinko_private.meetup_rsvps where event_id=p_event)>=event.capacity then
  return 'full';
 end if;
 insert into stayinko_private.meetup_rsvps(event_id,meetup_id,member_id) values(p_event,event.meetup_id,actor);
 return 'joined';
end;
$$;
revoke all on function public.meetup_event_schedule(uuid),public.set_meetup_rsvp(uuid,boolean) from public,anon;
grant execute on function public.meetup_event_schedule(uuid),public.set_meetup_rsvp(uuid,boolean) to authenticated;
notify pgrst,'reload schema';
