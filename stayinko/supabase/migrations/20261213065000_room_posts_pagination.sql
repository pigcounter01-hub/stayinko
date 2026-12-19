-- 목록 더보기: 방 글 필터 조회에 p_limit/p_offset 추가 (기본값이라 기존 호출 호환).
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
                   and column_name='review_status')
     or not exists(select 1 from information_schema.columns
                 where table_schema='public' and table_name='community_posts'
                   and column_name='sponsored') then
    return;
  end if;

  execute 'create index if not exists community_posts_room_filter_idx'
          || ' on public.community_posts(created_at desc, id desc)'
          || ' where post_details->>''kind'' = ''room''';

  execute $fn$
    drop function if exists public.search_room_posts(text,text,bigint,bigint,date,text,boolean,integer,integer);
    drop function if exists public.search_room_posts(text,text,bigint,bigint,date,text,boolean,integer,integer);
    create function public.search_room_posts(
      p_term text default '',
      p_neighborhood text default '',
      p_max_rent bigint default null,
      p_max_deposit bigint default null,
      p_available_by date default null,
      p_room_type text default '',
      p_evidence_only boolean default false,
      p_limit integer default 100,
      p_offset integer default 0
    )
    returns setof public.community_posts
    language sql stable security invoker set search_path=''
    as $body$
      with filters as (
        select lower(btrim(coalesce(p_term,''))) as term,
          lower(btrim(coalesce(p_neighborhood,''))) as neighborhood,
          case when p_max_rent between 0 and 100000000 then p_max_rent end as max_rent,
          case when p_max_deposit between 0 and 100000000 then p_max_deposit end as max_deposit,
          p_available_by as available_by,
          case when p_room_type in ('studio','coliving','women_only','officeTel','other')
               then p_room_type else '' end as room_type,
          coalesce(p_evidence_only,false) as evidence_only,
          least(greatest(coalesce(p_limit,100),1),100) as page_limit,
          greatest(coalesce(p_offset,0),0) as page_offset
      )
      select p.* from public.community_posts p
      cross join filters f
      where p.post_details->>'kind' = 'room'
        and (p.post_details->>'status') is distinct from 'taken'
        and not p.sponsored
        and length(f.term) <= 100
        and (f.term = '' or strpos(lower(concat_ws(' ',p.subject,p.body,p.category,
              p.topic,p.region,p.area,p.post_details::text)),f.term) > 0)
        and (f.neighborhood = '' or strpos(lower(concat_ws(' ',
              p.post_details->>'neighborhood',p.area,p.region,
              p.post_details->>'station',p.post_details->>'university')),
              f.neighborhood) > 0)
        and (f.max_rent is null or (
              p.post_details->>'rent' ~ '^[0-9]+(\.[0-9]+)?$'
              and (p.post_details->>'rent')::numeric <= f.max_rent))
        and (f.max_deposit is null or (
              p.post_details->>'deposit' ~ '^[0-9]+(\.[0-9]+)?$'
              and (p.post_details->>'deposit')::numeric <= f.max_deposit))
        and (f.available_by is null or (
              p.post_details->>'available' ~ '^\d{4}-\d{2}-\d{2}$'
              and (p.post_details->>'available')::date <= f.available_by))
        and (f.room_type = ''
              or p.post_details->>'room_type' = f.room_type
              or (f.room_type = 'women_only'
                  and p.post_details->'women_only' = 'true'::jsonb))
        and (not f.evidence_only or p.review_status = 'approved')
      order by p.created_at desc, p.id desc
      limit (select page_limit from filters) offset (select page_offset from filters)
    $body$;
    revoke all on function public.search_room_posts(text,text,bigint,bigint,date,text,boolean,integer,integer)
      from public;
    grant execute on function public.search_room_posts(text,text,bigint,bigint,date,text,boolean,integer,integer)
      to anon, authenticated;
  $fn$;
end;
$$;

notify pgrst,'reload schema';
