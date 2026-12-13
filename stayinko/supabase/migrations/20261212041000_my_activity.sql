create index meetup_rsvps_member on stayinko_private.meetup_rsvps(member_id,event_id);
create index meetup_attendance_member on stayinko_private.meetup_attendance(member_id,event_id);
create index challenge_participants_member on public.challenge_participants(member_id,challenge_id);
create index challenge_badges_member on public.challenge_badges(member_id,awarded_at desc);

create function public.my_stayinko_activity()
returns jsonb language sql stable security definer set search_path='' as $$
 with member as (
  select auth.uid() id,(now() at time zone 'Asia/Seoul')::date today
 ), groups_joined as (
  select m.id,m.title,m.city,m.organizer_id=member.id as organizer
  from public.meetups m cross join member
  where m.organizer_id=member.id or exists (
   select 1 from public.meetup_memberships j
   where j.meetup_id=m.id and j.member_id=member.id and j.status='accepted'
  )
  order by m.created_at desc,m.id desc limit 30
 ), upcoming as (
  select e.id,e.meetup_id,e.title,e.venue,e.starts_at
  from stayinko_private.meetup_rsvps r join public.meetup_events e on e.id=r.event_id cross join member
  where r.member_id=member.id and e.starts_at>now() and e.completed_at is null
  order by e.starts_at,e.id limit 30
 ), attended as (
  select e.id,e.meetup_id,e.title,e.starts_at
  from stayinko_private.meetup_attendance a join public.meetup_events e on e.id=a.event_id cross join member
  where a.member_id=member.id
  order by e.starts_at desc,e.id desc limit 30
 ), ongoing as (
  select c.id,c.title,c.starts_on,c.ends_on,
   (select count(*) from public.challenge_checkins i where i.challenge_id=c.id and i.member_id=member.id) checked_days,
   c.ends_on-c.starts_on+1 total_days
  from public.challenge_participants p join public.challenges c on c.id=p.challenge_id cross join member
  where p.member_id=member.id and p.active and member.today between c.starts_on and c.ends_on
   and not exists(select 1 from public.challenge_badges b where b.challenge_id=c.id and b.member_id=member.id)
  order by c.ends_on,c.id limit 30
 ), completed as (
  select c.id,c.title,b.awarded_at
  from public.challenge_badges b join public.challenges c on c.id=b.challenge_id cross join member
  where b.member_id=member.id order by b.awarded_at desc,c.id limit 30
 )
 select jsonb_build_object(
  'meetups',coalesce((select jsonb_agg(to_jsonb(groups_joined)) from groups_joined),'[]'),
  'upcoming',coalesce((select jsonb_agg(to_jsonb(upcoming)) from upcoming),'[]'),
  'attended',coalesce((select jsonb_agg(to_jsonb(attended)) from attended),'[]'),
  'ongoing',coalesce((select jsonb_agg(to_jsonb(ongoing)) from ongoing),'[]'),
  'completed',coalesce((select jsonb_agg(to_jsonb(completed)) from completed),'[]')
 );
$$;
revoke all on function public.my_stayinko_activity() from public,anon;
grant execute on function public.my_stayinko_activity() to authenticated;
notify pgrst,'reload schema';
