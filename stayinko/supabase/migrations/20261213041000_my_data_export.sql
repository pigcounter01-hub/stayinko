-- 내 데이터 내려받기: 회원이 마이페이지에서 자기 기록을 JSON 파일로 받는다.
--
-- 직접 테이블 조회만으로는 부족하다. community_replies는 author_id 컬럼
-- 권한이 없어 본인 댓글만 골라낼 수 없고, 메시지 상대 닉네임·증빙 확인
-- 상태처럼 비공개 테이블을 봐야 하는 항목도 있다. 그래서 auth.uid() 기준
-- security definer RPC 하나로 본인 데이터만 모아 돌려준다.
--
-- 포함: 계정·프로필, 내 글, 내 댓글, 회원 메시지, 숙소 메시지, 내 숙소,
-- 저장한 글, 좋아요한 글, 쓴/받은 도움 후기, 알림, 팔로우 관계, 차단
-- 목록, 알림 음소거 설정. 새 항목은 아래 섹션을 하나 더해 확장한다.
-- 제외: 증빙 파일·증빙 경로·사업자등록번호(확인 상태와 안내 메모만 포함),
-- 다른 회원의 이메일·회원 ID 등 개인정보. 메시지·후기·팔로우 상대는
-- 본인 기록 범위에서 닉네임만 포함한다.
--
-- 운영 DB에 전제 테이블이 없을 수 있어 조건부·멱등하게 작성한다.
-- 없는 테이블의 섹션은 빈 값으로 돌려주고, 두 번 적용해도 된다.
-- 프런트는 이 마이그레이션 전에도 직접 조회 폴백으로 부분 파일을 만든다
-- (댓글은 author_id 권한이 없어 폴백에서는 빠진다).

create schema if not exists stayinko_private;

-- 상대 닉네임만 꺼낸다. 프로필 테이블이 없으면 null이다.
create or replace function stayinko_private.export_member_nickname(p_member uuid)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  nickname text;
begin
  if p_member is null or to_regclass('public.member_profiles') is null then
    return null;
  end if;
  execute 'select nickname from public.member_profiles where member_id = $1'
    into nickname using p_member;
  return nickname;
end;
$$;
revoke all on function stayinko_private.export_member_nickname(uuid)
  from public, anon, authenticated;

-- 방 글 증빙은 확인 상태·종류·제출일·안내 메모만. 파일 경로와 확인한
-- 운영자는 내보내지 않는다.
create or replace function stayinko_private.export_room_evidence_review(
  p_post uuid, p_review_status text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  review jsonb;
begin
  if to_regclass('stayinko_private.room_post_review_documents') is null then
    return jsonb_build_object('status', p_review_status);
  end if;
  execute $sql$
    select jsonb_build_object(
      'status', case when $2 = 'pending' and d.post_id is null
                     then 'evidence_needed' else $2 end,
      'evidence_type', d.evidence_type,
      'submitted_at', d.submitted_at,
      'review_note', d.review_note)
      from (select $1 as post_id) wanted
      left join stayinko_private.room_post_review_documents d
        on d.post_id = wanted.post_id
  $sql$ into review using p_post, p_review_status;
  return review;
end;
$$;
revoke all on function
  stayinko_private.export_room_evidence_review(uuid, text)
  from public, anon, authenticated;

-- 숙소 증빙도 상태·제출일·안내 메모만. 파일 경로와 등록번호는 제외한다.
create or replace function stayinko_private.export_listing_evidence_review(
  p_listing uuid, p_published boolean, p_reviewed_at timestamptz,
  p_moderation_hidden boolean)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  review jsonb;
begin
  if to_regclass('stayinko_private.listing_review_documents') is null then
    return jsonb_build_object('status',
      case when p_moderation_hidden then 'restricted'
           when p_reviewed_at is not null then 'approved'
           else 'evidence_needed' end);
  end if;
  execute $sql$
    select jsonb_build_object(
      'status', case when $4 then 'restricted'
                     when $3 is not null then 'approved'
                     when d.review_note is not null then 'changes_requested'
                     when d.listing_id is null then 'evidence_needed'
                     else 'pending' end,
      'submitted_at', d.submitted_at,
      'review_note', d.review_note)
      from (select $1 as listing_id) wanted
      left join stayinko_private.listing_review_documents d
        on d.listing_id = wanted.listing_id
  $sql$ into review using p_listing, p_published, p_reviewed_at,
    p_moderation_hidden;
  return review;
end;
$$;
revoke all on function
  stayinko_private.export_listing_evidence_review(
    uuid, boolean, timestamptz, boolean)
  from public, anon, authenticated;

create or replace function public.export_my_data()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  member uuid := auth.uid();
  result jsonb;
  section jsonb;
begin
  if member is null then
    raise exception 'Sign-in required' using errcode = '42501';
  end if;

  result := jsonb_build_object(
    'format', 'stayinko-my-data',
    'version', 1,
    'exported_at', now(),
    'excluded', jsonb_build_array(
      'evidence_documents',
      'evidence_file_paths',
      'business_registration_numbers',
      'other_members_private_information'));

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
  result := result || jsonb_build_object('account', section);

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
  result := result || jsonb_build_object('profile', section);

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
  result := result || jsonb_build_object('posts', section);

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
  result := result || jsonb_build_object('replies', section);

  -- 회원 메시지: 대화별로 묶고 상대는 닉네임만 남긴다.
  section := '[]'::jsonb;
  if to_regclass('public.member_direct_threads') is not null
     and to_regclass('public.member_direct_messages') is not null then
    select coalesce(jsonb_agg(thread order by thread ->> 'updated_at',
                              thread ->> 'id'), '[]'::jsonb)
      into section
      from (
        select jsonb_build_object(
          'id', t.id,
          'with_nickname', coalesce(
            nullif(case when t.member_a = member
                        then t.nickname_b else t.nickname_a end, ''),
            stayinko_private.export_member_nickname(
              case when t.member_a = member
                   then t.member_b else t.member_a end)),
          'updated_at', t.updated_at,
          'messages', coalesce((
            select jsonb_agg(jsonb_build_object(
                     'id', m.id,
                     'from_me', m.sender_id = member,
                     'body', m.body,
                     'moderation_hidden', m.moderation_hidden,
                     'created_at', m.created_at)
                   order by m.created_at, m.id)
              from public.member_direct_messages m
             where m.thread_id = t.id), '[]'::jsonb)) as thread
          from public.member_direct_threads t
         where member in (t.member_a, t.member_b)
      ) mine;
  end if;
  result := result || jsonb_build_object('member_messages', section);

  -- 숙소 메시지: 숙소 제목과 상대 닉네임만 남긴다.
  section := '[]'::jsonb;
  if to_regclass('public.listing_conversations') is not null
     and to_regclass('public.listing_messages') is not null then
    select coalesce(jsonb_agg(thread order by thread ->> 'created_at',
                              thread ->> 'id'), '[]'::jsonb)
      into section
      from (
        select jsonb_build_object(
          'id', c.id,
          'listing_id', c.listing_id,
          'listing_title', c.listing_title,
          'my_role', case when c.guest_id = member then 'guest'
                          else 'host' end,
          'with_nickname', stayinko_private.export_member_nickname(
            case when c.guest_id = member then c.host_id
                 else c.guest_id end),
          'created_at', c.created_at,
          'messages', coalesce((
            select jsonb_agg(jsonb_build_object(
                     'id', m.id,
                     'from_me', m.sender_id = member,
                     'body', m.body,
                     'moderation_hidden', m.moderation_hidden,
                     'created_at', m.created_at)
                   order by m.created_at, m.id)
              from public.listing_messages m
             where m.conversation_id = c.id), '[]'::jsonb)) as thread
          from public.listing_conversations c
         where member in (c.guest_id, c.host_id)
      ) mine;
  end if;
  result := result || jsonb_build_object('listing_messages', section);

  -- 내 숙소 (증빙은 확인 상태만 덧붙인다)
  section := '[]'::jsonb;
  if to_regclass('public.housing_listings') is not null then
    select coalesce(jsonb_agg(listing order by listing ->> 'created_at',
                              listing ->> 'id'), '[]'::jsonb)
      into section
      from (
        select jsonb_build_object(
          'id', l.id,
          'name', l.name,
          'city', l.city,
          'type', l.type,
          'price', l.price,
          'deposit', l.deposit,
          'station', l.station,
          'min_months', l.min_months,
          'university', l.university,
          'description', l.description,
          'short_stay', l.short_stay,
          'published', l.published,
          'photo_paths', to_jsonb(l.photo_paths),
          'moderation_hidden', l.moderation_hidden,
          'reviewed_at', l.reviewed_at,
          'created_at', l.created_at,
          'evidence_review',
            stayinko_private.export_listing_evidence_review(
              l.id, l.published, l.reviewed_at, l.moderation_hidden)
          ) as listing
          from public.housing_listings l
         where l.owner_id = member
      ) mine;
  end if;
  result := result || jsonb_build_object('listings', section);

  -- 저장한 글
  section := '[]'::jsonb;
  if to_regclass('public.saved_community_posts') is not null then
    select coalesce(jsonb_agg(saved order by saved ->> 'saved_at',
                              saved ->> 'post_id'), '[]'::jsonb)
      into section
      from (
        select jsonb_build_object(
          'post_id', s.post_id,
          'post_subject', p.subject,
          'saved_at', s.saved_at) as saved
          from public.saved_community_posts s
          left join public.community_posts p on p.id = s.post_id
         where s.member_id = member
      ) mine;
  end if;
  result := result || jsonb_build_object('saved_posts', section);

  -- 좋아요한 글
  section := '[]'::jsonb;
  if to_regclass('stayinko_private.community_likes') is not null then
    select coalesce(jsonb_agg(liked order by liked ->> 'post_id'),
                    '[]'::jsonb)
      into section
      from (
        select jsonb_build_object(
          'post_id', l.post_id,
          'post_subject', p.subject) as liked
          from stayinko_private.community_likes l
          left join public.community_posts p on p.id = l.post_id
         where l.user_id = member
      ) mine;
  end if;
  result := result || jsonb_build_object('liked_posts', section);

  -- 쓴 도움 후기 / 받은 도움 후기 (상대는 닉네임만)
  section := '[]'::jsonb;
  if to_regclass('public.help_reviews') is not null then
    select coalesce(jsonb_agg(review order by review ->> 'created_at',
                              review ->> 'id'), '[]'::jsonb)
      into section
      from (
        select jsonb_build_object(
          'id', r.id,
          'post_id', r.post_id,
          'post_subject', p.subject,
          'reviewee_nickname',
            stayinko_private.export_member_nickname(r.reviewee_id),
          'rating', r.rating,
          'body', r.body,
          'moderation_hidden', r.moderation_hidden,
          'created_at', r.created_at) as review
          from public.help_reviews r
          left join public.community_posts p on p.id = r.post_id
         where r.reviewer_id = member
      ) mine;
  end if;
  result := result || jsonb_build_object('help_reviews_written', section);

  section := '[]'::jsonb;
  if to_regclass('public.help_reviews') is not null then
    select coalesce(jsonb_agg(review order by review ->> 'created_at',
                              review ->> 'id'), '[]'::jsonb)
      into section
      from (
        select jsonb_build_object(
          'id', r.id,
          'post_id', r.post_id,
          'post_subject', p.subject,
          'reviewer_nickname',
            stayinko_private.export_member_nickname(r.reviewer_id),
          'rating', r.rating,
          'body', r.body,
          'moderation_hidden', r.moderation_hidden,
          'created_at', r.created_at) as review
          from public.help_reviews r
          left join public.community_posts p on p.id = r.post_id
         where r.reviewee_id = member
      ) mine;
  end if;
  result := result || jsonb_build_object('help_reviews_received', section);

  -- 알림
  section := '[]'::jsonb;
  if to_regclass('public.member_alerts') is not null then
    select coalesce(jsonb_agg(alert order by alert ->> 'created_at',
                              alert ->> 'id'), '[]'::jsonb)
      into section
      from (
        select jsonb_build_object(
          'id', a.id,
          'kind', a.kind,
          'target_id', a.target_id,
          'title', a.title,
          'read_at', a.read_at,
          'created_at', a.created_at) as alert
          from public.member_alerts a
         where a.recipient_id = member
      ) mine;
  end if;
  result := result || jsonb_build_object('notifications', section);

  -- 팔로우 관계 (상대는 닉네임만)
  section := jsonb_build_object('following', '[]'::jsonb,
                                'followers', '[]'::jsonb);
  if to_regclass('public.member_follows') is not null then
    select jsonb_build_object(
      'following', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'nickname',
                   stayinko_private.export_member_nickname(f.followed_id),
                 'created_at', f.created_at)
               order by f.created_at, f.followed_id)
          from public.member_follows f
         where f.follower_id = member), '[]'::jsonb),
      'followers', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'nickname',
                   stayinko_private.export_member_nickname(f.follower_id),
                 'created_at', f.created_at)
               order by f.created_at, f.follower_id)
          from public.member_follows f
         where f.followed_id = member), '[]'::jsonb))
      into section;
  end if;
  result := result || jsonb_build_object('connections', section);

  -- 차단 목록 (차단 당시 닉네임만)
  section := '[]'::jsonb;
  if to_regclass('public.member_blocks') is not null then
    select coalesce(jsonb_agg(blocked order by blocked ->> 'created_at'),
                    '[]'::jsonb)
      into section
      from (
        select jsonb_build_object(
          'nickname', b.nickname_at_block,
          'created_at', b.created_at) as blocked
          from public.member_blocks b
         where b.blocker_id = member
      ) mine;
  end if;
  result := result || jsonb_build_object('blocked_members', section);

  -- 알림 음소거 설정
  section := '[]'::jsonb;
  if to_regclass('public.member_alert_mutes') is not null then
    select coalesce(jsonb_agg(m.kind order by m.kind), '[]'::jsonb)
      into section
      from public.member_alert_mutes m
     where m.member_id = member;
  end if;
  result := result || jsonb_build_object('muted_notification_kinds', section);

  return result;
end;
$$;
revoke all on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

notify pgrst, 'reload schema';
