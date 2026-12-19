-- 버그 헌팅: 숨긴 매물 메시지·차단 상대 매물 메시지가 배지에 남는 문제.
create schema if not exists stayinko_private;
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
    if to_regclass('public.member_blocks') is not null then
      listing_block_filter := listing_block_filter
        || ' and not exists(select 1 from public.member_blocks b'
        || ' where (b.blocker_id=$1 and b.blocked_id=msg.sender_id)'
        || '    or (b.blocker_id=msg.sender_id and b.blocked_id=$1))';
    end if;
    if exists(select 1 from information_schema.columns
               where table_schema='public' and table_name='listing_messages'
                 and column_name='moderation_hidden') then
      listing_block_filter := listing_block_filter || ' and not msg.moderation_hidden';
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

notify pgrst,'reload schema';
