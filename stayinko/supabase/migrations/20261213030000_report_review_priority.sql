-- 기획 v2: 신고 처리 보완.
-- - 허위 방 글(fake_room)·선입금 요구(prepayment) 사유를 구분하고 우선 처리로 표시한다.
-- - 댓글(reply)과 메시지(message) 신고를 추가한다.
-- - 운영자가 숨긴 콘텐츠를 복구(restored)할 수 있고, 처리 메모를 남긴다.
-- - 처리 결과를 신고자에게 알림으로 보낸다(알림 테이블이 있는 환경).
--
-- 운영 DB는 저장소 마이그레이션을 전부 적용한 상태가 아닐 수 있어,
-- 전제 객체가 있는 환경과 없는 환경 모두에서 적용되는 조건부·멱등 SQL로 둔다.

create schema if not exists stayinko_private;

create table if not exists stayinko_private.help_operators (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table stayinko_private.help_operators enable row level security;
revoke all on stayinko_private.help_operators from public,anon,authenticated;

create table if not exists stayinko_private.content_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  target_id uuid not null,
  reason text not null,
  original jsonb not null,
  created_at timestamptz not null default now(),
  decision text not null default 'pending',
  reviewer_id uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  unique(reporter_id,kind,target_id)
);
alter table stayinko_private.content_reports
  add column if not exists decision_note text;
create index if not exists content_reports_created_idx
  on stayinko_private.content_reports(created_at desc,id desc);
create index if not exists content_reports_target_idx
  on stayinko_private.content_reports(kind,target_id);
alter table stayinko_private.content_reports enable row level security;
revoke all on stayinko_private.content_reports from public,anon,authenticated;

-- 종류·사유·처리 상태 제약을 새 값까지 넓힌다. 기존 제약 이름이 달라도
-- 해당 컬럼을 검사하는 체크 제약은 교체한다.
do $$
declare
  con record;
begin
  for con in
    select conname,pg_get_constraintdef(oid) as def
      from pg_constraint
     where conrelid='stayinko_private.content_reports'::regclass
       and contype='c'
  loop
    if con.def ~ '\mkind\M' or con.def ~ '\mreason\M' or con.def ~ '\mdecision\M' then
      execute format('alter table stayinko_private.content_reports drop constraint %I',con.conname);
    end if;
  end loop;
  alter table stayinko_private.content_reports
    add constraint content_reports_kind_check
      check(kind in ('post','listing','member','reply','message')),
    add constraint content_reports_reason_check
      check(reason in ('spam','misleading','fake_room','prepayment',
                       'harassment','privacy','other')),
    add constraint content_reports_decision_check
      check(decision in ('pending','dismissed','hidden','restored'));
end;
$$;

-- 신고 대상 테이블의 숨김 컬럼이 없는 환경에서도 동작하게 한다.
do $$
declare
  tbl text;
begin
  foreach tbl in array array['community_posts','housing_listings','member_profiles']
  loop
    if to_regclass('public.'||tbl) is not null then
      execute format(
        'alter table public.%I add column if not exists moderation_hidden boolean not null default false',tbl);
    end if;
  end loop;
  if to_regclass('public.community_posts') is not null then
    alter table public.community_posts
      add column if not exists post_details jsonb not null default '{}'::jsonb;
  end if;
end;
$$;

-- 댓글·메시지도 숨길 수 있게 하고, 기존 읽기 정책의 의미는 유지한 채
-- 숨김 조건만 덧붙인다.
do $$
declare
  tbl text;
  pol record;
begin
  foreach tbl in array array['community_replies','member_direct_messages','listing_messages']
  loop
    if to_regclass('public.'||tbl) is not null then
      execute format(
        'alter table public.%I add column if not exists moderation_hidden boolean not null default false',tbl);
      for pol in
        select polname,pg_get_expr(polqual,polrelid) as qual
          from pg_policy
         where polrelid=('public.'||tbl)::regclass and polcmd='r'
      loop
        if pol.qual is not null and pol.qual not like '%moderation_hidden%' then
          execute format('alter policy %I on public.%I using ((%s) and not moderation_hidden)',
                         pol.polname,tbl,pol.qual);
        end if;
      end loop;
    end if;
  end loop;
end;
$$;

-- 신고자에게 처리 결과 알림을 보낼 수 있게 한다(알림 테이블이 있는 환경).
do $$
declare
  kinds text;
begin
  if to_regclass('public.member_alerts') is not null then
    select string_agg(quote_literal(kind),',' order by kind) into kinds
      from (
        select distinct kind from public.member_alerts
        union
        select (regexp_matches(pg_get_constraintdef(oid),'''([^'']+)''','g'))[1]
          from pg_constraint
         where conrelid='public.member_alerts'::regclass
           and conname='member_alerts_kind_check'
        union
        select unnest(array['message','reservation_requested','reservation_accepted',
          'reservation_declined','reservation_cancelled','post_like','post_reply',
          'member_follow','meetup_approved','meetup_reminder','room_reconfirmation',
          'report_result'])
      ) all_kinds;
    execute 'alter table public.member_alerts'
            || ' drop constraint if exists member_alerts_kind_check';
    execute format(
      'alter table public.member_alerts add constraint member_alerts_kind_check'
      || ' check(kind in (%s))',kinds);
  end if;
  -- 운영자 활동 기록이 복구 결과를 받아들이게 한다.
  if to_regclass('stayinko_private.operator_activity_log') is not null then
    select string_agg(quote_literal(outcome),',' order by outcome) into kinds
      from (
        select distinct outcome from stayinko_private.operator_activity_log
        union
        select (regexp_matches(pg_get_constraintdef(oid),'''([^'']+)''','g'))[1]
          from pg_constraint
         where conrelid='stayinko_private.operator_activity_log'::regclass
           and conname='operator_activity_log_outcome_check'
        union
        select unnest(array['dismissed','hidden','restored','approved','accepted','completed'])
      ) all_outcomes;
    execute 'alter table stayinko_private.operator_activity_log'
            || ' drop constraint if exists operator_activity_log_outcome_check';
    execute format(
      'alter table stayinko_private.operator_activity_log'
      || ' add constraint operator_activity_log_outcome_check'
      || ' check(outcome in (%s))',kinds);
  end if;
end;
$$;

-- 신고 접수: 글·매물·회원·댓글·메시지. 자기 콘텐츠는 신고할 수 없고,
-- 메시지는 대화 참여자만, 댓글은 공개된 글의 댓글만 신고할 수 있다.
-- 같은 대상 중복 신고는 기존처럼 한 건만 남는다.
create or replace function public.submit_content_report(p_kind text,p_target uuid,p_reason text)
returns boolean language plpgsql security definer set search_path='' as $body$
declare actor uuid:=auth.uid(); snapshot jsonb;
begin
 if actor is null then raise exception 'Sign-in required' using errcode='42501'; end if;
 if p_reason is null or p_reason not in ('spam','misleading','fake_room','prepayment','harassment','privacy','other')
 then raise exception 'Invalid reason' using errcode='22023'; end if;
 if p_kind='post' and to_regclass('public.community_posts') is not null then
   execute 'select jsonb_build_object(''title'',p.subject,''body'',p.body,''category'',p.category,'
           || '''media'',p.media,''author_id'',p.author_id,''post_details'',p.post_details)'
           || ' from public.community_posts p where p.id=$1 and not p.moderation_hidden'
           || ' and p.author_id<>$2'
     into snapshot using p_target,actor;
 elsif p_kind='listing' and to_regclass('public.housing_listings') is not null then
   execute 'select jsonb_build_object(''title'',h.name,''body'',h.description,''city'',h.city,'
           || '''price'',h.price,''deposit'',h.deposit,''photos'',h.photo_paths,''author_id'',h.owner_id)'
           || ' from public.housing_listings h where h.id=$1 and h.published and not h.moderation_hidden'
           || ' and h.owner_id<>$2'
     into snapshot using p_target,actor;
 elsif p_kind='member' and to_regclass('public.member_profiles') is not null then
   execute 'select jsonb_build_object(''title'',p.nickname,''body'',p.bio,''city'',p.city,'
           || '''country'',p.country,''photo_path'',p.photo_path)'
           || ' from public.member_profiles p where p.member_id=$1 and p.member_id<>$2'
           || ' and not p.moderation_hidden and p.visibility in (''members'',''public'')'
     into snapshot using p_target,actor;
 elsif p_kind='reply' and to_regclass('public.community_replies') is not null then
   execute 'select jsonb_build_object(''title'',p.subject,''body'',r.body,''post_id'',r.post_id,'
           || '''author_id'',r.author_id)'
           || ' from public.community_replies r join public.community_posts p on p.id=r.post_id'
           || ' where r.id=$1 and r.author_id<>$2 and not r.moderation_hidden'
           || ' and not p.moderation_hidden'
     into snapshot using p_target,actor;
 elsif p_kind='message' then
   if to_regclass('public.member_direct_messages') is not null then
     execute 'select jsonb_build_object(''title'',t.nickname_a,''body'',m.body,'
             || '''source'',''direct'',''thread_id'',m.thread_id,''author_id'',m.sender_id)'
             || ' from public.member_direct_messages m'
             || ' join public.member_direct_threads t on t.id=m.thread_id'
             || ' where m.id=$1 and m.sender_id<>$2 and $2 in (t.member_a,t.member_b)'
             || ' and not m.moderation_hidden'
       into snapshot using p_target,actor;
   end if;
   if snapshot is null and to_regclass('public.listing_messages') is not null then
     execute 'select jsonb_build_object(''title'',c.listing_title,''body'',m.body,'
             || '''source'',''listing'',''thread_id'',m.conversation_id,''author_id'',m.sender_id)'
             || ' from public.listing_messages m'
             || ' join public.listing_conversations c on c.id=m.conversation_id'
             || ' where m.id=$1 and m.sender_id<>$2 and $2 in (c.guest_id,c.host_id)'
             || ' and not m.moderation_hidden'
       into snapshot using p_target,actor;
   end if;
 end if;
 if snapshot is null then raise exception 'Content unavailable' using errcode='22023'; end if;
 insert into stayinko_private.content_reports(reporter_id,kind,target_id,reason,original)
 values(actor,p_kind,p_target,p_reason,snapshot) on conflict(reporter_id,kind,target_id) do nothing;
 return found;
end
$body$;
revoke all on function public.submit_content_report(text,uuid,text) from public,anon,authenticated;
grant execute on function public.submit_content_report(text,uuid,text) to authenticated;

-- 운영자 신고 목록: 대기 중 신고를 먼저, 그중 허위 방 글·선입금 요구를
-- 먼저, 오래된 순으로 보여준다. 운영자가 아니면 볼 수 없다.
drop function if exists public.operator_content_reports(timestamptz,uuid);
drop function if exists public.operator_content_reports(timestamptz,uuid,integer);
create function public.operator_content_reports(
  p_before_time timestamptz default null,p_before_id uuid default null,
  p_offset integer default 0)
returns table(id uuid,kind text,target_id uuid,reason text,original jsonb,
              created_at timestamptz,decision text,reviewed_at timestamptz,
              decision_note text,priority boolean,report_count integer)
language plpgsql stable security definer set search_path='' as $body$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid())
 then raise exception 'Access denied' using errcode='42501'; end if;
 return query
   select r.id,r.kind,r.target_id,r.reason,r.original,r.created_at,r.decision,
          r.reviewed_at,r.decision_note,
          r.reason in ('fake_room','prepayment')
            or (r.reason='misleading' and r.original->'post_details'->>'kind'='room'),
          (select count(*)::integer from stayinko_private.content_reports same
            where same.kind=r.kind and same.target_id=r.target_id)
     from stayinko_private.content_reports r
    order by (r.decision='pending') desc,
             (r.reason in ('fake_room','prepayment')
              or (r.reason='misleading' and r.original->'post_details'->>'kind'='room')) desc,
             case when r.decision='pending' then r.created_at end asc,
             r.reviewed_at desc nulls last,r.created_at desc,r.id desc
    limit 50 offset greatest(coalesce(p_offset,0),0);
end
$body$;
revoke all on function public.operator_content_reports(timestamptz,uuid,integer) from public,anon,authenticated;
grant execute on function public.operator_content_reports(timestamptz,uuid,integer) to authenticated;

drop function if exists public.operator_report_by_id(uuid);
create function public.operator_report_by_id(p_id uuid)
returns table(id uuid,kind text,target_id uuid,reason text,original jsonb,
              created_at timestamptz,decision text,reviewed_at timestamptz,
              decision_note text,priority boolean,report_count integer)
language plpgsql stable security definer set search_path='' as $body$
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=auth.uid())
 then raise exception 'Operator access required' using errcode='42501'; end if;
 return query
   select r.id,r.kind,r.target_id,r.reason,r.original,r.created_at,r.decision,
          r.reviewed_at,r.decision_note,
          r.reason in ('fake_room','prepayment')
            or (r.reason='misleading' and r.original->'post_details'->>'kind'='room'),
          (select count(*)::integer from stayinko_private.content_reports same
            where same.kind=r.kind and same.target_id=r.target_id)
     from stayinko_private.content_reports r where r.id=p_id;
end
$body$;
revoke all on function public.operator_report_by_id(uuid) from public,anon,authenticated;
grant execute on function public.operator_report_by_id(uuid) to authenticated;

-- 처리: 대기 → 반려/숨김, 숨김 → 복구. 같은 대상에 숨김 결정이 남아
-- 있으면 복구해도 공개로 돌아가지 않는다. 결과는 신고자에게 알린다.
drop function if exists public.decide_content_report(uuid,text);
drop function if exists public.decide_content_report(uuid,text,text);
create function public.decide_content_report(p_report uuid,p_decision text,p_note text default null)
returns boolean language plpgsql security definer set search_path='' as $body$
declare actor uuid:=auth.uid(); report stayinko_private.content_reports%rowtype;
begin
 if not exists(select 1 from stayinko_private.help_operators where user_id=actor)
 then raise exception 'Access denied' using errcode='42501'; end if;
 if p_decision is null or p_decision not in ('dismissed','hidden','restored')
 then raise exception 'Invalid decision' using errcode='22023'; end if;
 update stayinko_private.content_reports
    set decision=p_decision,reviewer_id=actor,reviewed_at=now(),
        decision_note=nullif(btrim(coalesce(p_note,'')),'')
  where id=p_report
    and ((p_decision in ('dismissed','hidden') and decision='pending')
         or (p_decision='restored' and decision='hidden'))
  returning * into report;
 if not found then return false; end if;

 if p_decision='hidden' then
  if report.kind='post' and to_regclass('public.community_posts') is not null then
    execute 'update public.community_posts set moderation_hidden=true where id=$1'
      using report.target_id;
  elsif report.kind='listing' and to_regclass('public.housing_listings') is not null then
    execute 'update public.housing_listings set moderation_hidden=true,published=false where id=$1'
      using report.target_id;
  elsif report.kind='member' and to_regclass('public.member_profiles') is not null then
    execute 'update public.member_profiles set moderation_hidden=true,visibility=''private'''
            || ' where member_id=$1' using report.target_id;
  elsif report.kind='reply' and to_regclass('public.community_replies') is not null then
    execute 'update public.community_replies set moderation_hidden=true where id=$1'
      using report.target_id;
  elsif report.kind='message' then
    if to_regclass('public.member_direct_messages') is not null then
      execute 'update public.member_direct_messages set moderation_hidden=true where id=$1'
        using report.target_id;
    end if;
    if to_regclass('public.listing_messages') is not null then
      execute 'update public.listing_messages set moderation_hidden=true where id=$1'
        using report.target_id;
    end if;
  end if;
 elsif p_decision='restored'
       and not exists(select 1 from stayinko_private.content_reports other
                       where other.kind=report.kind and other.target_id=report.target_id
                         and other.decision='hidden') then
  -- 매물은 게시 상태, 프로필은 공개 범위를 운영자가 임의로 되돌리지 않는다.
  if report.kind='post' and to_regclass('public.community_posts') is not null then
    execute 'update public.community_posts set moderation_hidden=false where id=$1'
      using report.target_id;
  elsif report.kind='listing' and to_regclass('public.housing_listings') is not null then
    execute 'update public.housing_listings set moderation_hidden=false where id=$1'
      using report.target_id;
  elsif report.kind='member' and to_regclass('public.member_profiles') is not null then
    execute 'update public.member_profiles set moderation_hidden=false where member_id=$1'
      using report.target_id;
  elsif report.kind='reply' and to_regclass('public.community_replies') is not null then
    execute 'update public.community_replies set moderation_hidden=false where id=$1'
      using report.target_id;
  elsif report.kind='message' then
    if to_regclass('public.member_direct_messages') is not null then
      execute 'update public.member_direct_messages set moderation_hidden=false where id=$1'
        using report.target_id;
    end if;
    if to_regclass('public.listing_messages') is not null then
      execute 'update public.listing_messages set moderation_hidden=false where id=$1'
        using report.target_id;
    end if;
  end if;
 end if;

 if to_regclass('public.member_alerts') is not null then
   if exists(select 1 from information_schema.columns
              where table_schema='public' and table_name='member_alerts'
                and column_name='activity_key') then
     execute 'insert into public.member_alerts(recipient_id,kind,target_id,title,activity_key)'
             || ' values($1,''report_result'',$2,$3,$4) on conflict do nothing'
       using report.reporter_id,report.id,
             coalesce(nullif(report.original->>'title',''),'Reported content'),
             'report:'||report.id::text||':'||p_decision||':'
               ||extract(epoch from report.reviewed_at)::bigint::text;
   else
     execute 'insert into public.member_alerts(recipient_id,kind,target_id,title)'
             || ' values($1,''report_result'',$2,$3)'
       using report.reporter_id,report.id,
             coalesce(nullif(report.original->>'title',''),'Reported content');
   end if;
 end if;
 return true;
end
$body$;
revoke all on function public.decide_content_report(uuid,text,text) from public,anon,authenticated;
grant execute on function public.decide_content_report(uuid,text,text) to authenticated;
notify pgrst,'reload schema';
