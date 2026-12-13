-- Keep upcoming events visible even when the meetup has a long history.
create or replace function public.meetup_event_schedule(p_meetup uuid)
returns table(id uuid,title text,venue text,starts_at timestamptz,capacity integer,attending bigint,joined boolean,
 fee_minor integer,fee_currency text)
language sql stable security definer set search_path='' as $$
 select e.id,e.title,e.venue,e.starts_at,e.capacity,
   (select count(*) from stayinko_private.meetup_rsvps r where r.event_id=e.id),
   exists(select 1 from stayinko_private.meetup_rsvps r where r.event_id=e.id and r.member_id=auth.uid()),
   e.fee_minor,e.fee_currency
 from public.meetup_events e
 where e.meetup_id=p_meetup and (
  exists(select 1 from public.meetups m where m.id=p_meetup and m.organizer_id=auth.uid())
  or exists(select 1 from public.meetup_memberships m where m.meetup_id=p_meetup and m.member_id=auth.uid() and m.status='accepted')
 )
 order by (e.starts_at<=now()),
   case when e.starts_at>now() then e.starts_at end asc,
   case when e.starts_at<=now() then e.starts_at end desc,
   e.id
 limit 50;
$$;

create or replace function public.meetup_event_completion(p_meetup uuid)
returns table(event_id uuid,completed boolean)
language sql stable security definer set search_path='' as $$
 select e.id,e.completed_at is not null
 from public.meetup_events e where e.meetup_id=p_meetup and public.has_meetup_board_access(p_meetup)
 order by (e.starts_at<=now()),
   case when e.starts_at>now() then e.starts_at end asc,
   case when e.starts_at<=now() then e.starts_at end desc,
   e.id
 limit 50;
$$;
