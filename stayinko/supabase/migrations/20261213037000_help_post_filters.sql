-- 기획 v2: 도움 글 검색 필터 서버 조회.
-- 분야(service)·지역·언어와 도움 필요(request)/제공(offer) 구분,
-- 정렬(최신순·오래된순·가격 낮은 순·가격 높은 순)을 서버에서 걸러,
-- 글이 많아져도 목록이 느려지지 않게 한다.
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
                   and column_name='sponsored') then
    return;
  end if;

  execute 'create index if not exists community_posts_help_filter_idx'
          || ' on public.community_posts(created_at desc, id desc)'
          || ' where post_details->>''kind'' in (''request'',''offer'')';

  execute $fn$
    drop function if exists public.search_help_posts(text,text,text,text,text,text);
    create function public.search_help_posts(
      p_term text default '',
      p_kind text default '',
      p_service text default '',
      p_region text default '',
      p_language text default '',
      p_sort text default 'newest'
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
               then p_sort else 'newest' end as sort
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
      limit 100
    $body$;
    revoke all on function public.search_help_posts(text,text,text,text,text,text)
      from public;
    grant execute on function public.search_help_posts(text,text,text,text,text,text)
      to anon, authenticated;
  $fn$;
end;
$$;

notify pgrst,'reload schema';
