create function public.my_activity_summary()
returns jsonb language sql stable security definer set search_path='' as $$
 with activity(kind,occurred_on) as (
  select 'posts',(p.created_at at time zone 'UTC')::date
  from public.community_posts p
  where p.author_id=auth.uid() and not p.moderation_hidden and not p.is_repost
  union all
  select 'attended',(e.starts_at at time zone 'UTC')::date
  from stayinko_private.meetup_attendance a join public.meetup_events e on e.id=a.event_id
  where a.member_id=auth.uid()
  union all
  select 'checkins',c.checked_on
  from public.challenge_checkins c where c.member_id=auth.uid()
  union all
  select 'referrals',(r.accepted_at at time zone 'UTC')::date
  from stayinko_private.friend_referrals r where r.inviter_id=auth.uid()
 ), today as (
  select (now() at time zone 'UTC')::date as utc_date
 ), totals as (
  select k.kind,count(a.kind) filter(where a.occurred_on>=today.utc_date-6) as last_week,
    count(a.kind) as last_month
  from (values ('posts'),('attended'),('checkins'),('referrals')) k(kind)
  cross join today
  left join activity a on a.kind=k.kind and a.occurred_on between today.utc_date-29 and today.utc_date
  group by k.kind
 )
 select jsonb_object_agg(kind,jsonb_build_object('days_7',last_week,'days_30',last_month))
 from totals;
$$;
revoke all on function public.my_activity_summary() from public,anon;
grant execute on function public.my_activity_summary() to authenticated;
notify pgrst,'reload schema';
