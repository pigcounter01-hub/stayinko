-- 기획 v2: 커뮤니티 글 검색 필터 서버 조회.
-- 종류(travel/food/language/beauty/general)·지역·사진 있는 글만과
-- 정렬(최신순·오래된순)을 서버에서 걸러, 글이 많아져도 목록이 느려지지 않게 한다.
-- 방·도움 글은 각 전용 필터(search_room_posts/search_help_posts)가 맡으므로 제외한다.
-- security invoker라 기존 RLS(숨김·차단 등)를 그대로 따른다.
-- 마감(status='taken') 글과 스폰서 글은 기존 목록과 같이 제외한다.
--
-- 운영 DB는 저장소 마이그레이션을 전부 적용한 상태가 아닐 수 있어,
-- 전제 테이블·컬럼이 없는 환경에서도 적용되는 조건부·멱등 SQL로 둔다.
-- 전제가 없으면 함수를 만들지 않고, 프런트는 기존 검색으로 되돌아간다.
-- 적용 순서: DB 먼저, 프런트 나중. 프런트는 RPC가 없어도 동작한다.

do $$
begin
  if to_regclass('public.community_posts') is null then
    return;
  end if;
  if not exists(select 1 from information_schema.columns
                 where table_schema='public' and table_name='community_posts'
                   and column_name='post_details')
     or not exists(select 1 from information_schema.columns
                 where table_schema='public' and table_name='community_posts'
                   and column_name='sponsored')
     or not exists(select 1 from information_schema.columns
                 where table_schema='public' and table_name='community_posts'
                   and column_name='media') then
    return;
  end if;

  execute 'create index if not exists community_posts_community_filter_idx'
          || ' on public.community_posts(created_at desc, id desc)'
          || ' where post_details->>''kind'' in'
          || ' (''travel'',''food'',''language'',''beauty'',''general'')';

  execute $fn$
    drop function if exists public.search_community_posts(text,text,text,boolean,text);
    create function public.search_community_posts(
      p_term text default '',
      p_kind text default '',
      p_region text default '',
      p_photo_only boolean default false,
      p_sort text default 'newest'
    )
    returns setof public.community_posts
    language sql stable security invoker set search_path=''
    as $body$
      with filters as (
        select lower(btrim(coalesce(p_term,''))) as term,
          case when p_kind in ('travel','food','language','beauty','general')
               then p_kind else '' end as kind,
          lower(btrim(coalesce(p_region,''))) as region,
          coalesce(p_photo_only,false) as photo_only,
          case when p_sort = 'oldest' then 'oldest' else 'newest' end as sort
      )
      select p.* from public.community_posts p
      cross join filters f
      where (case
            when p.post_details->>'kind' in ('travel','food','language','beauty','general')
              then p.post_details->>'kind'
            when p.post_details->>'kind' is not null then ''
            when p.category = 'Food' then 'food'
            when p.category in ('Destinations','Things to see') then 'travel'
            when p.category = 'General' then 'general'
            else ''
          end) <> ''
        and (f.kind = '' or (case
            when p.post_details->>'kind' in ('travel','food','language','beauty','general')
              then p.post_details->>'kind'
            when p.post_details->>'kind' is not null then ''
            when p.category = 'Food' then 'food'
            when p.category in ('Destinations','Things to see') then 'travel'
            when p.category = 'General' then 'general'
            else ''
          end) = f.kind)
        and (p.post_details->>'status') is distinct from 'taken'
        and not p.sponsored
        and length(f.term) <= 100
        and length(f.region) <= 80
        and (f.term = '' or strpos(lower(concat_ws(' ',p.subject,p.body,p.category,
              p.topic,p.region,p.area,p.post_details::text)),f.term) > 0)
        and (f.region = '' or strpos(lower(concat_ws(' ',
              p.post_details->>'region',p.post_details->>'where',
              p.region,p.area)), f.region) > 0)
        and (not f.photo_only or (jsonb_typeof(p.media) = 'array'
              and jsonb_array_length(p.media) > 0))
      order by
        case when f.sort = 'oldest' then p.created_at end asc,
        p.created_at desc, p.id desc
      limit 100
    $body$;
    revoke all on function public.search_community_posts(text,text,text,boolean,text)
      from public;
    grant execute on function public.search_community_posts(text,text,text,boolean,text)
      to anon, authenticated;
  $fn$;
end;
$$;

notify pgrst,'reload schema';
