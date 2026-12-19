-- 버그 헌팅: 후기 알림 종류 제약 누락, 숨김 댓글 공개, 비공개 방 글 댓글,
-- 작성자 본인 숨김 글 조회. 조건부·멱등.
create schema if not exists stayinko_private;
create table if not exists stayinko_private.help_operators (
  user_id uuid primary key);
alter table stayinko_private.help_operators enable row level security;
revoke all on stayinko_private.help_operators from public,anon,authenticated;
create or replace function public.is_help_operator()
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from stayinko_private.help_operators where user_id=auth.uid());
$$;
revoke all on function public.is_help_operator() from public;
grant execute on function public.is_help_operator() to anon,authenticated;
do $$
declare kinds text;
begin
  if to_regclass('public.member_alerts') is not null then
    select string_agg(quote_literal(kind),',' order by kind) into kinds from (
      select distinct kind from public.member_alerts
      union select (regexp_matches(pg_get_constraintdef(oid),'''([^'']+)''','g'))[1]
        from pg_constraint where conrelid='public.member_alerts'::regclass
         and conname='member_alerts_kind_check'
      union select unnest(array['message','report_result','content_auto_hidden',
        'help_review','room_reconfirmation','post_like','post_reply','member_follow'])
    ) all_kinds;
    execute 'alter table public.member_alerts drop constraint if exists member_alerts_kind_check';
    execute format('alter table public.member_alerts add constraint member_alerts_kind_check check(kind in (%s))',kinds);
  end if;
end; $$;
do $$
begin
  -- 숨긴 댓글은 작성자·운영자만 본다 (제한 정책으로 기존 정책과 AND).
  if to_regclass('public.community_replies') is not null
     and exists(select 1 from information_schema.columns where table_schema='public'
       and table_name='community_replies' and column_name='moderation_hidden') then
    execute 'drop policy if exists replies_hidden_guard on public.community_replies';
    execute 'create policy replies_hidden_guard on public.community_replies as restrictive for select using ('
      || 'not moderation_hidden or author_id=auth.uid() or public.is_help_operator())';
  end if;
  -- 비공개(심사 대기·반려·재확인 만료·숨김) 방 글 댓글은 읽고 쓸 수 없다.
  if to_regclass('public.community_replies') is not null
     and to_regclass('public.community_posts') is not null
     and exists(select 1 from information_schema.columns where table_schema='public'
       and table_name='community_posts' and column_name='review_status') then
    execute 'drop policy if exists replies_parent_public_guard on public.community_replies';
    execute 'create policy replies_parent_public_guard on public.community_replies as restrictive for select using ('
      || 'author_id=auth.uid() or public.is_help_operator()'
      || ' or exists(select 1 from public.community_posts p where p.id=post_id and not p.moderation_hidden'
      || '   and (p.author_id=auth.uid() or coalesce(p.post_details->>''kind'','''')<>''room'''
      || '        or (p.review_status=''approved'' and p.room_reconfirmed_at > now() - interval ''14 days''))'
      || '   and public.community_member_visible(p.author_id)))';
    execute 'drop policy if exists replies_parent_insert_guard on public.community_replies';
    execute 'create policy replies_parent_insert_guard on public.community_replies as restrictive for insert with check ('
      || 'exists(select 1 from public.community_posts p where p.id=post_id and not p.moderation_hidden'
      || '   and coalesce(p.post_details->>''status'',''available'')<>''taken'''
      || '   and (p.author_id=auth.uid() or coalesce(p.post_details->>''kind'','''')<>''room'''
      || '        or (p.review_status=''approved'' and p.room_reconfirmed_at > now() - interval ''14 days''))'
      || '   and public.community_member_visible(p.author_id)))';
  end if;
  -- 작성자는 자기 숨김 글을 내 글 화면에서 볼 수 있다.
  if to_regclass('public.community_posts') is not null then
    execute 'drop policy if exists posts_author_own on public.community_posts';
    execute 'create policy posts_author_own on public.community_posts for select using (author_id=auth.uid())';
  end if;
end; $$;
notify pgrst,'reload schema';
