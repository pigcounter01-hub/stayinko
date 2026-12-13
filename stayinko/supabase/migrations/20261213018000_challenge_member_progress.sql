create function public.my_challenge_progress(p_challenges uuid[])
returns table(challenge_id uuid,active boolean,days_completed integer,total_days integer,
  streak_days integer,checked_in_today boolean,has_badge boolean,latest_photo_path text)
language sql stable security invoker set search_path=''
as $$
  with clock as (select (now() at time zone 'Asia/Seoul')::date today)
  select c.id,p.active,stats.days_completed,c.ends_on-c.starts_on+1,
    greatest(0,coalesce(missing.gap,anchor.last_day-c.starts_on+1)),
    stats.checked_today,b.challenge_id is not null,stats.latest_photo
  from public.challenges c
  join public.challenge_participants p on p.challenge_id=c.id
  cross join clock
  cross join lateral (
    select count(*)::integer days_completed,
      coalesce(bool_or(i.checked_on=clock.today),false) checked_today,
      (array_agg(i.photo_path order by i.checked_on desc) filter(where i.photo_path is not null))[1] latest_photo
    from public.challenge_checkins i
    where i.challenge_id=c.id and i.checked_on between c.starts_on and least(c.ends_on,clock.today)
  ) stats
  cross join lateral (
    select least(c.ends_on,clock.today-case when stats.checked_today then 0 else 1 end) last_day
  ) anchor
  cross join lateral (
    select min(step.days_ago) gap
    from generate_series(0,anchor.last_day-c.starts_on) step(days_ago)
    where not exists (
      select 1 from public.challenge_checkins i
      where i.challenge_id=c.id and i.checked_on=anchor.last_day-step.days_ago
    )
  ) missing
  left join public.challenge_badges b on b.challenge_id=c.id
  where c.id=any(p_challenges[1:50]);
$$;

revoke all on function public.my_challenge_progress(uuid[]) from public,anon;
grant execute on function public.my_challenge_progress(uuid[]) to authenticated;
