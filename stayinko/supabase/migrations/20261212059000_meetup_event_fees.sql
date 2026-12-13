alter table public.meetup_events
 add column fee_minor integer not null default 0 check(fee_minor between 0 and 10000000),
 add column fee_currency text not null default 'KRW' check(fee_currency in('KRW','USD','EUR','JPY','GBP'));
grant insert(fee_minor,fee_currency) on public.meetup_events to authenticated;

drop function public.meetup_event_schedule(uuid);
create function public.meetup_event_schedule(p_meetup uuid)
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
 order by e.starts_at,e.id limit 50;
$$;
revoke all on function public.meetup_event_schedule(uuid) from public,anon;
grant execute on function public.meetup_event_schedule(uuid) to authenticated;
notify pgrst,'reload schema';
