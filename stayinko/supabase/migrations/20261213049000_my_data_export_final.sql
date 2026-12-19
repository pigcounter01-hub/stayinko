-- 내 데이터 내려받기 분할 적용 6/6: 팔로우·차단·음소거와 최종 조립.
-- 044000~048000을 먼저 적용한 뒤 이 파일을 적용하면 export_my_data()가
-- 완성된다. 041000은 운영에 적용하지 않는다(같은 기능의 긴 원본).
-- 조건부·멱등이며, 실행 권한은 authenticated만, 비로그인은 거부된다.

create schema if not exists stayinko_private;

create or replace function stayinko_private.export_my_connections(p_member uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  member uuid := p_member;
  section jsonb;
  parts jsonb := '{}'::jsonb;
begin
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
  parts := parts || jsonb_build_object('connections', section);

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
  parts := parts || jsonb_build_object('blocked_members', section);

  -- 알림 음소거 설정
  section := '[]'::jsonb;
  if to_regclass('public.member_alert_mutes') is not null then
    select coalesce(jsonb_agg(m.kind order by m.kind), '[]'::jsonb)
      into section
      from public.member_alert_mutes m
     where m.member_id = member;
  end if;
  parts := parts || jsonb_build_object('muted_notification_kinds', section);
  return parts;
end;
$$;
revoke all on function stayinko_private.export_my_connections(uuid)
  from public, anon, authenticated;

create or replace function public.export_my_data()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  member uuid := auth.uid();
begin
  if member is null then
    raise exception 'Sign-in required' using errcode = '42501';
  end if;
  return jsonb_build_object(
      'format', 'stayinko-my-data',
      'version', 1,
      'exported_at', now(),
      'excluded', jsonb_build_array(
        'evidence_documents',
        'evidence_file_paths',
        'business_registration_numbers',
        'other_members_private_information'))
    || stayinko_private.export_my_account_posts(member)
    || stayinko_private.export_my_messages(member)
    || stayinko_private.export_my_listings_saved(member)
    || stayinko_private.export_my_reviews_alerts(member)
    || stayinko_private.export_my_connections(member);
end;
$$;
revoke all on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

notify pgrst, 'reload schema';
