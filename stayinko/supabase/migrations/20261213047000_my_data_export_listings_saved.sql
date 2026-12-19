-- 내 데이터 내려받기 분할 적용 4/6: 숙소·저장·좋아요 섹션.
-- 044000 도우미 함수 뒤에 순서대로 적용한다. 조건부·멱등이며,
-- 마지막 049000 전까지 export_my_data()가 없어 프런트는 폴백으로 동작한다.
-- 증빙 파일·경로·등록번호와 다른 회원 개인정보는 포함하지 않는다.

create schema if not exists stayinko_private;

create or replace function stayinko_private.export_my_listings_saved(p_member uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  member uuid := p_member;
  section jsonb;
  parts jsonb := '{}'::jsonb;
begin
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
  parts := parts || jsonb_build_object('listings', section);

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
  parts := parts || jsonb_build_object('saved_posts', section);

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
  parts := parts || jsonb_build_object('liked_posts', section);
  return parts;
end;
$$;
revoke all on function stayinko_private.export_my_listings_saved(uuid)
  from public, anon, authenticated;

notify pgrst, 'reload schema';
