-- 버그 헌팅: 통합 검색 마감 글 포함, 상세 필드 검색 누락.
create or replace function public.search_stayinko(
 p_term text default '',p_category text default null,p_city text default null,
 p_interest text default null,p_oldest boolean default false
)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  term text := lower(left(btrim(coalesce(p_term,'')),100));
  city_filter text := nullif(lower(btrim(coalesce(p_city,''))),'');
  category_filter text := nullif(btrim(coalesce(p_category,'')),'');
  interest_filter text := nullif(btrim(coalesce(p_interest,'')),'');
  posts jsonb;
  members jsonb;
  challenges jsonb := '[]'::jsonb;
begin
  select coalesce(jsonb_agg(to_jsonb(hits)),'[]'::jsonb) into posts
    from (
      select p.id,p.subject,left(p.body,180) as snippet,p.category,p.post_details
        from public.community_posts p
       where not p.sponsored and not p.moderation_hidden
         and coalesce(p.post_details->>'status','available')<>'taken'
         and (category_filter is null or p.category=category_filter)
         and (city_filter is null or lower(p.region)=city_filter)
         and (term='' or strpos(lower(concat_ws(' ',p.subject,p.body,p.category,
                                                p.topic,p.region,p.area,p.post_details::text)),term)>0)
       order by case when p_oldest then p.created_at end asc,
                case when not coalesce(p_oldest,false) then p.created_at end desc,p.id
       limit 30
    ) hits;
  select coalesce(jsonb_agg(to_jsonb(hits)),'[]'::jsonb) into members
    from (
      select p.nickname,p.country,p.city
        from public.member_profiles p
       where p.nickname is not null and not p.moderation_hidden
         and (city_filter is null or lower(p.city)=city_filter)
         and (interest_filter is null or interest_filter=any(p.interests))
         and (term='' or strpos(lower(concat_ws(' ',p.nickname,p.country,p.city)),term)>0)
       order by lower(p.nickname)
       limit 30
    ) hits;
  -- 챌린지는 제외 범위라 새로 만들지 않는다. 테이블이 이미 있는 환경에서만
  -- 기존 호출 호환을 위해 결과를 채운다.
  if to_regclass('public.challenges') is not null then
    execute 'select coalesce(jsonb_agg(to_jsonb(hits)),''[]''::jsonb) from ('
            || 'select c.id,c.title,c.daily_goal,c.starts_on,c.ends_on'
            || ' from public.challenges c'
            || ' where $1='''' or strpos(lower(concat_ws('' '',c.title,c.daily_goal)),$1)>0'
            || ' order by c.ends_on desc,c.id limit 30) hits'
      into challenges using term;
  end if;
  return jsonb_build_object('posts',posts,'members',members,'challenges',challenges);
end;
$$;
revoke all on function public.search_stayinko(text,text,text,text,boolean) from public;
grant execute on function public.search_stayinko(text,text,text,text,boolean)
  to anon,authenticated;

notify pgrst,'reload schema';
