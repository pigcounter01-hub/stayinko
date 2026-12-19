-- 내 데이터 내려받기 분할 적용 2/6: 계정·프로필·글·댓글 섹션.
-- 044000 도우미 함수 뒤에 순서대로 적용한다. 조건부·멱등이며,
-- 마지막 049000 전까지 export_my_data()가 없어 프런트는 폴백으로 동작한다.
-- 증빙 파일·경로·등록번호와 다른 회원 개인정보는 포함하지 않는다.

create schema if not exists stayinko_private;

create or replace function stayinko_private.export_my_account_posts(p_member uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  member uuid := p_member;
  section jsonb;
  parts jsonb := '{}'::jsonb;
begin
  -- 계정: 본인 이메일과 가입·인증·동의 기록만.
  section := null;
  if to_regclass('auth.users') is not null then
    select jsonb_build_object(
      'id', u.id,
      'email', u.email,
      'created_at', u.created_at,
      'email_confirmed_at', u.email_confirmed_at)
      into section
      from auth.users u
     where u.id = member;
    if section is not null and exists (
      select 1 from information_schema.columns
       where table_schema = 'auth' and table_name = 'users'
         and column_name = 'raw_user_meta_data'
    ) then
      execute $sql$
        select $1 || jsonb_build_object(
          'display_name', raw_user_meta_data ->> 'display_name',
          'accepted_policy_version',
            raw_user_meta_data ->> 'accepted_policy_version',
          'accepted_policy_at',
            raw_user_meta_data ->> 'accepted_policy_at')
          from auth.users where id = $2
      $sql$ into section using section, member;
    end if;
  end if;
  parts := parts || jsonb_build_object('account', section);

  -- 프로필
  section := null;
  if to_regclass('public.member_profiles') is not null then
    select jsonb_build_object(
      'nickname', p.nickname,
      'bio', p.bio,
      'country', p.country,
      'city', p.city,
      'language', p.language,
      'visibility', p.visibility,
      'interests', to_jsonb(p.interests),
      'photo_path', p.photo_path)
      into section
      from public.member_profiles p
     where p.member_id = member;
  end if;
  parts := parts || jsonb_build_object('profile', section);

  -- 내 글 (방 글은 증빙 확인 상태만 덧붙인다)
  section := '[]'::jsonb;
  if to_regclass('public.community_posts') is not null then
    select coalesce(jsonb_agg(post order by post ->> 'created_at', post ->> 'id'),
                    '[]'::jsonb)
      into section
      from (
        select jsonb_build_object(
          'id', p.id,
          'category', p.category,
          'subject', p.subject,
          'body', p.body,
          'topic', p.topic,
          'region', p.region,
          'area', p.area,
          'recommendation', p.recommendation,
          'media', p.media,
          'post_details', p.post_details,
          'quote_id', p.quote_id,
          'is_repost', p.is_repost,
          'review_status', p.review_status,
          'reviewed_at', p.reviewed_at,
          'room_reconfirmed_at', p.room_reconfirmed_at,
          'moderation_hidden', p.moderation_hidden,
          'created_at', p.created_at,
          'edited_at', p.edited_at,
          'evidence_review', case
            when p.post_details ->> 'kind' = 'room'
            then stayinko_private.export_room_evidence_review(
                   p.id, p.review_status)
            end) as post
          from public.community_posts p
         where p.author_id = member
      ) mine;
  end if;
  parts := parts || jsonb_build_object('posts', section);

  -- 내 댓글 (글 제목은 맥락용으로만 포함한다)
  section := '[]'::jsonb;
  if to_regclass('public.community_replies') is not null then
    select coalesce(jsonb_agg(reply order by reply ->> 'created_at',
                              reply ->> 'id'), '[]'::jsonb)
      into section
      from (
        select jsonb_build_object(
          'id', r.id,
          'post_id', r.post_id,
          'post_subject', p.subject,
          'parent_id', r.parent_id,
          'body', r.body,
          'moderation_hidden', r.moderation_hidden,
          'created_at', r.created_at) as reply
          from public.community_replies r
          left join public.community_posts p on p.id = r.post_id
         where r.author_id = member
      ) mine;
  end if;
  parts := parts || jsonb_build_object('replies', section);
  return parts;
end;
$$;
revoke all on function stayinko_private.export_my_account_posts(uuid)
  from public, anon, authenticated;

notify pgrst, 'reload schema';
