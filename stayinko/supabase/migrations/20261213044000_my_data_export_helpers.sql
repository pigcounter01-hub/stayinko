-- 내 데이터 내려받기 분할 적용 1/6: 공용 도우미 함수.
-- 041000(499줄)이 길어 운영 적용이 막혀, 같은 기능을 짧은 파일들로 나눈다.
-- 041000 파일은 건드리지 않으며 운영에는 044000~049000을 순서대로 적용한다.
-- 조건부·멱등: 두 번 적용해도 된다. 이 파일만으로는 export_my_data()가
-- 생기지 않아 프런트는 기존 폴백으로 동작한다.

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

notify pgrst, 'reload schema';
