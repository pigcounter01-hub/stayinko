-- 도움 후기 알림: 후기를 받으면 알림을 보내고, 설정에서 끌 수 있게 한다.
-- 042000의 활동 알림 구조(push_activity_alert, 음소거 강제)를 재사용한다.
-- 본인 행위·차단·음소거는 알리지 않고, 후기 1건당 알림 1개만 만든다.
-- 조건부·멱등하게 작성해 전제 테이블이 없는 환경에서도 적용된다.
-- 프런트는 이 마이그레이션 전에도 깨지지 않는다(토글 저장만 실패하면
-- 체크가 되돌아간다).

create schema if not exists stayinko_private;

-- 음소거 허용 종류에 help_review를 더한다. 기존 종류는 지우지 않고 합친다.
do $$
declare kinds text;
begin
  if to_regclass('public.member_alert_mutes') is null then
    return;
  end if;
  select string_agg(quote_literal(kind),',' order by kind) into kinds
    from (
      select distinct kind from public.member_alert_mutes
      union
      select unnest(array['message','post_like','post_reply',
                          'member_follow','help_review',
                          'meetup_approved','meetup_reminder'])
    ) all_kinds;
  execute 'alter table public.member_alert_mutes'
          || ' drop constraint if exists member_alert_mutes_kind_check';
  execute format(
    'alter table public.member_alert_mutes'
    || ' add constraint member_alert_mutes_kind_check check(kind in (%s))',
    kinds);
end;
$$;

create or replace function stayinko_private.notify_help_review()
returns trigger
language plpgsql security definer set search_path=''
as $$
declare
  post_subject text;
begin
  if new.moderation_hidden then
    return new;
  end if;
  if to_regclass('public.community_posts') is not null then
    select subject into post_subject
      from public.community_posts where id=new.post_id;
  end if;
  perform stayinko_private.push_activity_alert(
    new.reviewee_id,new.reviewer_id,'help_review',new.post_id,
    coalesce(nullif(post_subject,''),'Help review'),new.id::text);
  return new;
end;
$$;
revoke all on function stayinko_private.notify_help_review()
  from public, anon, authenticated;

do $$
begin
  if to_regclass('public.help_reviews') is not null
     and to_regprocedure(
       'stayinko_private.push_activity_alert(uuid,uuid,text,uuid,text,text)')
       is not null then
    drop trigger if exists help_review_activity_alert
      on public.help_reviews;
    create trigger help_review_activity_alert
      after insert on public.help_reviews
      for each row
      execute function stayinko_private.notify_help_review();
  end if;
end;
$$;

notify pgrst, 'reload schema';
