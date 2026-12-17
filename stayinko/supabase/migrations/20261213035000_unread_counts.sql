-- 기획 v2: 안 읽은 알림·메시지 수와 대화 읽음 처리.
-- 헤더 배지가 본인 것만 세도록 security definer RPC 하나로 돌려준다.
-- 알림은 member_alerts.read_at 기준이며 음소거한 종류는 세지 않는다.
-- 메시지는 회원 직접 메시지와 매물 메시지를 합치고, 차단한 상대의
-- 메시지와 운영자가 숨긴 메시지는 세지 않는다. 대화별 읽음 시각은
-- 스레드 행에 참여자별로 둔다.
--
-- 운영 DB는 저장소 마이그레이션을 전부 적용한 상태가 아닐 수 있어,
-- 전제 테이블·컬럼이 없는 환경에서도 적용되는 조건부·멱등 SQL로 둔다.
-- 없는 영역은 0건으로 센다. 읽음 시각 컬럼을 새로 만들 때는 기존
-- 대화를 마이그레이션 시점까지 읽은 것으로 두어, 과거 메시지가 한꺼번에
-- 안 읽음으로 뜨지 않게 한다. 다시 적용해도 읽음 시각은 초기화하지 않는다.

create schema if not exists stayinko_private;

do $$
begin
  if to_regclass('public.member_direct_threads') is not null then
    if not exists(select 1 from information_schema.columns
                   where table_schema='public'
                     and table_name='member_direct_threads'
                     and column_name='last_read_a') then
      alter table public.member_direct_threads
        add column last_read_a timestamptz,
        add column last_read_b timestamptz;
      update public.member_direct_threads
         set last_read_a=now(), last_read_b=now();
    end if;
  end if;

  if to_regclass('public.listing_conversations') is not null then
    if not exists(select 1 from information_schema.columns
                   where table_schema='public'
                     and table_name='listing_conversations'
                     and column_name='guest_last_read_at') then
      alter table public.listing_conversations
        add column guest_last_read_at timestamptz,
        add column host_last_read_at timestamptz;
      update public.listing_conversations
         set guest_last_read_at=now(), host_last_read_at=now();
    end if;
  end if;

  if to_regclass('public.member_alerts') is not null then
    execute 'create index if not exists member_alerts_unread_recipient'
            || ' on public.member_alerts(recipient_id)'
            || ' where read_at is null';
  end if;
end;
$$;

drop function if exists public.my_unread_counts();
create function public.my_unread_counts()
returns table(alerts integer,messages integer)
language plpgsql stable security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  alert_count integer := 0;
  direct_count integer := 0;
  listing_count integer := 0;
  muted_filter text := '';
  block_filter text := '';
  hidden_filter text := '';
  listing_block_filter text := '';
begin
  if actor is null then
    return query select 0,0;
    return;
  end if;

  -- 안 읽은 알림: 본인 것만, 음소거한 종류 제외.
  if to_regclass('public.member_alerts') is not null then
    if to_regclass('public.member_alert_mutes') is not null then
      muted_filter := ' and not exists(select 1 from public.member_alert_mutes m'
                      || ' where m.member_id=$1 and m.kind=a.kind)';
    end if;
    execute 'select count(*)::integer from public.member_alerts a'
            || ' where a.recipient_id=$1 and a.read_at is null'
            || muted_filter
      into alert_count using actor;
  end if;

  -- 안 읽은 회원 직접 메시지: 상대가 보낸 것만, 차단·숨김 제외.
  if to_regclass('public.member_direct_threads') is not null
     and to_regclass('public.member_direct_messages') is not null
     and exists(select 1 from information_schema.columns
                 where table_schema='public'
                   and table_name='member_direct_threads'
                   and column_name='last_read_a') then
    if to_regclass('public.member_blocks') is not null then
      block_filter := ' and not exists(select 1 from public.member_blocks b'
                      || ' where (b.blocker_id=$1 and b.blocked_id=msg.sender_id)'
                      || '    or (b.blocker_id=msg.sender_id and b.blocked_id=$1))';
    end if;
    if exists(select 1 from information_schema.columns
               where table_schema='public'
                 and table_name='member_direct_messages'
                 and column_name='moderation_hidden') then
      hidden_filter := ' and not msg.moderation_hidden';
    end if;
    execute 'select count(*)::integer'
            || ' from public.member_direct_messages msg'
            || ' join public.member_direct_threads t on t.id=msg.thread_id'
            || ' where $1 in (t.member_a,t.member_b)'
            || ' and msg.sender_id<>$1'
            || ' and msg.created_at>coalesce('
            || '   case when t.member_a=$1 then t.last_read_a'
            || '        else t.last_read_b end,'
            || '   ''-infinity''::timestamptz)'
            || block_filter || hidden_filter
      into direct_count using actor;
  end if;

  -- 안 읽은 매물 메시지: 상대가 보낸 것만, 차단 제외.
  if to_regclass('public.listing_conversations') is not null
     and to_regclass('public.listing_messages') is not null
     and exists(select 1 from information_schema.columns
                 where table_schema='public'
                   and table_name='listing_conversations'
                   and column_name='guest_last_read_at') then
    if to_regclass('stayinko_private.listing_message_blocks') is not null then
      listing_block_filter :=
        ' and not exists(select 1 from stayinko_private.listing_message_blocks b'
        || ' where (b.blocker_id=$1 and b.blocked_id=msg.sender_id)'
        || '    or (b.blocker_id=msg.sender_id and b.blocked_id=$1))';
    end if;
    execute 'select count(*)::integer'
            || ' from public.listing_messages msg'
            || ' join public.listing_conversations c'
            || '   on c.id=msg.conversation_id'
            || ' where $1 in (c.guest_id,c.host_id)'
            || ' and msg.sender_id<>$1'
            || ' and msg.created_at>coalesce('
            || '   case when c.guest_id=$1 then c.guest_last_read_at'
            || '        else c.host_last_read_at end,'
            || '   ''-infinity''::timestamptz)'
            || listing_block_filter
      into listing_count using actor;
  end if;

  return query select alert_count, direct_count+listing_count;
end;
$$;
revoke all on function public.my_unread_counts() from public,anon;
grant execute on function public.my_unread_counts() to authenticated;

-- 대화를 열면 본인 읽음 시각만 지금으로 옮긴다. 참여자가 아니면
-- 아무 일도 하지 않아 대화 존재 여부를 알려주지 않는다.
drop function if exists public.mark_conversation_read(text,uuid);
create function public.mark_conversation_read(p_kind text,p_thread uuid)
returns void language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null or p_thread is null then
    return;
  end if;
  if p_kind='member'
     and to_regclass('public.member_direct_threads') is not null
     and exists(select 1 from information_schema.columns
                 where table_schema='public'
                   and table_name='member_direct_threads'
                   and column_name='last_read_a') then
    execute 'update public.member_direct_threads'
            || ' set last_read_a=case when member_a=$1 then now()'
            || '                       else last_read_a end,'
            || '     last_read_b=case when member_b=$1 then now()'
            || '                       else last_read_b end'
            || ' where id=$2 and $1 in (member_a,member_b)'
      using actor,p_thread;
  elsif p_kind='listing'
     and to_regclass('public.listing_conversations') is not null
     and exists(select 1 from information_schema.columns
                 where table_schema='public'
                   and table_name='listing_conversations'
                   and column_name='guest_last_read_at') then
    execute 'update public.listing_conversations'
            || ' set guest_last_read_at=case when guest_id=$1 then now()'
            || '                               else guest_last_read_at end,'
            || '     host_last_read_at=case when host_id=$1 then now()'
            || '                              else host_last_read_at end'
            || ' where id=$2 and $1 in (guest_id,host_id)'
      using actor,p_thread;
  end if;
end;
$$;
revoke all on function public.mark_conversation_read(text,uuid)
  from public,anon;
grant execute on function public.mark_conversation_read(text,uuid)
  to authenticated;
notify pgrst,'reload schema';
