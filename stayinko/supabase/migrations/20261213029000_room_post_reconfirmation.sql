-- 기획 v2: 승인돼 공개된 방 글은 일정 기간(베타 가정 14일)이 지나면
-- 작성자가 공실·가격·입주 가능일이 그대로임을 재확인해야 계속 공개된다.
-- 재확인하지 않으면 목록·검색에서 숨겨지지만 글과 기존 문의·메시지는
-- 삭제되지 않고 작성자와 운영자는 계속 볼 수 있다.
--
-- 운영 DB는 저장소 마이그레이션을 전부 적용한 상태가 아닐 수 있어,
-- 전제 객체가 있는 환경과 없는 환경 모두에서 적용되는 조건부·멱등 SQL로 둔다.

-- 재확인 기간은 이 함수 한곳에서 바꾼다. 프런트 상수
-- (dist/community-layout.js의 ROOM_RECONFIRMATION_DAYS)도 함께 바꾼다.
create or replace function public.room_reconfirmation_interval()
returns interval language sql immutable set search_path='' as $$
  select interval '14 days';
$$;
revoke all on function public.room_reconfirmation_interval() from public;
grant execute on function public.room_reconfirmation_interval() to anon,authenticated;

alter table public.community_posts
  add column if not exists review_status text not null default 'approved'
    check (review_status in ('pending','approved','rejected')),
  add column if not exists reviewed_at timestamptz,
  add column if not exists room_reconfirmed_at timestamptz;

-- 증빙 확인 도입 전에 승인 상태로 공개돼 있던 방 글(reviewed_at 없음)은
-- 마이그레이션 시점부터 한 기간의 유예를 준다.
update public.community_posts
   set room_reconfirmed_at=now()
 where post_details->>'kind'='room'
   and review_status='approved'
   and reviewed_at is null
   and room_reconfirmed_at is null;

-- 확인 전 방 글은 작성자·운영자만, 승인된 방 글은 재확인 기간 안에
-- 있을 때만 공개한다. 기존 읽기 정책의 의미는 유지한다.
do $$
declare
  policy_name text;
  member_visible text := '';
  operator_visible text := 'false';
begin
  select polname into policy_name
    from pg_policy
   where polrelid='public.community_posts'::regclass and polcmd='r'
   order by (polname='Members can read community posts') desc, polname
   limit 1;
  if policy_name is null then
    raise exception 'community_posts read policy not found';
  end if;
  if to_regprocedure('public.community_member_visible(uuid)') is not null then
    member_visible := ' and public.community_member_visible(author_id)';
  end if;
  if to_regprocedure('public.is_help_operator()') is not null then
    operator_visible := 'public.is_help_operator()';
  end if;
  execute format(
    'alter policy %I on public.community_posts using ('
    || '(not moderation_hidden%s and ('
    || 'post_details->>''kind'' is distinct from ''room'''
    || ' or author_id=(select auth.uid())'
    || ' or (review_status=''approved'''
    || ' and coalesce(room_reconfirmed_at,reviewed_at,created_at)'
    || ' > now() - public.room_reconfirmation_interval())'
    || '))'
    || ' or (post_details->>''kind''=''room'' and %s)'
    || ')', policy_name, member_visible, operator_visible);
end;
$$;

-- 동네·월세·보증금·입주 가능일이 바뀌면 기존 규칙대로 증빙 재확인
-- 대기가 되고, 재확인 기록도 함께 지운다.
create or replace function stayinko_private.enforce_room_post_review()
returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op='INSERT' then
    if new.post_details->>'kind'='room' then
      new.review_status := 'pending';
      new.reviewed_at := null;
      new.room_reconfirmed_at := null;
    end if;
  elsif new.post_details->>'kind'='room' and (
    old.post_details->>'kind' is distinct from 'room'
    or (old.post_details->'neighborhood',old.post_details->'rent',
        old.post_details->'deposit',old.post_details->'available')
       is distinct from
       (new.post_details->'neighborhood',new.post_details->'rent',
        new.post_details->'deposit',new.post_details->'available')
  ) then
    new.review_status := 'pending';
    new.reviewed_at := null;
    new.room_reconfirmed_at := null;
  end if;
  return new;
end;
$$;
revoke all on function stayinko_private.enforce_room_post_review() from public,anon,authenticated;
drop trigger if exists enforce_room_post_review on public.community_posts;
create trigger enforce_room_post_review
before insert or update of post_details on public.community_posts
for each row execute function stayinko_private.enforce_room_post_review();

-- 작성자 본인만, 승인된 방 글만 재확인할 수 있다. 마감(taken)된 글은
-- 재확인으로 다시 열리지 않는다.
create or replace function public.reconfirm_room_post(p_post uuid)
returns timestamptz language plpgsql security definer set search_path='' as $$
declare
  confirmed_at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Sign-in required' using errcode='42501';
  end if;
  update public.community_posts
     set room_reconfirmed_at=now()
   where id=p_post
     and author_id=auth.uid()
     and post_details->>'kind'='room'
     and review_status='approved'
     and post_details->>'status' is distinct from 'taken'
  returning room_reconfirmed_at into confirmed_at;
  if confirmed_at is null then
    raise exception 'Only the author can reconfirm an approved room post'
      using errcode='42501';
  end if;
  if to_regclass('public.member_alerts') is not null then
    execute 'update public.member_alerts set read_at=now()'
            || ' where recipient_id=$1 and kind=''room_reconfirmation'''
            || ' and target_id=$2 and read_at is null'
      using auth.uid(),p_post;
  end if;
  return confirmed_at;
end;
$$;
revoke all on function public.reconfirm_room_post(uuid) from public,anon;
grant execute on function public.reconfirm_room_post(uuid) to authenticated;

-- 내 방 글 상태에 재확인 기한을 함께 돌려준다.
drop function if exists public.my_room_post_review_statuses(uuid[]);
do $$
declare
  documents_join text := '';
  review_note_expr text := 'null::text';
  submitted_expr text := 'null::timestamptz';
  evidence_needed text := 'false';
begin
  if to_regclass('stayinko_private.room_post_review_documents') is not null then
    documents_join := ' left join stayinko_private.room_post_review_documents d on d.post_id=p.id';
    review_note_expr := 'd.review_note';
    submitted_expr := 'd.submitted_at';
    evidence_needed := 'd.post_id is null';
  end if;
  execute format(
    'create function public.my_room_post_review_statuses(p_posts uuid[])'
    || ' returns table(id uuid,status text,review_note text,submitted_at timestamptz,'
    || ' reconfirmed_at timestamptz,reconfirm_due_at timestamptz,'
    || ' reconfirmation_needed boolean)'
    || ' language sql stable security definer set search_path='''' as $fn$'
    || ' select p.id,'
    || ' case when p.review_status=''pending'' and %s'
    || ' then ''evidence_needed'' else p.review_status end,'
    || ' %s,%s,p.room_reconfirmed_at,'
    || ' coalesce(p.room_reconfirmed_at,p.reviewed_at,p.created_at)'
    || ' + public.room_reconfirmation_interval(),'
    || ' p.review_status=''approved'''
    || ' and p.post_details->>''status'' is distinct from ''taken'''
    || ' and coalesce(p.room_reconfirmed_at,p.reviewed_at,p.created_at)'
    || ' <= now() - public.room_reconfirmation_interval()'
    || ' from public.community_posts p%s'
    || ' where p.author_id=auth.uid() and p.post_details->>''kind''=''room'''
    || ' and p.id=any(p_posts[1:100])'
    || ' $fn$',
    evidence_needed,review_note_expr,submitted_expr,documents_join);
end;
$$;
revoke all on function public.my_room_post_review_statuses(uuid[]) from public,anon;
grant execute on function public.my_room_post_review_statuses(uuid[]) to authenticated;

-- 알림 테이블이 있는 환경에서는 재확인 필요 알림을 만들 수 있게 한다.
-- 없는 환경에서는 아무 일도 하지 않는 함수만 둔다.
do $$
declare
  kinds text;
begin
  if to_regclass('public.member_alerts') is not null then
    select string_agg(quote_literal(kind),',' order by kind) into kinds
      from (
        select distinct kind from public.member_alerts
        union
        select unnest(array['message','reservation_requested','reservation_accepted',
          'reservation_declined','reservation_cancelled','post_like','post_reply',
          'member_follow','meetup_approved','meetup_reminder','room_reconfirmation'])
      ) all_kinds;
    execute 'alter table public.member_alerts'
            || ' drop constraint if exists member_alerts_kind_check';
    execute format(
      'alter table public.member_alerts add constraint member_alerts_kind_check'
      || ' check(kind in (%s))',kinds);
  end if;
end;
$$;

create or replace function public.refresh_my_room_reconfirmation_alerts()
returns integer language plpgsql security definer set search_path='' as $$
declare
  inserted integer := 0;
  has_activity_key boolean;
begin
  if auth.uid() is null or to_regclass('public.member_alerts') is null then
    return 0;
  end if;
  select exists(
    select 1 from information_schema.columns
     where table_schema='public' and table_name='member_alerts'
       and column_name='activity_key'
  ) into has_activity_key;
  if has_activity_key then
    execute
      'insert into public.member_alerts(recipient_id,kind,target_id,title,activity_key)'
      || ' select p.author_id,''room_reconfirmation'',p.id,'
      || ' coalesce(nullif(p.subject,''''),''Room post''),'
      || ' p.id::text||'':''||extract(epoch from coalesce('
      || 'p.room_reconfirmed_at,p.reviewed_at,p.created_at))::bigint::text'
      || ' from public.community_posts p'
      || ' where p.author_id=$1 and p.post_details->>''kind''=''room'''
      || ' and p.review_status=''approved'''
      || ' and p.post_details->>''status'' is distinct from ''taken'''
      || ' and coalesce(p.room_reconfirmed_at,p.reviewed_at,p.created_at)'
      || ' <= now() - public.room_reconfirmation_interval()'
      || ' on conflict do nothing'
      using auth.uid();
  else
    execute
      'insert into public.member_alerts(recipient_id,kind,target_id,title)'
      || ' select p.author_id,''room_reconfirmation'',p.id,'
      || ' coalesce(nullif(p.subject,''''),''Room post'')'
      || ' from public.community_posts p'
      || ' where p.author_id=$1 and p.post_details->>''kind''=''room'''
      || ' and p.review_status=''approved'''
      || ' and p.post_details->>''status'' is distinct from ''taken'''
      || ' and coalesce(p.room_reconfirmed_at,p.reviewed_at,p.created_at)'
      || ' <= now() - public.room_reconfirmation_interval()'
      || ' and not exists(select 1 from public.member_alerts a'
      || ' where a.recipient_id=p.author_id'
      || ' and a.kind=''room_reconfirmation'' and a.target_id=p.id'
      || ' and a.read_at is null)'
      using auth.uid();
  end if;
  get diagnostics inserted = row_count;
  return inserted;
end;
$$;
revoke all on function public.refresh_my_room_reconfirmation_alerts() from public,anon;
grant execute on function public.refresh_my_room_reconfirmation_alerts() to authenticated;
notify pgrst,'reload schema';
