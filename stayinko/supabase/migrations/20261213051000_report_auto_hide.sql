-- 신고 누적 자동 조치: 같은 글(post)·댓글(reply)에 서로 다른 신고자의
-- 검토 대기 신고가 쌓이면 운영자 검토 전까지 임시로 숨긴다.
-- 기준(악성 신고로 쉽게 숨겨지지 않게): 서로 다른 신고자 5명 이상, 또는
-- 서로 다른 신고자 3명 이상이면서 허위 방 글·선입금 요구 같은 우선 사유가
-- 서로 다른 신고자 2명 이상일 때. 같은 신고자의 중복 신고는 기존 unique
-- 제약으로 한 건만 남으므로 인원수를 부풀릴 수 없다.
-- 운영자가 복구하면 cleared_at이 기준점이 되어, 복구 전 신고만으로는
-- 다시 자동 숨김되지 않는다(복구 뒤 새 신고가 기준을 다시 채워야 한다).
-- 조건부·멱등: 전제 테이블이 없는 환경에서도 적용이 깨지지 않는다.

create schema if not exists stayinko_private;

create table if not exists stayinko_private.auto_moderation_holds (
  kind text not null check(kind in ('post','reply')),
  target_id uuid not null,
  held_at timestamptz,
  cleared_at timestamptz,
  primary key(kind,target_id)
);
alter table stayinko_private.auto_moderation_holds enable row level security;
revoke all on stayinko_private.auto_moderation_holds from public,anon,authenticated;

-- 작성자에게 보낼 자동 숨김 알림 종류를 허용한다(알림 테이블이 있는 환경).
do $$
declare kinds text;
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
        select unnest(array['message','report_result','content_auto_hidden'])
      ) all_kinds;
    execute 'alter table public.member_alerts'
            || ' drop constraint if exists member_alerts_kind_check';
    execute format(
      'alter table public.member_alerts add constraint member_alerts_kind_check'
      || ' check(kind in (%s))',kinds);
  end if;
end;
$$;

create or replace function stayinko_private.auto_hide_reported_content()
returns trigger language plpgsql security definer set search_path='' as $body$
declare
  hold stayinko_private.auto_moderation_holds%rowtype;
  reporters integer; priority_reporters integer; author uuid; alert_target uuid;
begin
  if new.kind not in ('post','reply') or new.decision <> 'pending' then
    return new;
  end if;
  select * into hold from stayinko_private.auto_moderation_holds
   where kind=new.kind and target_id=new.target_id;
  if found and hold.held_at is not null then return new; end if;
  select count(distinct reporter_id),
         count(distinct reporter_id) filter (
           where reason in ('fake_room','prepayment'))
    into reporters,priority_reporters
    from stayinko_private.content_reports
   where kind=new.kind and target_id=new.target_id and decision='pending'
     and (hold.cleared_at is null or created_at > hold.cleared_at);
  if not (reporters >= 5 or (reporters >= 3 and priority_reporters >= 2)) then
    return new;
  end if;
  insert into stayinko_private.auto_moderation_holds(kind,target_id,held_at,cleared_at)
  values(new.kind,new.target_id,now(),hold.cleared_at)
  on conflict(kind,target_id) do update set held_at=now();
  if new.kind='post' and to_regclass('public.community_posts') is not null then
    execute 'update public.community_posts set moderation_hidden=true where id=$1'
      using new.target_id;
  elsif new.kind='reply' and to_regclass('public.community_replies') is not null then
    execute 'update public.community_replies set moderation_hidden=true where id=$1'
      using new.target_id;
  end if;
  -- 작성자에게 알린다. 댓글은 글 주소로 열 수 있게 글 id를 대상으로 둔다.
  author := nullif(new.original->>'author_id','')::uuid;
  alert_target := coalesce(nullif(new.original->>'post_id','')::uuid,new.target_id);
  if author is not null and to_regclass('public.member_alerts') is not null then
    if exists(select 1 from information_schema.columns
               where table_schema='public' and table_name='member_alerts'
                 and column_name='activity_key') then
      execute 'insert into public.member_alerts(recipient_id,kind,target_id,title,activity_key)'
              || ' values($1,''content_auto_hidden'',$2,$3,$4) on conflict do nothing'
        using author,alert_target,
              coalesce(nullif(new.original->>'title',''),'Reported content'),
              'auto-hide:'||new.kind||':'||new.target_id::text||':'
                ||extract(epoch from now())::bigint::text;
    else
      execute 'insert into public.member_alerts(recipient_id,kind,target_id,title)'
              || ' values($1,''content_auto_hidden'',$2,$3)'
        using author,alert_target,
              coalesce(nullif(new.original->>'title',''),'Reported content');
    end if;
  end if;
  return new;
end
$body$;
revoke all on function stayinko_private.auto_hide_reported_content()
  from public,anon,authenticated;

do $$
begin
  if to_regclass('stayinko_private.content_reports') is not null then
    drop trigger if exists content_reports_auto_hide
      on stayinko_private.content_reports;
    create trigger content_reports_auto_hide
      after insert on stayinko_private.content_reports
      for each row execute function stayinko_private.auto_hide_reported_content();
  end if;
end;
$$;
notify pgrst,'reload schema';
