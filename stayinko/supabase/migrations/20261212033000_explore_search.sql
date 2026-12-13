create function public.search_stayinko(
 p_term text default '',p_category text default null,p_city text default null,
 p_interest text default null,p_oldest boolean default false
)
returns jsonb language sql stable security invoker set search_path='' as $$
 with filters as (
  select lower(left(btrim(coalesce(p_term,'')),100)) term,
   nullif(lower(btrim(p_city)),'') city,
   nullif(btrim(p_category),'') category,
   nullif(btrim(p_interest),'') interest
 ), posts as (
  select p.id,p.subject,left(p.body,180) snippet,p.category
  from public.community_posts p cross join filters f
  where (f.category is null or p.category=f.category)
    and (f.city is null or lower(p.region)=f.city)
    and (f.term='' or strpos(lower(concat_ws(' ',p.subject,p.body,p.category,p.topic,p.region,p.area)),f.term)>0)
  order by case when p_oldest then p.created_at end asc,
           case when not coalesce(p_oldest,false) then p.created_at end desc,p.id
  limit 30
 ), members as (
  select p.nickname,p.country,p.city
  from public.member_profiles p cross join filters f
  where (f.city is null or lower(p.city)=f.city)
    and (f.interest is null or f.interest=any(p.interests))
    and (f.term='' or strpos(lower(concat_ws(' ',p.nickname,p.country,p.city)),f.term)>0)
  order by lower(p.nickname)
  limit 30
 ), challenges as (
  select c.id,c.title,c.daily_goal,c.starts_on,c.ends_on
  from public.challenges c cross join filters f
  where f.term='' or strpos(lower(concat_ws(' ',c.title,c.daily_goal)),f.term)>0
  order by c.ends_on desc,c.id
  limit 30
 )
 select jsonb_build_object(
  'posts',coalesce((select jsonb_agg(to_jsonb(posts)) from posts),'[]'::jsonb),
  'members',coalesce((select jsonb_agg(to_jsonb(members)) from members),'[]'::jsonb),
  'challenges',coalesce((select jsonb_agg(to_jsonb(challenges)) from challenges),'[]'::jsonb)
 );
$$;
revoke all on function public.search_stayinko(text,text,text,text,boolean) from public;
grant execute on function public.search_stayinko(text,text,text,text,boolean) to anon,authenticated;
notify pgrst,'reload schema';
