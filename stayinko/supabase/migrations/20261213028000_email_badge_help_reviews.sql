-- 기획 v2: 이메일 인증 배지와 도움 후기.
-- 인증 여부는 auth.users.email_confirmed_at만으로 판단한다. 클라이언트가
-- 프로필 등에 값을 써서 위조할 수 없도록 security definer RPC로만 노출한다.
--
-- 후기 규칙: 도움 글(request/offer)을 근거로, 그 글에 댓글로 실제 교류한
-- 사이에서만 남길 수 있다.
-- - offer 글: 댓글을 단 회원이 글 작성자(도우미)에게 후기를 남긴다.
-- - request 글: 글 작성자가 댓글을 단 회원(도우미)에게 후기를 남긴다.
-- 자기 후기, 같은 글에 대한 중복 후기, 교류 없는 후기는 서버가 거부한다.
--
-- 운영 DB는 저장소 마이그레이션을 전부 적용한 상태가 아닐 수 있어,
-- 전제 객체가 있는 환경과 없는 환경 모두에서 적용되는 조건부·멱등 SQL로 둔다.

-- 교류 근거로 쓰는 댓글 테이블이 없는 환경에서는 최소 형태로 만든다.
create table if not exists public.community_replies (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.community_posts(id) on delete cascade,
  author_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  body text not null check (char_length(body) <= 1000 and body ~ '[^[:space:]]'),
  created_at timestamptz not null default now()
);
-- 댓글 테이블을 새로 만든 환경에서만 기본 RLS를 건다. 이미 있는 환경의
-- 신고·차단 정책은 건드리지 않는다.
do $$
begin
  if not exists (
    select 1 from pg_policies
     where schemaname='public' and tablename='community_replies'
  ) then
    alter table public.community_replies enable row level security;
    revoke all on public.community_replies from public,anon,authenticated;
    grant select (id,post_id,body,created_at) on public.community_replies to anon,authenticated;
    grant insert (post_id,body) on public.community_replies to authenticated;
    create policy "Visitors read community replies" on public.community_replies
      for select to anon,authenticated using (true);
    create policy "Members create their own replies" on public.community_replies
      for insert to authenticated with check (author_id=(select auth.uid()));
  end if;
end;
$$;

create table if not exists public.help_reviews (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.community_posts(id) on delete cascade,
  reviewer_id uuid not null references auth.users(id) on delete cascade,
  reviewee_id uuid not null references auth.users(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  body text not null default '' check (char_length(body) <= 1000),
  moderation_hidden boolean not null default false,
  created_at timestamptz not null default now(),
  check (reviewer_id <> reviewee_id),
  unique (post_id, reviewer_id)
);
create index if not exists help_reviews_reviewee_idx
  on public.help_reviews(reviewee_id, created_at desc, id desc);
create index if not exists help_reviews_post_idx
  on public.help_reviews(post_id, created_at desc, id desc);
alter table public.help_reviews enable row level security;
revoke all on public.help_reviews from public,anon,authenticated;
grant select (id,post_id,reviewer_id,reviewee_id,rating,body,created_at)
  on public.help_reviews to anon,authenticated;
drop policy if exists "Visitors read help reviews" on public.help_reviews;
create policy "Visitors read help reviews" on public.help_reviews
  for select to anon,authenticated using (not moderation_hidden);

-- 회원 신뢰 정보: 이메일 인증 여부와 도움 후기 요약.
-- 인증 여부는 auth.users에서만 읽으므로 위조할 수 없다.
create or replace function public.member_trust(p_members uuid[])
returns table(member_id uuid,email_verified boolean,review_count integer,average_rating numeric)
language sql stable security definer set search_path='' as $$
  select u.id,
         u.email_confirmed_at is not null,
         count(r.id)::integer,
         round(avg(r.rating),1)
    from auth.users u
    left join public.help_reviews r
      on r.reviewee_id=u.id and not r.moderation_hidden
   where cardinality(p_members) <= 100 and u.id=any(p_members)
   group by u.id,u.email_confirmed_at;
$$;
revoke all on function public.member_trust(uuid[]) from public;
grant execute on function public.member_trust(uuid[]) to anon,authenticated;

create or replace function public.submit_help_review(
  p_post uuid,p_reviewee uuid,p_rating integer,p_body text default '')
returns uuid language plpgsql security definer set search_path='' as $$
declare
  reviewer uuid := auth.uid();
  post_author uuid;
  post_kind text;
  review_id uuid;
begin
  if reviewer is null then
    raise exception 'Sign-in required' using errcode='42501';
  end if;
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'Rating must be between 1 and 5' using errcode='22023';
  end if;
  if char_length(coalesce(p_body,'')) > 1000 then
    raise exception 'Review is too long' using errcode='22023';
  end if;
  if p_reviewee is null or p_reviewee=reviewer then
    raise exception 'You cannot review yourself' using errcode='22023';
  end if;
  select author_id,post_details->>'kind' into post_author,post_kind
    from public.community_posts where id=p_post;
  if post_author is null or post_kind not in ('request','offer') then
    raise exception 'Reviews need a help post' using errcode='22023';
  end if;
  -- 교류 근거: offer 글은 댓글 단 회원이 작성자에게,
  -- request 글은 작성자가 댓글 단 회원에게만 후기를 남길 수 있다.
  if post_kind='offer' then
    if p_reviewee <> post_author or not exists (
      select 1 from public.community_replies
       where post_id=p_post and author_id=reviewer
    ) then
      raise exception 'Reply on the help post before reviewing' using errcode='42501';
    end if;
  else
    if reviewer <> post_author or not exists (
      select 1 from public.community_replies
       where post_id=p_post and author_id=p_reviewee
    ) then
      raise exception 'Only members who replied can be reviewed' using errcode='42501';
    end if;
  end if;
  insert into public.help_reviews(post_id,reviewer_id,reviewee_id,rating,body)
  values(p_post,reviewer,p_reviewee,p_rating,btrim(coalesce(p_body,'')))
  returning id into review_id;
  return review_id;
exception
  when unique_violation then
    raise exception 'You already reviewed this help post' using errcode='23505';
end;
$$;
revoke all on function public.submit_help_review(uuid,uuid,integer,text) from public,anon;
grant execute on function public.submit_help_review(uuid,uuid,integer,text) to authenticated;

-- 후기를 남길 수 있는 상대 목록. offer 글은 댓글 단 회원에게 작성자를,
-- request 글은 작성자에게 댓글 단 회원들을 돌려준다.
create or replace function public.help_review_candidates(p_post uuid)
returns table(member_id uuid,nickname text)
language plpgsql stable security definer set search_path='' as $$
declare
  caller uuid := auth.uid();
  post_author uuid;
  post_kind text;
  profile_join text := '';
  nickname_expr text := 'null::text';
begin
  if caller is null then return; end if;
  select author_id,post_details->>'kind' into post_author,post_kind
    from public.community_posts where id=p_post;
  if post_author is null or post_kind not in ('request','offer') then return; end if;
  if to_regclass('public.member_profiles') is not null then
    profile_join := ' left join public.member_profiles p on p.member_id=c.member_id';
    nickname_expr := 'p.nickname';
  end if;
  if post_kind='offer' then
    if caller=post_author or not exists (
      select 1 from public.community_replies where post_id=p_post and author_id=caller
    ) then return; end if;
    return query execute format(
      'select c.member_id,%s from (select $1::uuid as member_id) c%s',
      nickname_expr,profile_join) using post_author;
  else
    if caller <> post_author then return; end if;
    return query execute format(
      'select c.member_id,%s from ('
      || 'select distinct author_id as member_id from public.community_replies'
      || ' where post_id=$1 and author_id <> $2) c%s',
      nickname_expr,profile_join) using p_post,caller;
  end if;
end;
$$;
revoke all on function public.help_review_candidates(uuid) from public,anon;
grant execute on function public.help_review_candidates(uuid) to authenticated;
notify pgrst,'reload schema';
