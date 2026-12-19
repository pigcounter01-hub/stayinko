-- 내 데이터 내려받기 분할 적용 5/6: 후기·알림 섹션.
-- 044000 도우미 함수 뒤에 순서대로 적용한다. 조건부·멱등이며,
-- 마지막 049000 전까지 export_my_data()가 없어 프런트는 폴백으로 동작한다.
-- 증빙 파일·경로·등록번호와 다른 회원 개인정보는 포함하지 않는다.

create schema if not exists stayinko_private;

create or replace function stayinko_private.export_my_reviews_alerts(p_member uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  member uuid := p_member;
  section jsonb;
  parts jsonb := '{}'::jsonb;
begin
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
  parts := parts || jsonb_build_object('help_reviews_written', section);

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
  parts := parts || jsonb_build_object('help_reviews_received', section);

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
  parts := parts || jsonb_build_object('notifications', section);
  return parts;
end;
$$;
revoke all on function stayinko_private.export_my_reviews_alerts(uuid)
  from public, anon, authenticated;

notify pgrst, 'reload schema';
