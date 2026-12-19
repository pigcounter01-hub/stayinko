-- 목록 더보기: 커뮤니티 글 필터 조회에 p_limit/p_offset 추가.
-- 적용 순서: DB 먼저, 프런트 나중. 조건부·멱등.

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
    drop function if exists public.search_community_posts(text,text,text,boolean,text,integer,integer);
    drop function if exists public.search_community_posts(text,text,text,boolean,text,integer,integer);
    create function public.search_community_posts(
      p_term text default '',
      p_kind text default '',
      p_region text default '',
      p_photo_only boolean default false,
      p_sort text default 'newest',
      p_limit integer default 100,
      p_offset integer default 0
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
          case when p_sort = 'oldest' then 'oldest' else 'newest' end as sort,
          least(greatest(coalesce(p_limit,100),1),100) as page_limit,
          greatest(coalesce(p_offset,0),0) as page_offset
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
      limit (select page_limit from filters) offset (select page_offset from filters)
    $body$;
    revoke all on function public.search_community_posts(text,text,text,boolean,text,integer,integer)
      from public;
    grant execute on function public.search_community_posts(text,text,text,boolean,text,integer,integer)
      to anon, authenticated;
  $fn$;
end;
$$;

notify pgrst,'reload schema';
