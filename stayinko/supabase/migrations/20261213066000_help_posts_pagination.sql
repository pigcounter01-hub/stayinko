-- 목록 더보기: 도움 글 필터 조회에 p_limit/p_offset 추가.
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
                   and column_name='sponsored') then
    return;
  end if;

  execute 'create index if not exists community_posts_help_filter_idx'
          || ' on public.community_posts(created_at desc, id desc)'
          || ' where post_details->>''kind'' in (''request'',''offer'')';

  execute $fn$
    drop function if exists public.search_help_posts(text,text,text,text,text,text,integer,integer);
    drop function if exists public.search_help_posts(text,text,text,text,text,text,integer,integer);
    create function public.search_help_posts(
      p_term text default '',
      p_kind text default '',
      p_service text default '',
      p_region text default '',
      p_language text default '',
      p_sort text default 'newest',
      p_limit integer default 100,
      p_offset integer default 0
    )
    returns setof public.community_posts
    language sql stable security invoker set search_path=''
    as $body$
      with filters as (
        select lower(btrim(coalesce(p_term,''))) as term,
          case when p_kind in ('request','offer') then p_kind else '' end as kind,
          case when p_service in ('hospital','airport','gov','translate',
                                  'moving','tutoring','other')
               then p_service else '' end as service,
          lower(btrim(coalesce(p_region,''))) as region,
          lower(btrim(coalesce(p_language,''))) as language,
          case when p_sort in ('oldest','priceAsc','priceDesc')
               then p_sort else 'newest' end as sort,
          least(greatest(coalesce(p_limit,100),1),100) as page_limit,
          greatest(coalesce(p_offset,0),0) as page_offset
      )
      select p.* from public.community_posts p
      cross join filters f
      where p.post_details->>'kind' in ('request','offer')
        and (f.kind = '' or p.post_details->>'kind' = f.kind)
        and (p.post_details->>'status') is distinct from 'taken'
        and not p.sponsored
        and length(f.term) <= 100
        and length(f.region) <= 80
        and length(f.language) <= 80
        and (f.term = '' or strpos(lower(concat_ws(' ',p.subject,p.body,p.category,
              p.topic,p.region,p.area,p.post_details::text)),f.term) > 0)
        and (f.service = '' or p.post_details->>'service' = f.service)
        and (f.region = '' or strpos(lower(concat_ws(' ',
              p.post_details->>'region',p.post_details->>'where',
              p.region,p.area,
              case when jsonb_typeof(p.post_details->'regions') = 'array'
                   then (select string_agg(value,' ')
                           from jsonb_array_elements_text(p.post_details->'regions'))
              end)), f.region) > 0)
        and (f.language = '' or strpos(lower(concat_ws(' ',
              p.post_details->>'language',
              case when jsonb_typeof(p.post_details->'languages') = 'array'
                   then (select string_agg(value,' ')
                           from jsonb_array_elements_text(p.post_details->'languages'))
              end)), f.language) > 0)
      order by
        case when f.sort = 'priceAsc' then
          case when coalesce(p.post_details->>'hourly_price',
                             p.post_details->>'budget') ~ '^[0-9]+(\.[0-9]+)?$'
               then coalesce(p.post_details->>'hourly_price',
                             p.post_details->>'budget')::numeric end
        end asc nulls last,
        case when f.sort = 'priceDesc' then
          case when coalesce(p.post_details->>'hourly_price',
                             p.post_details->>'budget') ~ '^[0-9]+(\.[0-9]+)?$'
               then coalesce(p.post_details->>'hourly_price',
                             p.post_details->>'budget')::numeric end
        end desc nulls last,
        case when f.sort = 'oldest' then p.created_at end asc,
        p.created_at desc, p.id desc
      limit (select page_limit from filters) offset (select page_offset from filters)
    $body$;
    revoke all on function public.search_help_posts(text,text,text,text,text,text,integer,integer)
      from public;
    grant execute on function public.search_help_posts(text,text,text,text,text,text,integer,integer)
      to anon, authenticated;
  $fn$;
end;
$$;

notify pgrst,'reload schema';
