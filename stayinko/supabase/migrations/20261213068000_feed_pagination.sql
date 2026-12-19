-- 목록 더보기: 검색 피드와 회원 피드(저장·팔로잉·관심)에
-- p_limit/p_offset을 추가한다. 기본값이라 기존 호출은 그대로 동작한다.
-- 적용 순서: DB 먼저, 프런트 나중. 전제 테이블이 없으면 건너뛴다.

do $$
begin
  if to_regclass('public.community_posts') is null then
    return;
  end if;
  execute $fn$
    drop function if exists public.search_community_feed(text,text);
    drop function if exists public.search_community_feed(text,text,integer,integer);
    create function public.search_community_feed(
      p_term text,p_category text,
      p_limit integer default 100,p_offset integer default 0)
    returns setof public.community_posts
    language sql stable security invoker set search_path=''
    as $body$
      with filters as (
        select lower(btrim(coalesce(p_term,''))) as term,
          coalesce(nullif(lower(btrim(p_category)),''),'all') as category,
          least(greatest(coalesce(p_limit,100),1),100) as page_limit,
          greatest(coalesce(p_offset,0),0) as page_offset
      )
      select p.* from public.community_posts p
      cross join filters f
      cross join lateral (
        select case
          when p.post_details->>'kind' in ('room','looking') then 'housing'
          when p.post_details->>'kind'='request' then 'help-wanted'
          when p.post_details->>'kind'='offer' then 'help-offered'
          when p.post_details->>'kind' in ('travel','food','language','beauty') then p.post_details->>'kind'
          when p.post_details->>'kind' in ('question','general') then 'qa'
          when p.category='Places to stay' or p.topic in ('Looking for a room','Offering a room','Housing advice') then 'housing'
          when p.category='Questions & help' then 'help-wanted'
          when p.category in ('Destinations','Things to see') then 'travel'
          when p.category='Food' then 'food'
          else 'qa'
        end as category
      ) mapped
      where (p.post_details->>'status') is distinct from 'taken'
        and length(f.term)<=100
        and (f.term='' or strpos(lower(concat_ws(' ',p.subject,p.body,p.category,p.topic,p.region,p.area,p.post_details::text)),f.term)>0)
        and (
          f.category='all' or mapped.category=f.category
          or (f.category='help' and mapped.category='help-wanted')
          or (f.category='life' and mapped.category in ('travel','food','language','beauty','qa'))
        )
      order by p.created_at desc,p.id desc
      limit (select page_limit from filters)
      offset (select page_offset from filters)
    $body$;
    revoke all on function public.search_community_feed(text,text,integer,integer) from public;
    grant execute on function public.search_community_feed(text,text,integer,integer)
      to anon,authenticated;
  $fn$;

  if to_regclass('public.member_follows') is null
     or to_regclass('public.saved_community_posts') is null
     or to_regclass('public.member_profiles') is null then
    return;
  end if;
  execute $fn$
    drop function if exists public.community_member_feed(text);
    drop function if exists public.community_member_feed(text,integer,integer);
    create function public.community_member_feed(
      p_view text,p_limit integer default 100,p_offset integer default 0)
    returns setof public.community_posts
    language sql stable security invoker set search_path='' as $body$
     select p.* from public.community_posts p
     where (p_view='following' and exists (
       select 1 from public.member_follows f
        where f.follower_id=auth.uid() and f.followed_id=p.author_id
     )) or (p_view='saved' and exists (
       select 1 from public.saved_community_posts s
        where s.member_id=auth.uid() and s.post_id=p.id
     )) or (p_view='interests' and exists (
       select 1 from public.member_profiles profile
       where profile.member_id=auth.uid() and profile.interests && case p.category
         when 'Food' then array['Food']
         when 'Destinations' then array['Travel','Outdoors']
         when 'Places to stay' then array['Housing']
         when 'Things to see' then array['Travel','Culture','Outdoors']
         when 'Questions & help' then array['Local help','Language','Community']
         when 'General' then array['Community']
         else array[]::text[]
       end
     ))
     order by p.created_at desc,p.id desc
     limit least(greatest(coalesce(p_limit,100),1),100)
     offset greatest(coalesce(p_offset,0),0)
    $body$;
    revoke all on function public.community_member_feed(text,integer,integer)
      from public,anon;
    grant execute on function public.community_member_feed(text,integer,integer)
      to authenticated;
  $fn$;
end;
$$;

notify pgrst,'reload schema';
