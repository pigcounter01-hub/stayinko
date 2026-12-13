alter table public.meetups add column topic text check (
 topic in ('Food','Travel','Housing','Local help','Language','Culture','Outdoors','Community')
);
grant insert(topic) on public.meetups to authenticated;

create function public.my_discovery_suggestions()
returns jsonb language sql stable security invoker set search_path='' as $$
 with preferences as (
  select lower(btrim(city)) city,interests from public.member_profiles where member_id=auth.uid()
 ), members as (
  select p.nickname,common.topics,(pref.city<>'' and lower(btrim(p.city))=pref.city) same_city
  from public.member_profiles p cross join preferences pref
  cross join lateral (
   select array(select distinct topic from unnest(p.interests) topic where topic=any(pref.interests) order by topic) topics
  ) common
  where p.member_id<>auth.uid()
   and (cardinality(common.topics)>0 or (pref.city<>'' and lower(btrim(p.city))=pref.city))
   and not exists(select 1 from public.member_follows f where f.follower_id=auth.uid() and f.followed_id=p.member_id)
  order by cardinality(common.topics) desc,same_city desc,lower(p.nickname) limit 8
 ), meetups as (
  select m.id,m.title,m.city,
    case when m.topic=any(pref.interests) then m.topic end match_topic,
    (pref.city<>'' and lower(btrim(m.city))=pref.city) same_city
  from public.meetups m cross join preferences pref
  where m.organizer_id<>auth.uid() and public.community_member_visible(m.organizer_id)
   and (m.topic=any(pref.interests) or (pref.city<>'' and lower(btrim(m.city))=pref.city))
   and not exists(select 1 from public.meetup_memberships j
    where j.meetup_id=m.id and j.member_id=auth.uid() and j.status in ('pending','accepted'))
  order by (m.topic=any(pref.interests)) desc nulls last,same_city desc,m.created_at desc,m.id desc limit 8
 )
 select jsonb_build_object(
  'members',coalesce((select jsonb_agg(to_jsonb(members)) from members),'[]'),
  'meetups',coalesce((select jsonb_agg(to_jsonb(meetups)) from meetups),'[]')
 );
$$;
revoke all on function public.my_discovery_suggestions() from public,anon;
grant execute on function public.my_discovery_suggestions() to authenticated;
notify pgrst,'reload schema';
