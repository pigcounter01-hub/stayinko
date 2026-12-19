-- 알림 설정 점검: 좋아요·댓글·팔로우 알림 생성 복구와 음소거 강제.
--
-- 알림 설정 화면에는 post_like/post_reply/member_follow 토글이 있지만,
-- 생성 트리거는 옛 20261212042000에만 있어 운영 DB에서는 알림이 만들어지지
-- 않았다(032000은 음소거 테이블·RPC만 넣었다). 모임을 빼고 활동 알림
-- 생성만 조건부·멱등하게 복구한다. 차단한 상대의 활동은 알리지 않는다.
--
-- 메시지(message) 알림도 끌 수 있게 음소거 허용 종류에 더하고,
-- member_alerts 삽입 트리거로 음소거한 종류는 종류와 무관하게 만들지
-- 않는다. 예약·방 글 재확인·신고 결과는 거래·운영성이라 항상 켜 둔다.
-- 프런트는 이 마이그레이션 전에도 깨지지 않는다(토글 저장만 실패하면
-- 체크가 되돌아간다).

create schema if not exists stayinko_private;

do $$
declare kinds text;
begin
  if to_regclass('public.member_alerts') is null then
    return;
  end if;

  -- activity_key 컬럼·유니크 보장(운영에서 미확인 항목).
  alter table public.member_alerts
    add column if not exists activity_key text;
  delete from public.member_alerts a
   using public.member_alerts b
   where a.activity_key is not null
     and a.recipient_id=b.recipient_id and a.kind=b.kind
     and a.activity_key=b.activity_key and a.id>b.id;
  create unique index if not exists member_alerts_unique_activity
    on public.member_alerts(recipient_id,kind,activity_key);

  -- 음소거 허용 종류에 message를 더한다. 기존 종류는 지우지 않고 합친다.
  if to_regclass('public.member_alert_mutes') is not null then
    select string_agg(quote_literal(kind),',' order by kind) into kinds
      from (
        select distinct kind from public.member_alert_mutes
        union
        select unnest(array['message','post_like','post_reply',
                            'member_follow','meetup_approved',
                            'meetup_reminder'])
      ) all_kinds;
    execute 'alter table public.member_alert_mutes'
            || ' drop constraint if exists member_alert_mutes_kind_check';
    execute format(
      'alter table public.member_alert_mutes'
      || ' add constraint member_alert_mutes_kind_check check(kind in (%s))',
      kinds);
  end if;
end;
$$;

-- 음소거한 종류는 어떤 경로로 들어와도 알림을 만들지 않는다.
create or replace function stayinko_private.skip_muted_alert()
returns trigger
language plpgsql security definer set search_path=''
as $$
begin
  if to_regclass('public.member_alert_mutes') is not null
     and exists(select 1 from public.member_alert_mutes
                 where member_id=new.recipient_id and kind=new.kind) then
    return null;
  end if;
  return new;
end;
$$;
revoke all on function stayinko_private.skip_muted_alert()
  from public, anon, authenticated;

do $$
begin
  if to_regclass('public.member_alerts') is not null then
    drop trigger if exists skip_muted_alert on public.member_alerts;
    create trigger skip_muted_alert
      before insert on public.member_alerts
      for each row execute function stayinko_private.skip_muted_alert();
  end if;
end;
$$;

-- 활동 알림 생성. 본인 행위·차단·음소거는 알리지 않고, 같은 활동은
-- activity_key로 한 번만 만든다.
create or replace function stayinko_private.push_activity_alert(
  p_recipient uuid,p_actor uuid,p_kind text,p_target uuid,
  p_title text,p_key text)
returns void
language plpgsql security definer set search_path=''
as $$
begin
  if p_recipient is null or p_recipient is not distinct from p_actor
     or to_regclass('public.member_alerts') is null then
    return;
  end if;
  if to_regclass('public.member_blocks') is not null
     and exists(select 1 from public.member_blocks
                 where (blocker_id=p_recipient and blocked_id=p_actor)
                    or (blocker_id=p_actor and blocked_id=p_recipient)) then
    return;
  end if;
  insert into public.member_alerts(recipient_id,kind,target_id,title,activity_key)
  values (p_recipient,p_kind,p_target,p_title,p_key)
  on conflict (recipient_id,kind,activity_key) do nothing;
end;
$$;
revoke all on function stayinko_private.push_activity_alert(
  uuid,uuid,text,uuid,text,text) from public, anon, authenticated;

create or replace function stayinko_private.notify_community_activity()
returns trigger
language plpgsql security definer set search_path=''
as $$
declare
  post record;
  parent_author uuid;
begin
  if to_regclass('public.community_posts') is null then
    return new;
  end if;
  select id,author_id,subject,moderation_hidden into post
    from public.community_posts where id=new.post_id;
  if not found or post.moderation_hidden then
    return new;
  end if;
  if tg_table_name='community_likes' then
    perform stayinko_private.push_activity_alert(
      post.author_id,new.user_id,'post_like',post.id,
      coalesce(nullif(post.subject,''),'Community post'),
      post.id::text||':'||new.user_id::text);
  else
    perform stayinko_private.push_activity_alert(
      post.author_id,new.author_id,'post_reply',post.id,
      coalesce(nullif(post.subject,''),'Community post'),new.id::text);
    if new.parent_id is not null then
      select author_id into parent_author
        from public.community_replies where id=new.parent_id;
      perform stayinko_private.push_activity_alert(
        parent_author,new.author_id,'post_reply',post.id,
        coalesce(nullif(post.subject,''),'Community post'),new.id::text);
    end if;
  end if;
  return new;
end;
$$;
revoke all on function stayinko_private.notify_community_activity()
  from public, anon, authenticated;

create or replace function stayinko_private.notify_member_follow()
returns trigger
language plpgsql security definer set search_path=''
as $$
begin
  perform stayinko_private.push_activity_alert(
    new.followed_id,new.follower_id,'member_follow',new.followed_id,
    'Someone followed your profile',new.follower_id::text);
  return new;
end;
$$;
revoke all on function stayinko_private.notify_member_follow()
  from public, anon, authenticated;

do $$
begin
  if to_regclass('stayinko_private.community_likes') is not null then
    drop trigger if exists community_like_activity_alert
      on stayinko_private.community_likes;
    create trigger community_like_activity_alert
      after insert on stayinko_private.community_likes
      for each row
      execute function stayinko_private.notify_community_activity();
  end if;
  if to_regclass('public.community_replies') is not null then
    drop trigger if exists community_reply_activity_alert
      on public.community_replies;
    create trigger community_reply_activity_alert
      after insert on public.community_replies
      for each row
      execute function stayinko_private.notify_community_activity();
  end if;
  if to_regclass('public.member_follows') is not null then
    drop trigger if exists member_follow_activity_alert
      on public.member_follows;
    create trigger member_follow_activity_alert
      after insert on public.member_follows
      for each row
      execute function stayinko_private.notify_member_follow();
  end if;
end;
$$;

notify pgrst, 'reload schema';
