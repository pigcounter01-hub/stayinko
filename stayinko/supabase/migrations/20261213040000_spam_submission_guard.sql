-- 스팸·도배 방지: 글·댓글·메시지를 짧은 시간에 너무 많이 올리면 서버에서 막는다.
--
-- 정상 사용자가 걸리지 않게 넉넉한 기준을 쓴다(회원 1명 기준, 롤링 윈도우).
--   글(community_posts)          10분 10개, 24시간 30개, 같은 글 1시간에 3개까지
--   댓글(community_replies)      10분 30개, 24시간 100개, 같은 글에 같은 댓글 10분에 4개까지
--   메시지(회원·숙소 합산)       10분 60개, 24시간 300개
--   신고(content_reports)        1시간 15개, 24시간 50개 (옛 기준 유지)
-- 운영자(stayinko_private.help_operators)는 예외다. 작성자를 알 수 없는
-- 시스템 삽입(actor null)도 막지 않는다.
--
-- 옛 20261212047000 community_submission_limits는 운영에 적용된 기록이 없고
-- 글·댓글·신고만 5분 기준으로 막으며 운영자 예외와 메시지가 없었다.
-- 그 트리거가 있는 환경에서는 이 파일의 트리거로 교체한다(옛 테이블·함수는
-- 남겨 두되 더 이상 쓰지 않는다). 삭제 후 다시 올려도 기록이 남아 우회되지
-- 않게, 허용된 제출은 본문이 아닌 해시만 submission_guard_events에 남기고
-- 25시간이 지난 기록은 제출 때마다 지운다.
--
-- 운영 DB에 전제 테이블·컬럼이 없을 수 있어 조건부·멱등하게 작성한다.
-- 대상 테이블이나 작성자 컬럼이 없으면 그 트리거만 만들지 않는다.
-- 프런트는 이 마이그레이션 전에도 깨지지 않는다(PT429 안내 폴백 있음).

create schema if not exists stayinko_private;

create table if not exists stayinko_private.help_operators (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table stayinko_private.help_operators enable row level security;
revoke all on stayinko_private.help_operators from public, anon, authenticated;

create table if not exists stayinko_private.submission_guard_events (
  id bigint generated always as identity primary key,
  member_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  content_hash text,
  accepted_at timestamptz not null default clock_timestamp()
);
alter table stayinko_private.submission_guard_events
  add column if not exists content_hash text,
  add column if not exists accepted_at timestamptz not null default clock_timestamp();
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'submission_guard_events_action_check'
       and conrelid = 'stayinko_private.submission_guard_events'::regclass
  ) then
    alter table stayinko_private.submission_guard_events
      add constraint submission_guard_events_action_check
      check (action in ('post', 'reply', 'message', 'report'));
  end if;
end;
$$;
create index if not exists submission_guard_events_member_action_time
  on stayinko_private.submission_guard_events(member_id, action, accepted_at desc);
create index if not exists submission_guard_events_member_hash_time
  on stayinko_private.submission_guard_events(member_id, action, content_hash, accepted_at desc);
alter table stayinko_private.submission_guard_events enable row level security;
revoke all on stayinko_private.submission_guard_events
  from public, anon, authenticated;

create or replace function stayinko_private.guard_submission_rate()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  row_data jsonb := to_jsonb(new);
  actor uuid;
  action_key text;
  short_limit integer;
  short_window interval;
  daily_limit integer;
  duplicate_limit integer;
  duplicate_window interval;
  new_content_hash text;
  accepted_time timestamptz := clock_timestamp();
  short_count integer;
  daily_count integer;
  duplicate_count integer;
begin
  case tg_table_name
    when 'community_posts' then
      actor := nullif(row_data ->> 'author_id', '')::uuid;
      action_key := 'post';
      short_limit := 10; short_window := interval '10 minutes';
      daily_limit := 30;
      duplicate_limit := 3; duplicate_window := interval '1 hour';
      new_content_hash := md5(
        coalesce(row_data -> 'post_details' ->> 'kind', '') || chr(10)
        || coalesce(row_data ->> 'category', '') || chr(10)
        || regexp_replace(lower(btrim(
             coalesce(row_data ->> 'subject', '') || chr(10)
             || coalesce(row_data ->> 'body', ''))), '\s+', ' ', 'g'));
    when 'community_replies' then
      actor := nullif(row_data ->> 'author_id', '')::uuid;
      action_key := 'reply';
      short_limit := 30; short_window := interval '10 minutes';
      daily_limit := 100;
      duplicate_limit := 4; duplicate_window := interval '10 minutes';
      new_content_hash := md5(coalesce(row_data ->> 'post_id', '') || chr(10)
        || regexp_replace(lower(btrim(coalesce(row_data ->> 'body', ''))),
                          '\s+', ' ', 'g'));
    when 'member_direct_messages', 'listing_messages' then
      actor := nullif(row_data ->> 'sender_id', '')::uuid;
      action_key := 'message';
      short_limit := 60; short_window := interval '10 minutes';
      daily_limit := 300;
    when 'content_reports' then
      actor := nullif(row_data ->> 'reporter_id', '')::uuid;
      action_key := 'report';
      short_limit := 15; short_window := interval '1 hour';
      daily_limit := 50;
    else
      return new;
  end case;

  if actor is null then
    return new;
  end if;
  -- 운영자는 초기 콘텐츠 등록·안내를 위해 예외로 둔다.
  if exists (select 1 from stayinko_private.help_operators
              where user_id = actor) then
    return new;
  end if;

  -- 같은 회원의 동시 제출이 서로를 못 보고 통과하지 않게 직렬화한다.
  perform pg_advisory_xact_lock(
    hashtextextended(actor::text || ':' || action_key, 4077));

  delete from stayinko_private.submission_guard_events
   where member_id = actor
     and accepted_at < accepted_time - interval '25 hours';

  select
    count(*) filter (where accepted_at > accepted_time - short_window),
    count(*) filter (where accepted_at > accepted_time - interval '24 hours'),
    count(*) filter (where new_content_hash is not null
                       and submission_guard_events.content_hash
                           = new_content_hash
                       and accepted_at > accepted_time - duplicate_window)
    into short_count, daily_count, duplicate_count
    from stayinko_private.submission_guard_events
   where member_id = actor and action = action_key;

  if duplicate_limit is not null and duplicate_count >= duplicate_limit then
    raise exception using errcode = 'PT429',
      message = 'This looks like the same content as a recent submission. Please wait before posting it again.',
      detail = action_key || '_duplicate';
  end if;
  if short_count >= short_limit then
    raise exception using errcode = 'PT429',
      message = 'Too many submissions. Wait before trying again.',
      detail = action_key || '_short_limit';
  end if;
  if daily_count >= daily_limit then
    raise exception using errcode = 'PT429',
      message = 'Daily submission limit reached. Please try again later.',
      detail = action_key || '_daily_limit';
  end if;

  insert into stayinko_private.submission_guard_events(
    member_id, action, content_hash, accepted_at)
  values (actor, action_key, new_content_hash, accepted_time);
  return new;
end;
$$;
revoke all on function stayinko_private.guard_submission_rate()
  from public, anon, authenticated;

do $$
declare
  target record;
begin
  for target in
    select * from (values
      ('public', 'community_posts', 'author_id',
       'community_post_submission_limit'),
      ('public', 'community_replies', 'author_id',
       'community_reply_submission_limit'),
      ('public', 'member_direct_messages', 'sender_id', null),
      ('public', 'listing_messages', 'sender_id', null),
      ('stayinko_private', 'content_reports', 'reporter_id',
       'community_report_submission_limit')
    ) as t(schema_name, table_name, actor_column, old_trigger)
  loop
    if to_regclass(target.schema_name || '.' || target.table_name) is null then
      continue;
    end if;
    if not exists (
      select 1 from information_schema.columns
       where table_schema = target.schema_name
         and table_name = target.table_name
         and column_name = target.actor_column
    ) then
      continue;
    end if;
    if target.old_trigger is not null then
      execute format('drop trigger if exists %I on %I.%I',
        target.old_trigger, target.schema_name, target.table_name);
    end if;
    execute format('drop trigger if exists guard_submission_rate on %I.%I',
      target.schema_name, target.table_name);
    execute format(
      'create trigger guard_submission_rate before insert on %I.%I '
      || 'for each row execute function '
      || 'stayinko_private.guard_submission_rate()',
      target.schema_name, target.table_name);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
