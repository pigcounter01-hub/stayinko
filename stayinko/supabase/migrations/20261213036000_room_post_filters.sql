-- 기획 v2: 방 글 검색 필터 서버 조회.
-- 동네·월세 상한·보증금 상한·입주 가능일·방 종류·증빙 확인만 보기를
-- 서버에서 걸러, 글이 많아져도 목록이 느려지지 않게 한다.
-- security invoker라 기존 RLS(증빙 확인 전 비공개, 재확인 만료 숨김,
-- 차단)를 그대로 따른다. 마감 글과 스폰서 글은 제외한다.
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
    drop function if exists public.search_room_posts(text,text,bigint,bigint,date,text,boolean);
    create function public.search_room_posts(
      p_term text default '',
      p_neighborhood text default '',
      p_max_rent bigint default null,
      p_max_deposit bigint default null,
      p_available_by date default null,
      p_room_type text default '',
      p_evidence_only boolean default false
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
          coalesce(p_evidence_only,false) as evidence_only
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
      limit 100
    $body$;
    revoke all on function public.search_room_posts(text,text,bigint,bigint,date,text,boolean)
      from public;
    grant execute on function public.search_room_posts(text,text,bigint,bigint,date,text,boolean)
      to anon, authenticated;
  $fn$;
end;
$$;

notify pgrst,'reload schema';
