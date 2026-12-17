-- 기획 v2: 운영자 대기열 요약.
-- 방 글 증빙 확인, 신고(우선 신고 포함), 호스트 매물 검수, 계정 삭제 요청의
-- 대기 건수를 한 번에 돌려준다. 건수는 각 처리 화면의 목록 조건과 같은
-- 기준으로 센다. 운영자만 볼 수 있다.
--
-- 운영 DB는 저장소 마이그레이션을 전부 적용한 상태가 아닐 수 있어,
-- 전제 테이블·컬럼이 없는 환경에서도 적용되는 조건부·멱등 SQL로 둔다.
-- 없는 대기열은 0건으로 센다.

create schema if not exists stayinko_private;

create table if not exists stayinko_private.help_operators (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table stayinko_private.help_operators enable row level security;
revoke all on stayinko_private.help_operators from public,anon,authenticated;

drop function if exists public.operator_queue_summary();
create function public.operator_queue_summary()
returns table(room_reviews integer,reports integer,priority_reports integer,
              housing_reviews integer,deletion_requests integer)
language plpgsql stable security definer set search_path='' as $$
declare
  room_count integer := 0;
  report_count integer := 0;
  priority_count integer := 0;
  housing_count integer := 0;
  deletion_count integer := 0;
begin
  if not exists(select 1 from stayinko_private.help_operators
                 where user_id=auth.uid()) then
    raise exception 'Access denied' using errcode='42501';
  end if;

  -- 방 글 증빙 확인 대기: operator_room_post_reviews 목록과 같은 조건.
  if to_regclass('public.community_posts') is not null
     and to_regclass('stayinko_private.room_post_review_documents') is not null
     and exists(select 1 from information_schema.columns
                 where table_schema='public' and table_name='community_posts'
                   and column_name='review_status') then
    execute 'select count(*)::integer from public.community_posts p'
            || ' join stayinko_private.room_post_review_documents d on d.post_id=p.id'
            || ' where p.review_status=''pending'''
            || ' and d.path is not null and d.deleted_at is null'
      into room_count;
  end if;

  -- 신고 대기: 처리 전(pending) 신고와 그중 우선 신고.
  if to_regclass('stayinko_private.content_reports') is not null then
    execute 'select count(*)::integer,'
            || ' count(*) filter (where reason in (''fake_room'',''prepayment'')'
            || '   or (reason=''misleading'''
            || '       and original->''post_details''->>''kind''=''room''))::integer'
            || ' from stayinko_private.content_reports'
            || ' where decision=''pending'''
      into report_count,priority_count;
  end if;

  -- 호스트 매물 검수 대기: operator_housing_reviews 목록과 같은 조건.
  if to_regclass('public.housing_listings') is not null
     and to_regclass('stayinko_private.listing_review_documents') is not null
     and exists(select 1 from information_schema.columns
                 where table_schema='public' and table_name='housing_listings'
                   and column_name='reviewed_at') then
    execute 'select count(*)::integer from public.housing_listings l'
            || ' join stayinko_private.listing_review_documents d'
            || '   on d.listing_id=l.id'
            || ' where d.review_note is null and l.reviewed_at is null'
            || ' and not l.moderation_hidden'
      into housing_count;
  end if;

  -- 계정 삭제 요청: operator_account_deletion_requests 목록과 같은 조건.
  if to_regclass('stayinko_private.account_deletion_requests') is not null then
    execute 'select count(*)::integer'
            || ' from stayinko_private.account_deletion_requests'
      into deletion_count;
  end if;

  return query select room_count,report_count,priority_count,
                      housing_count,deletion_count;
end;
$$;
revoke all on function public.operator_queue_summary() from public,anon;
grant execute on function public.operator_queue_summary() to authenticated;
notify pgrst,'reload schema';
