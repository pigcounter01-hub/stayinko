-- 기획 v2: 운영자 통계.
-- 최근 7일·30일 가입, 방/도움/커뮤니티 게시글, 신고 수와 증빙 대기 수를
-- 한 번에 돌려준다. 운영자만 볼 수 있다.
-- 운영 DB에 전제 테이블이 없을 수 있어 조건부·멱등 SQL로 둔다.
-- 없는 항목은 0건으로 센다.

create schema if not exists stayinko_private;

create table if not exists stayinko_private.help_operators (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table stayinko_private.help_operators enable row level security;
revoke all on stayinko_private.help_operators from public,anon,authenticated;

drop function if exists public.operator_stats();
create function public.operator_stats()
returns table(signups_7d integer,signups_30d integer,
              room_posts_7d integer,room_posts_30d integer,
              help_posts_7d integer,help_posts_30d integer,
              community_posts_7d integer,community_posts_30d integer,
              reports_7d integer,reports_30d integer,
              evidence_pending integer)
language plpgsql stable security definer set search_path='' as $$
declare
  s7 integer := 0; s30 integer := 0;
  r7 integer := 0; r30 integer := 0;
  h7 integer := 0; h30 integer := 0;
  c7 integer := 0; c30 integer := 0;
  rp7 integer := 0; rp30 integer := 0;
  ev integer := 0;
begin
  if not exists(select 1 from stayinko_private.help_operators
                 where user_id=auth.uid()) then
    raise exception 'Access denied' using errcode='42501';
  end if;

  if to_regclass('auth.users') is not null then
    execute 'select count(*) filter (where created_at >= now() - interval ''7 days'')::integer,'
            || ' count(*) filter (where created_at >= now() - interval ''30 days'')::integer'
            || ' from auth.users'
      into s7,s30;
  end if;

  if to_regclass('public.community_posts') is not null then
    execute 'select'
      || ' count(*) filter (where post_details->>''kind'' in (''room'',''looking'')'
      || '   and created_at >= now() - interval ''7 days'')::integer,'
      || ' count(*) filter (where post_details->>''kind'' in (''room'',''looking'')'
      || '   and created_at >= now() - interval ''30 days'')::integer,'
      || ' count(*) filter (where post_details->>''kind'' in (''request'',''offer'')'
      || '   and created_at >= now() - interval ''7 days'')::integer,'
      || ' count(*) filter (where post_details->>''kind'' in (''request'',''offer'')'
      || '   and created_at >= now() - interval ''30 days'')::integer,'
      || ' count(*) filter (where coalesce(post_details->>''kind'','''')'
      || '   not in (''room'',''looking'',''request'',''offer'')'
      || '   and created_at >= now() - interval ''7 days'')::integer,'
      || ' count(*) filter (where coalesce(post_details->>''kind'','''')'
      || '   not in (''room'',''looking'',''request'',''offer'')'
      || '   and created_at >= now() - interval ''30 days'')::integer'
      || ' from public.community_posts'
      into r7,r30,h7,h30,c7,c30;
  end if;

  if to_regclass('stayinko_private.content_reports') is not null then
    execute 'select count(*) filter (where created_at >= now() - interval ''7 days'')::integer,'
            || ' count(*) filter (where created_at >= now() - interval ''30 days'')::integer'
            || ' from stayinko_private.content_reports'
      into rp7,rp30;
  end if;

  if to_regclass('public.community_posts') is not null
     and to_regclass('stayinko_private.room_post_review_documents') is not null
     and exists(select 1 from information_schema.columns
                 where table_schema='public' and table_name='community_posts'
                   and column_name='review_status') then
    execute 'select count(*)::integer from public.community_posts p'
            || ' join stayinko_private.room_post_review_documents d on d.post_id=p.id'
            || ' where p.review_status=''pending'''
            || ' and d.path is not null and d.deleted_at is null'
      into ev;
  end if;

  return query select s7,s30,r7,r30,h7,h30,c7,c30,rp7,rp30,ev;
end;
$$;
revoke all on function public.operator_stats() from public,anon;
grant execute on function public.operator_stats() to authenticated;
notify pgrst,'reload schema';
