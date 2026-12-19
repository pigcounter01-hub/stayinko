-- 버그 헌팅: 후기 후보 비공개 닉네임, 숨김·차단 근거 후기, 중복 후기 폼.
create schema if not exists stayinko_private;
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
    from public.community_posts where id=p_post and not moderation_hidden;
  if post_author is null or post_kind not in ('request','offer') then
    raise exception 'Reviews need a help post' using errcode='22023';
  end if;
  -- 교류 근거: offer 글은 댓글 단 회원이 작성자에게,
  -- request 글은 작성자가 댓글 단 회원에게만 후기를 남길 수 있다.
  if post_kind='offer' then
    if p_reviewee <> post_author or not exists (
      select 1 from public.community_replies
       where post_id=p_post and author_id=reviewer and not moderation_hidden
    ) then
      raise exception 'Reply on the help post before reviewing' using errcode='42501';
    end if;
  else
    if reviewer <> post_author or not exists (
      select 1 from public.community_replies
       where post_id=p_post and author_id=p_reviewee and not moderation_hidden
    ) then
      raise exception 'Only members who replied can be reviewed' using errcode='42501';
    end if;
  end if;
  if to_regclass('public.member_blocks') is not null and exists(
       select 1 from public.member_blocks b
        where (b.blocker_id=reviewer and b.blocked_id=p_reviewee)
           or (b.blocker_id=p_reviewee and b.blocked_id=reviewer)) then
    raise exception 'Blocked members cannot exchange reviews' using errcode='42501';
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
    from public.community_posts where id=p_post and not moderation_hidden;
  if post_author is null or post_kind not in ('request','offer') then return; end if;
  if to_regclass('public.member_profiles') is not null then
    profile_join := ' left join public.member_profiles p on p.member_id=c.member_id';
    nickname_expr := 'case when p.visibility in (''members'',''public'') and not p.moderation_hidden then p.nickname end';
  end if;
  if post_kind='offer' then
    if caller=post_author or not exists (
      select 1 from public.community_replies where post_id=p_post and author_id=caller and not moderation_hidden
    ) then return; end if;
    return query execute format(
      'select c.member_id,%s from (select $1::uuid as member_id) c%s',
      nickname_expr,profile_join) using post_author;
  else
    if caller <> post_author then return; end if;
    return query execute format(
      'select c.member_id,%s from ('
      || 'select distinct author_id as member_id from public.community_replies'
      || ' where post_id=$1 and author_id <> $2 and not moderation_hidden) c%s',
      nickname_expr,profile_join) using p_post,caller;
  end if;
end;
$$;
revoke all on function public.help_review_candidates(uuid) from public,anon;
grant execute on function public.help_review_candidates(uuid) to authenticated;
notify pgrst,'reload schema';
